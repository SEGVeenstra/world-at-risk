// Gevechtssysteem: Risk-achtige dobbelstenen met eenheid-modifiers.
import { UNITS, RULES } from './config.js';
import { rollDie } from './rng.js';

export function modifier(u, opp, role, fort = false) {
  const s = UNITS[u.type];
  let m = role === 'att' ? s.atk : s.def;
  m += s.strong[UNITS[opp.type].cls] || 0;
  if (role === 'def' && fort) m += RULES.fortDefenseBonus;
  return m;
}

// Hoe goed is eenheid u tegen de vijandelijke groep (gemiddeld voordeel)
function frontScore(u, enemies, role, fort) {
  if (!enemies.length) return 0;
  const other = role === 'att' ? 'def' : 'att';
  let s = 0;
  for (const e of enemies) s += modifier(u, e, role, fort) - modifier(e, u, other, fort);
  return s / enemies.length + u.hp * 0.3;
}

function pickFront(units, enemies, role, n, fort) {
  return [...units]
    .map((u) => ({ u, s: frontScore(u, enemies, role, fort) + Math.random() * 0.01 }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((x) => x.u);
}

/**
 * Speelt één gevechtsronde. Muteert hp en verwijdert gesneuvelde eenheden uit de arrays.
 * @returns details van de ronde voor weergave
 */
export function resolveRound(att, def, { fort = false, rng = Math.random } = {}) {
  const nA = Math.min(RULES.attackDice, att.length);
  const nD = Math.min(RULES.defendDice, def.length);
  const aFront = pickFront(att, def, 'att', nA, fort);
  const dFront = pickFront(def, att, 'def', nD, fort);
  const aDice = Array.from({ length: nA }, () => rollDie(rng)).sort((a, b) => b - a);
  const dDice = Array.from({ length: nD }, () => rollDie(rng)).sort((a, b) => b - a);
  const k = Math.min(nA, nD);
  const pairs = [];
  for (let i = 0; i < k; i++) {
    const a = aFront[i], d = dFront[i];
    const aMod = modifier(a, d, 'att', false);
    const dMod = modifier(d, a, 'def', fort);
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
export function simulate(attUnits, defUnits, fort, iterations = 200) {
  let wins = 0, survivors = 0;
  for (let i = 0; i < iterations; i++) {
    const a = cloneUnits(attUnits), d = cloneUnits(defUnits);
    let guard = 0;
    while (a.length && d.length && guard++ < 200) resolveRound(a, d, { fort });
    if (!d.length && a.length) { wins++; survivors += a.length; }
  }
  return { winProb: wins / iterations, avgSurvivors: wins ? survivors / wins : 0 };
}
