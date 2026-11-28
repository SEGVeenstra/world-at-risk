// Eenvoudige maar redelijke computertegenstander.
import { UNITS } from './config.js';
import { simulate } from './combat.js';

const VALUE = { soldaat: 1, raket: 1.3, tank: 3.2, bunker: 2, pak: 1.4 };
const strength = (units) => units.reduce((s, u) => s + VALUE[u.type], 0);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function enemyNeighbors(game, t, pid) {
  return t.neighbors.map((n) => game.t(n)).filter((n) => n.owner !== pid);
}

function composition(units) {
  const c = { inf: 0, armor: 0, struct: 0 };
  for (const u of units) c[UNITS[u.type].cls]++;
  return c;
}

function bonusValue(t) {
  return t.bonus === 'olie' ? 1.2 : t.bonus === 'stad' ? 0.8 : t.bonus === 'fort' ? 0.5 : 0;
}

// ---------- Reserve droppen ----------
function aiPlaceReserve(game, pid) {
  const p = game.players[pid];
  const own = game.owned(pid);
  const border = own.filter((t) => enemyNeighbors(game, t, pid).length);
  const order = [...p.reserve].sort((a, b) => UNITS[b].size - UNITS[a].size);
  for (const type of order) {
    // mobiele eenheden naar het grensgebied met de zwakste vijandelijke buur, de rest naar de meest bedreigde grens
    const ranked = (border.length ? border : own).map((t) => {
      const enemies = enemyNeighbors(game, t, pid);
      const weakest = Math.min(...enemies.map((e) => strength(e.units)), 99);
      const threat = enemies.reduce((s, e) => s + strength(game.attackers(e)), 0);
      const score = UNITS[type].mobile ? -weakest + strength(game.attackers(t)) * 0.2 : threat - strength(t.units);
      return { t, score: score + Math.random() * 0.5 };
    }).sort((a, b) => b.score - a.score);
    const spot = ranked.find(({ t }) => game.canPlace(t.id, type)) || own.map((t) => ({ t })).find(({ t }) => game.canPlace(t.id, type));
    if (spot) game.place(spot.t.id, type);
  }
}

