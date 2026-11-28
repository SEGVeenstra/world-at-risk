// Spelstatus en regels.
import { UNITS, RULES, BONUSES } from './config.js';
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
    this.players = players.map((p, i) => ({ id: i, gold: 0, alive: true, ...p }));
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

  startTurn() {
    const p = this.player;
    for (const t of this.owned(p.id)) for (const u of t.units) u.moved = false;
    this.lastIncome = this.income(p.id);
    p.gold += this.lastIncome;
    this.phase = 'buy';
    this.log(`Beurt ${this.turn}: <b style="color:${p.color}">${p.name}</b> ontvangt ${this.lastIncome} geld.`);
    this.emit('turn');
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
    this.emit('units', { tids: [tid] });
    return true;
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

  startBattle(srcId, tgtId, units) {
    const src = this.t(srcId), tgt = this.t(tgtId);
    const battle = {
      src: srcId, tgt: tgtId, attacker: src.owner, defender: tgt.owner,
      att: units, def: tgt.units, fort: tgt.bonus === 'fort',
      rounds: [], done: false, result: null,
      startAtt: units.length, startDef: tgt.units.length,
    };
    this.emit('battleStart', battle);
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
