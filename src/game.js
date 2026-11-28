// Spelstatus en regels.
import { UNITS, RULES, BONUSES, REINFORCEMENTS } from './config.js';
import { resolveRound } from './combat.js';
import { shuffle } from './rng.js';

let unitIdSeq = 1;
export function makeUnit(type) {
  return { id: unitIdSeq++, type, hp: UNITS[type].hp, moved: false };
}

export const PHASES = ['buy', 'attack', 'move'];
export const PHASE_NAMES = { buy: 'Kopen', attack: 'Aanvallen', move: 'Verplaatsen' };

export class Game {
  constructor(map, players) {
    this.map = map;
    this.players = players.map((p, i) => ({ id: i, gold: RULES.startGold, alive: true, reserve: [], busters: 0, attacked: false, ...p }));
    this.territories = map.territories.map((t) => ({
      id: t.id, name: t.name, neighbors: t.neighbors, capacity: t.capacity, bonus: t.bonus,
      owner: -1, units: [],
    }));
    this.current = 0;
    this.phase = 'buy';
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

  get player() { return this.players[this.current]; }
  t(id) { return this.territories[id]; }
  owned(pid) { return this.territories.filter((t) => t.owner === pid); }
  used(t) { return t.units.reduce((s, u) => s + UNITS[u.type].size, 0); }
  free(t) { return t.capacity - this.used(t); }

  income(pid) {
    const own = this.owned(pid);
    let inc = RULES.baseIncome + own.length * RULES.incomePerTerritory;
    for (const t of own) if (t.bonus) inc += BONUSES[t.bonus].income || 0;
    return inc;
  }

  /** Eenheden die gebouwen (kazerne, fabriek) deze beurt leveren. */
  production(pid) {
    const out = [];
    for (const t of this.owned(pid)) if (t.bonus && BONUSES[t.bonus].produces) out.push(...BONUSES[t.bonus].produces);
    return out;
  }

  startTurn() {
    const p = this.player;
    for (const t of this.owned(p.id)) for (const u of t.units) u.moved = false;
    p.attacked = false;
    this.lastIncome = this.income(p.id);
    p.gold += this.lastIncome;
    const prod = this.production(p.id);
    p.reserve.push(...prod);
    this.phase = 'buy';
    const parts = [];
    if (this.lastIncome) parts.push(`${this.lastIncome} geld`);
    if (prod.length) parts.push(prod.map((k) => UNITS[k].name.toLowerCase()).join(', '));
    this.log(`Beurt ${this.turn}: <b style="color:${p.color}">${p.name}</b> ontvangt ${parts.join(' + ') || 'niets'}.`);
    this.emit('turn');
  }

  /** Rustbonus: willekeurige versterking voor wie deze beurt niet aanviel. */
  grantRestBonus(p) {
    const total = REINFORCEMENTS.reduce((s, r) => s + r.weight, 0);
    let x = Math.random() * total;
    const r = REINFORCEMENTS.find((r) => (x -= r.weight) < 0) || REINFORCEMENTS[0];
    let what = r.name;
    if (r.key === 'buster') p.busters++;
    if (r.key === 'geld') { p.gold += r.amount; what += ` (+${r.amount})`; }
    if (r.key === 'units') {
      const units = r.options[Math.floor(Math.random() * r.options.length)];
      p.reserve.push(...units);
      what += `: ${units.length}× ${UNITS[units[0]].name.toLowerCase()}`;
    }
    this.log(`${r.icon} <b style="color:${p.color}">${p.name}</b> viel niet aan en krijgt <b>${what}</b>.`, 'good');
    this.emit('reinforcement', { pid: p.id, reinforcement: r, text: what });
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

  // ---------- Reserve droppen (gratis eenheden, vrij te plaatsen) ----------
  canPlace(tid, type) {
    const t = this.t(tid);
    return this.phase === 'buy' && t.owner === this.current && this.player.reserve.includes(type) && this.free(t) >= UNITS[type].size;
  }
  place(tid, type) {
    if (!this.canPlace(tid, type)) return false;
    const r = this.player.reserve;
    r.splice(r.indexOf(type), 1);
    this.t(tid).units.push(makeUnit(type));
    this.emit('drop', { tid, type });
    this.emit('units', { tids: [tid] });
    return true;
  }

  // ---------- Bunker buster ----------
  /** Het verdedigingswerk dat een buster zou slopen (bunker eerst). */
  busterVictim(tid) {
    const t = this.t(tid);
    return t.units.find((u) => u.type === 'bunker') || t.units.find((u) => !UNITS[u.type].mobile) || null;
  }
  /** Kan de huidige speler bij een aanval op dit gebied een buster meesturen? */
  canBuster(tid) {
    return this.phase === 'attack' && this.player.busters > 0 && this.t(tid).owner !== this.current && !!this.busterVictim(tid);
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
   * Start een aanval. Met opts.buster wordt eerst een bunker buster afgevuurd;
   * was dat het laatste verdedigingswerk zonder andere verdedigers, dan is het gebied direct veroverd.
   */
  startBattle(srcId, tgtId, units, opts = {}) {
    this.player.attacked = true;
    const src = this.t(srcId), tgt = this.t(tgtId);
    let busted = null;
    if (opts.buster && this.canBuster(tgtId)) {
      const victim = this.busterVictim(tgtId);
      tgt.units.splice(tgt.units.indexOf(victim), 1);
      this.player.busters--;
      busted = victim.type;
      this.log(`💣 <b style="color:${this.player.color}">${this.player.name}</b> vuurt een bunker buster af en sloopt een ${UNITS[busted].name.toLowerCase()} in ${tgt.name}.`);
      this.emit('buster', { tid: tgtId, type: busted });
    }
    const battle = {
      src: srcId, tgt: tgtId, attacker: src.owner, defender: tgt.owner,
      att: units, def: tgt.units, fort: tgt.bonus === 'fort',
      rounds: [], done: false, result: null,
      startAtt: units.length, startDef: tgt.units.length, busted,
    };
    this.emit('battleStart', battle);
    if (busted) {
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
    const round = resolveRound(b.att, b.def, { fort: b.fort });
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
    this.checkElimination(prevOwner, b.attacker);
  }

  checkElimination(pid, by) {
    if (pid < 0 || this.owned(pid).length) return;
    const p = this.players[pid];
    p.alive = false;
    this.players[by].gold += p.gold;
    p.gold = 0;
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