// ---------- Kopen ----------
function aiBuy(game, pid) {
  const p = game.players[pid];
  const own = game.owned(pid);
  const border = own.filter((t) => enemyNeighbors(game, t, pid).length);
  if (!border.length) return;
  let guard = 0;
  while (p.gold >= 2 && guard++ < 40) {
    // dreiging per grensgebied
    const threats = border.map((t) => {
      const enemies = enemyNeighbors(game, t, pid);
      const threat = enemies.reduce((s, e) => s + strength(game.attackers(e)), 0);
      return { t, need: threat * 0.8 - strength(t.units), enemies };
    });
    // kansen: zwakste vijandelijke buur
    const opps = border.map((t) => {
      const enemies = enemyNeighbors(game, t, pid);
      let best = null, bestScore = -Infinity;
      for (const e of enemies) {
        const score = strength(game.attackers(t)) - strength(e.units) * (e.bonus === 'fort' ? 1.3 : 1) + bonusValue(e) * 2;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      return { t, target: best, score: bestScore };
    }).sort((a, b) => b.score - a.score);

    threats.sort((a, b) => b.need - a.need);
    const defend = threats[0].need > 1 && Math.random() < 0.45;
    let bought = false;
    if (defend) {
      const { t, enemies } = threats[0];
      const ec = composition(enemies.flatMap((e) => game.attackers(e)));
      const order = ec.armor > ec.inf * 0.4 ? ['pak', 'bunker', 'raket'] : ['bunker', 'soldaat', 'pak'];
      for (const type of order) if (game.buy(t.id, type)) { bought = true; break; }
    }
    if (!bought) {
      for (const o of opps) {
        const dc = composition(o.target ? o.target.units : []);
        let order;
        if (dc.armor >= 2) order = ['raket', 'tank', 'soldaat'];
        else if (dc.struct >= 2) order = ['tank', 'raket', 'soldaat'];
        else order = Math.random() < 0.45 ? ['tank', 'soldaat', 'raket'] : ['soldaat', 'tank', 'raket'];
        for (const type of order) if (game.buy(o.t.id, type)) { bought = true; break; }
        if (bought) break;
      }
    }
    if (!bought) {
      // probeer overal iets goedkoops
      for (const t of border) if (game.buy(t.id, 'soldaat') || game.buy(t.id, 'bunker')) { bought = true; break; }
    }
    if (!bought) break;
  }
}

// ---------- Aanvallen ----------
function chooseAttackers(game, t) {
  const att = game.attackers(t);
  const max = game.maxAttackers(t.id);
  // houd de goedkoopste aanvaller achter als er geen andere eenheden zijn
  return [...att].sort((a, b) => UNITS[b.type].cost - UNITS[a.type].cost).slice(0, max);
}

function bestAttack(game, pid) {
  let best = null;
  for (const t of game.owned(pid)) {
    if (!game.canAttackFrom(t.id)) continue;
    const units = chooseAttackers(game, t);
    if (!units.length) continue;
    for (const nId of game.attackTargets(t.id)) {
      const n = game.t(nId);
      const fort = n.bonus === 'fort';
      const victim = game.canBuster(nId) ? game.busterVictim(nId) : null;
      const defBusted = victim ? n.units.filter((u) => u !== victim) : n.units;
      if (strength(units) < strength(defBusted) * 0.6) continue;
      let { winProb } = simulate(units, n.units, fort, 80);
      let buster = false;
      if (victim) {
        // buster alleen meesturen als die echt verschil maakt
        const withB = defBusted.length ? simulate(units, defBusted, fort, 80).winProb : 1;
        if (withB - winProb > 0.12) { winProb = withB; buster = true; }
      }
      const eliminates = game.owned(n.owner).length === 1 ? 2 : 0;
      const value = 1 + bonusValue(n) + eliminates;
      const score = winProb * value - (buster ? 0.15 : 0);
      const crowded = game.free(t) <= 2 ? 0.14 : 0; // vol gebied: agressiever
      if (winProb >= 0.62 - crowded && (!best || score > best.score)) best = { src: t.id, tgt: nId, units, score, winProb, buster };
    }
  }
  return best;
}

// ---------- Verplaatsen ----------
function aiFortify(game, pid) {
  const own = game.owned(pid);
  const dist = new Map();
  const queue = [];
  for (const t of own) if (enemyNeighbors(game, t, pid).length) { dist.set(t.id, 0); queue.push(t.id); }
  while (queue.length) {
    const id = queue.shift();
    for (const n of game.t(id).neighbors) {
      if (game.t(n).owner !== pid || dist.has(n)) continue;
      dist.set(n, dist.get(id) + 1); queue.push(n);
    }
  }
  const interior = own.filter((t) => dist.get(t.id) > 0).sort((a, b) => dist.get(b.id) - dist.get(a.id));
  for (const t of interior) {
    if (!game.canMoveFrom(t.id)) continue;
    const targets = game.moveTargets(t.id).filter((n) => dist.get(n) < dist.get(t.id))
      .sort((a, b) => game.free(game.t(b)) - game.free(game.t(a)));
    for (const tgt of targets) {
      const free = game.free(game.t(tgt));
      const mov = game.movable(t).sort((a, b) => UNITS[b.type].size - UNITS[a.type].size);
      const pick = []; let space = free;
      for (const u of mov) {
        if (pick.length >= t.units.length - 1) break;
        if (UNITS[u.type].size <= space) { pick.push(u); space -= UNITS[u.type].size; }
      }
      if (pick.length) game.moveUnits(t.id, tgt, pick);
    }
  }
  // grensgebieden: verschuif overschot naar de meest bedreigde buur
  const border = own.filter((t) => dist.get(t.id) === 0);
  for (const t of border) {
    if (!game.canMoveFrom(t.id)) continue;
    const myThreat = enemyNeighbors(game, t, pid).reduce((s, e) => s + strength(game.attackers(e)), 0);
    if (strength(t.units) < myThreat * 1.5) continue;
    const weak = game.moveTargets(t.id).map((id) => game.t(id)).filter((n) => dist.get(n.id) === 0)
      .map((n) => ({ n, gap: enemyNeighbors(game, n, pid).reduce((s, e) => s + strength(game.attackers(e)), 0) - strength(n.units) }))
      .sort((a, b) => b.gap - a.gap)[0];
    if (!weak || weak.gap <= 0) continue;
    const mov = game.movable(t);
    const pick = []; let space = game.free(weak.n);
    for (const u of mov) {
      if (pick.length >= Math.floor(t.units.length / 3)) break;
      if (UNITS[u.type].size <= space) { pick.push(u); space -= UNITS[u.type].size; }
    }
    if (pick.length) game.moveUnits(t.id, weak.n.id, pick);
  }
}

/** Speelt een complete beurt voor een computerspeler. */
export async function runAITurn(game, hooks) {
  const pid = game.current;
  const speed = () => hooks.speed?.() ?? 1;
  aiPlaceReserve(game, pid);
  aiBuy(game, pid);
  hooks.sync();
  await delay(500 * speed());
  game.nextPhase();
  for (let i = 0; i < 25 && game.winner === null; i++) {
    const plan = bestAttack(game, pid);
    if (!plan) break;
    hooks.onAttack?.(plan);
    await delay(700 * speed());
    const b = game.startBattle(plan.src, plan.tgt, plan.units, { buster: plan.buster });
    if (plan.buster) await delay(900 * speed());
    while (!b.done) {
      game.battleRound(b);
      if (!b.done && b.att.length <= 1 && b.def.length >= 2) game.retreat(b);
    }
    hooks.onBattle?.(b);
    hooks.sync();
    await delay(500 * speed());
  }
  if (game.winner !== null) return;
  game.nextPhase();
  aiFortify(game, pid);
  hooks.sync();
  await delay(400 * speed());
  game.endTurn();
}
