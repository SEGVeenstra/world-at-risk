// Spelstatus en regels.
import { UNITS, RULES, SUPPORTS } from './config.js';
import { resolveRound, applySupport, supportUseful } from './combat.js';
import { shuffle } from './rng.js';

let unitIdSeq = 1;
export function makeUnit(type) {
  return { id: unitIdSeq++, type, hp: UNITS[type].hp, moved: false };
}

export const PHASES = ['buy', 'attack', 'move'];
export const PHASE_NAMES = { setup: 'Opstelling', buy: 'Kopen', attack: 'Aanvallen', move: 'Verplaatsen' };

export class Game {
  constructor(map, players) {
    this.map = map;
    this.players = players.map((p, i) => ({ id: i, gold: RULES.startGold, alive: true, support: Object.fromEntries(Object.keys(SUPPORTS).map((k) => [k, 0])), attacked: false, ...p }));
    this.territories = map.territories.map((t) => ({
      id: t.id, name: t.name, neighbors: t.neighbors, capacity: t.capacity, continent: t.continent,
      owner: -1, units: [],
    }));
    this.continents = map.continents.map((c) => ({ id: c.id, name: c.name, territories: c.territories, entries: c.entries, bonus: c.bonus }));
    this.current = 0;
    this.phase = 'setup';
    this.turn = 1;
    this.winner = null;
    this.listeners = new Set();
    this.lastIncome = 0;
    this.setup();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) fn(type, data); }
  log(msg, cls = '') { this.emit('log', { msg, cls }); }

  setup() {
    const ids = shuffle(this.territories.map((t) => t.id));
    ids.forEach((tid, i) => {
      const t = this.territories[tid];
      t.owner = i % this.players.length;
      for (let k = 0; k < RULES.startUnitsPerTerritory; k++) t.units.push(makeUnit('soldaat'));
    });
  }

  // ---------- Opstelfase ----------
  /**
   * Start de opstelling: om de beurt zet elke speler draftPerTurn soldaten bij in eigen gebieden
   * (max. draftMaxPerTerritory per gebied). Speler 1 begint; de laatste speler zet als laatste bij en kan reageren,
   * als compensatie voor het voordeel van speler 1 om als eerste aan te vallen.
   */
  beginDraft() {
    const P = this.players.length;
    const step = RULES.draftPerTurn;
    let total = step * Math.round((this.territories.length / P) * RULES.draftPerTerritory / step);
    const minOwned = Math.min(...this.players.map((p) => this.owned(p.id).length));
    total = Math.max(step, Math.min(total, minOwned * (RULES.draftMaxPerTerritory - RULES.startUnitsPerTerritory)));
    this.draftTotal = total;
    for (const p of this.players) p.draftLeft = total;
    this.phase = 'setup';
    this.current = 0;
    this.draftTurnLeft = Math.min(step, this.player.draftLeft);
    this.log(`Opstelling: iedereen zet om de beurt ${step} soldaten bij, ${total} in totaal (max. ${RULES.draftMaxPerTerritory} per gebied).`);
    this.emit('draft');
  }

  canDraft(tid) {
    const t = this.t(tid);
    return this.phase === 'setup' && t.owner === this.current && this.draftTurnLeft > 0
      && t.units.length < RULES.draftMaxPerTerritory && this.free(t) >= UNITS.soldaat.size;
  }

  draftPlace(tid) {
    if (!this.canDraft(tid)) return false;
    const p = this.player;
    this.t(tid).units.push(makeUnit('soldaat'));
    p.draftLeft--; this.draftTurnLeft--;
    this.emit('drop', { tid, type: 'soldaat' });
    this.emit('units', { tids: [tid] });
    const stuck = !this.owned(p.id).some((t) => this.canDraft(t.id));
    if (this.draftTurnLeft === 0 || stuck) this.nextDraftPlayer();
    return true;
  }

  nextDraftPlayer() {
    const P = this.players.length;
    for (let k = 1; k <= P; k++) {
      const n = (this.current + k) % P;
      const p = this.players[n];
      if (p.draftLeft <= 0) continue;
      const prev = this.current;
      this.current = n;
      this.draftTurnLeft = Math.min(RULES.draftPerTurn, p.draftLeft);
      if (!this.owned(n).some((t) => this.canDraft(t.id))) { p.draftLeft = 0; this.current = prev; continue; }
      this.emit('draft');
      return;
    }
    // iedereen is klaar: het echte spel begint bij speler 1
    this.current = 0;
    this.turn = 1;
    this.log('Opstelling voltooid. De strijd begint!', 'good');
    this.startTurn();
  }

  get player() { return this.players[this.current]; }
  t(id) { return this.territories[id]; }
  owned(pid) { return this.territories.filter((t) => t.owner === pid); }
  used(t) { return t.units.reduce((s, u) => s + UNITS[u.type].size, 0); }
  free(t) { return t.capacity - this.used(t); }

  /** Continenten die volledig in bezit zijn van deze speler. */
  heldContinents(pid) {
    return this.continents.filter((c) => c.territories.every((id) => this.t(id).owner === pid));
  }
  continentOwner(cid) {
    const c = this.continents.find((x) => x.id === cid);
    const o = this.t(c.territories[0]).owner;
    return c.territories.every((id) => this.t(id).owner === o) ? o : -1;
  }

  /** Inkomen aan het begin van de beurt: alleen continentbonussen. */
  income(pid) {
    return this.heldContinents(pid).reduce((s, c) => s + c.bonus, 0);
  }

  /** Rustgeld als je deze beurt niet aanvalt. */
  restGold(pid) {
    return this.owned(pid).length * RULES.restGoldPerTerritory;
  }

  startTurn() {
    const p = this.player;
    for (const t of this.owned(p.id)) for (const u of t.units) u.moved = false;
    p.attacked = false;
    this.lastIncome = this.income(p.id);
    p.gold += this.lastIncome;
    this.phase = 'buy';
    const held = this.heldContinents(p.id);
    this.log(`Beurt ${this.turn}: <b style="color:${p.color}">${p.name}</b>` + (held.length
      ? ` ontvangt ${this.lastIncome} geld voor ${held.map((c) => c.name).join(', ')}.` : ' is aan zet.'));
    this.emit('turn');
  }

  /** Rustgeld: wie deze beurt niet aanviel, krijgt geld per gebied. */
  grantRestBonus(p) {
    const amount = this.restGold(p.id);
    p.gold += amount;
    this.log(`💰 <b style="color:${p.color}">${p.name}</b> viel niet aan en krijgt <b>${amount} geld</b> rustgeld.`, 'good');
    this.emit('rest', { pid: p.id, amount });
  }

  nextPhase() {
    const i = PHASES.indexOf(this.phase);
    if (i < PHASES.length - 1) {
      this.phase = PHASES[i + 1];
      this.emit('phase');
    } else this.endTurn();
  }

  endTurn() {
    if (this.winner !== null) return;
    if (!this.player.attacked) this.grantRestBonus(this.player);
    let n = this.current;
    do {
      n = (n + 1) % this.players.length;
      if (n === 0) this.turn++;
    } while (!this.players[n].alive);
    this.current = n;
    this.startTurn();
  }

  // ---------- Kopen ----------
  canBuy(tid, type) {
    const t = this.t(tid);
    if (this.phase !== 'buy' || t.owner !== this.current) return false;
    return this.player.gold >= UNITS[type].cost && this.free(t) >= UNITS[type].size;
  }
  buy(tid, type) {
    if (!this.canBuy(tid, type)) return false;
    this.player.gold -= UNITS[type].cost;
    this.t(tid).units.push(makeUnit(type));
    this.emit('drop', { tid, type });
    this.emit('units', { tids: [tid] });
    return true;
  }

  // ---------- Ondersteuning (kopen in de koopfase, inzetten bij een aanval) ----------
  canBuySupport(key) {
    return this.phase === 'buy' && this.player.gold >= SUPPORTS[key].cost;
  }
  buySupport(key) {
    if (!this.canBuySupport(key)) return false;
    this.player.gold -= SUPPORTS[key].cost;
    this.player.support[key]++;
    this.emit('support', { pid: this.current });
    return true;
  }
  /** Ondersteuning die de huidige speler bij een aanval op dit gebied kan inzetten. */
  usableSupport(tid) {
    const t = this.t(tid);
    if (this.phase !== 'attack' || t.owner === this.current) return [];
    return Object.keys(SUPPORTS).filter((k) => this.player.support[k] > 0 && supportUseful(k, t.units));
  }

  // ---------- Aanvallen ----------
  attackers(t) { return t.units.filter((u) => UNITS[u.type].canAttack); }
  canAttackFrom(tid) {
    const t = this.t(tid);
    return this.phase === 'attack' && t.owner === this.current && this.attackers(t).length > 0 && t.units.length > 1;
  }
  attackTargets(tid) {
    if (!this.canAttackFrom(tid)) return [];
    return this.t(tid).neighbors.filter((n) => this.t(n).owner !== this.current);
  }
  /** Max. aantal aanvallers: er moet altijd 1 eenheid achterblijven. */
  maxAttackers(tid) {
    const t = this.t(tid);
    const a = this.attackers(t).length;
    return Math.min(a, t.units.length - 1);
  }

  /**
   * Start een aanval. Meegestuurde ondersteuning (opts.support: lijst met sleutels) slaat eerst toe;
   * zijn er daarna geen verdedigers meer, dan is het gebied direct veroverd.
   */
  startBattle(srcId, tgtId, units, opts = {}) {
    this.player.attacked = true;
    const src = this.t(srcId), tgt = this.t(tgtId);
    const strikes = [];
    for (const key of opts.support || []) {
      if (!this.usableSupport(tgtId).includes(key)) continue;
      this.player.support[key]--;
      const killed = applySupport(key, tgt.units);
      strikes.push({ key, killed });
      const sp = SUPPORTS[key];
      this.log(`${sp.icon} <b style="color:${this.player.color}">${this.player.name}</b> zet een ${sp.name.toLowerCase()} in op ${tgt.name}: `
        + (killed.length ? killed.map((k) => UNITS[k].name.toLowerCase()).join(', ') + ' uitgeschakeld.' : 'geen eenheden uitgeschakeld.'));
      this.emit('strike', { tid: tgtId, key, killed });
    }
    const battle = {
      src: srcId, tgt: tgtId, attacker: src.owner, defender: tgt.owner,
      att: units, def: tgt.units,
      rounds: [], done: false, result: null,
      startAtt: units.length, startDef: tgt.units.length, strikes,
    };
    this.emit('battleStart', battle);
    if (strikes.length) {
      // geen verdedigers meer over: direct veroverd
      if (!battle.def.length) this.conquer(battle);
      this.emit('units', { tids: [srcId, tgtId] });
    }
    return battle;
  }

  battleRound(b) {
    if (b.done) return null;
    const src = this.t(b.src);
    const before = new Set(b.att);
    const round = resolveRound(b.att, b.def);
    // verwijder gesneuvelde aanvallers ook uit het brongebied
    const alive = new Set(b.att);
    src.units = src.units.filter((u) => !before.has(u) || alive.has(u));
    b.rounds.push(round);
    if (!b.def.length) this.conquer(b);
    else if (!b.att.length) this.endBattle(b, 'lost');
    this.emit('units', { tids: [b.src, b.tgt] });
    return round;
  }

  retreat(b) { if (!b.done) this.endBattle(b, 'retreat'); }

  endBattle(b, result) {
    b.done = true; b.result = result;
    for (const u of this.t(b.src).units) u.hp = UNITS[u.type].hp;
    for (const u of this.t(b.tgt).units) u.hp = UNITS[u.type].hp;
    const a = this.players[b.attacker], d = this.players[b.defender];
    if (result === 'lost') this.log(`${a.name} verliest de aanval op ${this.t(b.tgt).name}.`, 'bad');
    if (result === 'retreat') this.log(`${a.name} trekt zich terug uit ${this.t(b.tgt).name}.`);
    if (result === 'won') this.log(`<b style="color:${a.color}">${a.name}</b> verovert ${this.t(b.tgt).name} op ${d.name}!`, 'good');
    this.emit('battleEnd', b);
  }

  conquer(b) {
    const src = this.t(b.src), tgt = this.t(b.tgt);
    const prevOwner = tgt.owner;
    tgt.owner = b.attacker;
    const moving = new Set();
    let space = tgt.capacity;
    // grootste eenheden eerst zodat er zo veel mogelijk kracht mee gaat
    for (const u of [...b.att].sort((x, y) => UNITS[y.type].size - UNITS[x.type].size)) {
      if (UNITS[u.type].size <= space) { moving.add(u); space -= UNITS[u.type].size; }
    }
    // zorg dat er minstens 1 eenheid achterblijft in het brongebied
    if (src.units.every((u) => moving.has(u))) {
      const keep = [...moving].sort((x, y) => UNITS[x.type].cost - UNITS[y.type].cost)[0];
      moving.delete(keep);
    }
    src.units = src.units.filter((u) => !moving.has(u));
    tgt.units = [...moving];
    this.endBattle(b, 'won');
    this.emit('owner', { tid: tgt.id });
    const cont = this.continents.find((c) => c.id === tgt.continent);
    if (cont && this.continentOwner(cont.id) === b.attacker) {
      const a = this.players[b.attacker];
      this.log(`🏆 <b style="color:${a.color}">${a.name}</b> bezit nu heel ${cont.name} (+${cont.bonus} per beurt)!`, 'good');
      this.emit('continent', { cid: cont.id, pid: b.attacker });
    }
    this.checkElimination(prevOwner, b.attacker);
  }

  checkElimination(pid, by) {
    if (pid < 0 || this.owned(pid).length) return;
    const p = this.players[pid];
    p.alive = false;
    this.players[by].gold += p.gold;
    p.gold = 0;
    for (const k of Object.keys(p.support)) { this.players[by].support[k] += p.support[k]; p.support[k] = 0; }
    this.log(`☠️ ${p.name} is uitgeschakeld!`, 'bad');
    this.emit('eliminated', { pid, by });
    const alive = this.players.filter((x) => x.alive);
    if (alive.length === 1) {
      this.winner = alive[0].id;
      this.emit('gameover', { winner: this.winner });
    }
  }

  // ---------- Verplaatsen ----------
  movable(t) { return t.units.filter((u) => UNITS[u.type].mobile && !u.moved); }
  canMoveFrom(tid) {
    const t = this.t(tid);
    return this.phase === 'move' && t.owner === this.current && this.movable(t).length > 0 && t.units.length > 1;
  }
  moveTargets(tid) {
    if (!this.canMoveFrom(tid)) return [];
    return this.t(tid).neighbors.filter((n) => this.t(n).owner === this.current);
  }
  moveUnits(srcId, tgtId, units) {
    const src = this.t(srcId), tgt = this.t(tgtId);
    const size = units.reduce((s, u) => s + UNITS[u.type].size, 0);
    if (size > this.free(tgt) || units.length >= src.units.length) return false;
    const set = new Set(units);
    src.units = src.units.filter((u) => !set.has(u));
    for (const u of units) { u.moved = true; tgt.units.push(u); }
    this.emit('units', { tids: [srcId, tgtId] });
    return true;
  }
}
