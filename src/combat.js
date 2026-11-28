// Gevechtssysteem: Risk-achtige dobbelstenen met eenheid-modifiers.
import { UNITS, RULES } from './config.js';
import { rollDie } from './rng.js';

export function modifier(u, opp, role) {
  const s = UNITS[u.type];
  let m = role === 'att' ? s.atk : s.def;
  m += s.strong[UNITS[opp.type].cls] || 0;
  return m;
}

/** Wie zou een ondersteuningsactie raken? Leeg = heeft geen effect op deze verdedigers. */
export function supportUseful(key, def) {
  if (key === 'buster') return def.some((u) => UNITS[u.type].cls === 'struct');
  if (key === 'atraket') return def.some((u) => u.type === 'tank');
  if (key === 'luchtaanval') return def.some((u) => UNITS[u.type].cls === 'inf');
  if (key === 'tapijt') return def.length > 0;
  return false;
}

/**
 * Voert een ondersteuningsactie uit op de verdedigers (muteert de array).
 * @returns de typen eenheden die zijn uitgeschakeld
 */
export function applySupport(key, def, rng = Math.random) {
  const killed = [];
  const remove = (u) => { def.splice(def.indexOf(u), 1); killed.push(u.type); };
  if (key === 'buster') {
    const v = def.find((u) => u.type === 'bunker') || def.find((u) => UNITS[u.type].cls === 'struct');
    if (v) remove(v);
  } else if (key === 'atraket') {
    const v = def.find((u) => u.type === 'tank');
    if (v) remove(v);
  } else if (key === 'luchtaanval') {
    for (let k = 0; k < 2; k++) {
      const inf = def.filter((u) => UNITS[u.type].cls === 'inf');
      if (!inf.length) break;
      remove(inf[Math.floor(rng() * inf.length)]);
    }
  } else if (key === 'tapijt') {
    for (const u of [...def]) if (rng() < 0.5) { u.hp -= 1; if (u.hp <= 0) remove(u); }
  }
  return killed;
}

// Hoe goed is eenheid u tegen de vijandelijke groep (gemiddeld voordeel)
function frontScore(u, enemies, role) {
  if (!enemies.length) return 0;
  const other = role === 'att' ? 'def' : 'att';
  let s = 0;
  for (const e of enemies) s += modifier(u, e, role) - modifier(e, u, other);
  return s / enemies.length + u.hp * 0.3;
}

function pickFront(units, enemies, role, n) {
  return [...units]
    .map((u) => ({ u, s: frontScore(u, enemies, role) + Math.random() * 0.01 }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.u);
}

/**
 * Speelt één gevechtsronde. Muteert hp en verwijdert gesneuvelde eenheden uit de arrays.
 * @returns details van de ronde voor weergave
 */
export function resolveRound(att, def, { rng = Math.random } = {}) {
  const nA = Math.min(RULES.attackDice, att.length);
  const nD = Math.min(RULES.defendDice, def.length);
  const aFront = pickFront(att, def, 'att', nA);
  const dFront = pickFront(def, att, 'def', nD);
  const aDice = Array.from({ length: nA }, () => rollDie(rng)).sort((a, b) => b - a);
  const dDice = Array.from({ length: nD }, () => rollDie(rng)).sort((a, b) => b - a);
  const k = Math.min(nA, nD);
  const pairs = [];
  for (let i = 0; i < k; i++) {
    const a = aFront[i], d = dFront[i];
    const aMod = modifier(a, d, 'att');
    const dMod = modifier(d, a, 'def');
    const aTot = aDice[i] + aMod, dTot = dDice[i] + dMod;
    const attWins = RULES.tiesGoTo === 'attacker' ? aTot >= dTot : aTot > dTot;
    const loser = attWins ? d : a;
    loser.hp -= 1;
    pairs.push({
      aType: a.type, dType: d.type, aDie: aDice[i], dDie: dDice[i], aMod, dMod,
      winner: attWins ? 'att' : 'def', killed: loser.hp <= 0,
    });
  }
  const extraA = aDice.slice(k);
  const extraD = dDice.slice(k);
  removeDead(att); removeDead(def);
  return { pairs, extraA, extraD };
}

function removeDead(arr) {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i].hp <= 0) arr.splice(i, 1);
}

const cloneUnits = (units) => units.map((u) => ({ type: u.type, hp: u.hp }));

/** Monte-Carlo schatting van de winkans van de aanvaller. */
export function simulate(attUnits, defUnits, support = [], iterations = 200) {
  let wins = 0, survivors = 0;
  for (let i = 0; i < iterations; i++) {
    const a = cloneUnits(attUnits), d = cloneUnits(defUnits);
    let guard = 0;
    for (const key of support) applySupport(key, d);
    while (a.length && d.length && guard++ < 200) resolveRound(a, d);
    if (!d.length && a.length) { wins++; survivors += a.length; }
  }
  return { winProb: wins / iterations, avgSurvivors: wins ? survivors / wins : 0 };
}

/** Kans dat de ondersteuning alle verdedigers uitschakelt vóór het gevecht (directe verovering). */
export function supportClearChance(defUnits, support, iterations = 200) {
  if (!support.length) return 0;
  let clear = 0;
  for (let i = 0; i < iterations; i++) {
    const d = cloneUnits(defUnits);
    for (const key of support) applySupport(key, d);
    if (!d.length) clear++;
  }
  return clear / iterations;
}
