import { generateMap } from './map.js';
import { Game, PHASES, PHASE_NAMES } from './game.js';
import { Renderer } from './render.js';
import { runAITurn, aiDraftPick } from './ai.js';
import { simulate, supportClearChance } from './combat.js';
import { UNITS, UNIT_ORDER, PLAYER_PRESETS, RULES, CLASS_NAMES, SUPPORTS, SUPPORT_ORDER } from './config.js';

const $ = (id) => document.getElementById(id);
let game, view;
let selected = -1;
let busy = false; // computer is aan de beurt of modal open

const badge = (type) => `<span class="ub ${UNITS[type].mobile ? '' : 'static'}">${UNITS[type].short}</span>`;
const isHumanTurn = () => game && !game.player.isAI && game.winner === null;

// ---------- Regels ----------
function rulesHTML() {
  const rows = UNIT_ORDER.map((k) => {
    const u = UNITS[k];
    const strong = Object.entries(u.strong).map(([c, v]) => `+${v} vs ${CLASS_NAMES[c]}`).join(', ');
    return `<tr><td>${badge(k)} ${u.name}</td><td>${u.cost}</td><td>${u.size}</td><td>${u.hp}</td><td>${u.mobile ? 'ja' : 'nee'}</td>
      <td>${u.canAttack ? `+${u.atk}` : '—'}</td><td>+${u.def}</td><td>${u.weapon}: ${strong}</td></tr>`;
  }).join('');
  return `<div class="rules">
    <h3>Doel</h3><p>Veeg alle andere legers van de kaart.</p>
    <h3>Opstelling</h3><p>Iedereen begint zonder geld en met 1 soldaat per gebied. Om de beurt zet elke speler ${RULES.draftPerTurn} soldaten bij in eigen gebieden (max. ${RULES.draftMaxPerTerritory} per gebied); iedereen plaatst evenveel. Speler 1 stelt als eerste op en opent daarna het spel; de laatste speler zet als laatste bij.</p>
    <h3>Beurt</h3><ul>
      <li><b>Kopen</b> – koop eenheden (per parachute gedropt in een eigen gebied, let op de capaciteit) en ondersteuning.</li>
      <li><b>Aanvallen</b> – kies een eigen gebied en een aangrenzend vijandelijk gebied. Er blijft altijd minstens 1 eenheid achter.</li>
      <li><b>Verplaatsen</b> – verplaats mobiele eenheden naar aangrenzende eigen gebieden (1× per eenheid per beurt).</li>
      <li><b>Rustgeld</b> – val je een beurt niet aan, dan krijg je aan het eind ${RULES.restGoldPerTerritory} geld per gebied dat je bezit.</li></ul>
    <h3>Continenten</h3><p>Bezit je alle gebieden van een continent, dan krijg je aan het begin van elke beurt de continentbonus.
      Hoe meer gebieden en vooral hoe meer toegangen (gebieden die aan een ander continent grenzen), hoe moeilijker het continent te houden is en hoe hoger de bonus.</p>
    <h3>Ondersteuning</h3><p>Koop je in de koopfase. Bij een aanval kun je het meesturen: het slaat toe vóór het gevecht. Zijn er daarna geen verdedigers meer, dan verover je het gebied direct.</p>
    <ul>${SUPPORT_ORDER.map((k) => `<li>${SUPPORTS[k].icon} <b>${SUPPORTS[k].name}</b> (${SUPPORTS[k].cost}) – ${SUPPORTS[k].desc}</li>`).join('')}</ul>
    <h3>Gevecht</h3><ul>
      <li>Aanvaller gooit tot ${RULES.attackDice} dobbelstenen, verdediger tot ${RULES.defendDice}. Hoogste worpen worden paarsgewijs vergeleken; gelijk = verdediger wint.</li>
      <li>Elke eenheid telt zijn modifier op bij de worp: basiswaarde + bonus tegen het type tegenstander.</li>
      <li>Vaste eenheden (bunker, antitankgeschut) vallen niet aan en verplaatsen niet, maar zijn goedkoop en sterk in verdediging.</li></ul>
    <h3>Eenheden</h3>
    <table class="units"><tr><th>Eenheid</th><th>Prijs</th><th>Grootte</th><th>Levens</th><th>Mobiel</th><th>Aanval</th><th>Verd.</th><th>Wapen</th></tr>${rows}</table>
    <p class="muted">Bediening: linkermuis slepen = draaien, rechtermuis = schuiven, scrollen = zoomen. Klik op een gebied om het te selecteren. Esc = deselecteren.</p>
  </div>`;
}

// ---------- Start ----------
$('seed').value = Math.floor(Math.random() * 99999);
$('rulesStart').innerHTML = rulesHTML();
$('startBtn').onclick = () => {
  const n = +$('opponents').value;
  const seed = +$('seed').value || 1;
  const map = generateMap(seed);
  const players = PLAYER_PRESETS.slice(0, n + 1).map((p, i) => ({ ...p, isAI: i > 0 }));
  game = new Game(map, players);
  view = new Renderer($('app'), map);
  view.onClick = onTerritoryClick;
  view.onHover = () => {};
  game.on(onGameEvent);
  window.__war = { game, view }; // handig voor debuggen
  $('start').classList.add('hidden');
  for (const id of ['topbar', 'panel', 'log', 'hint']) $(id).classList.remove('hidden');
  view.sync(game);
  view.syncContinents(game);
  game.beginDraft();
};

$('helpBtn').onclick = () => openModal(`<h2>Spelregels</h2>${rulesHTML()}<div class="actions"><button class="primary" data-close>Sluiten</button></div>`);
$('nextBtn').onclick = () => {
  if (!isHumanTurn() || busy) return;
  deselect();
  game.nextPhase();
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('modal').classList.contains('hidden') && !busy) closeModal(); else deselect(); }
});

// ---------- Events ----------
function onGameEvent(type, data) {
  if (type === 'log') addLog(data.msg, data.cls);
  if (type === 'drop') view.drop(data.tid, data.type, game.players[game.t(data.tid).owner].color, $('fast').checked ? 0.5 : 1);
  if (type === 'strike') view.strike(data.tid, data.key);
  if (type === 'rest' && !game.players[data.pid].isAI) toast(`💰 Rustgeld: <b>+${data.amount}</b>`);
  if (type === 'continent') { if (!game.players[data.pid].isAI) toast(`🏆 Je bezit heel ${game.continents.find((c) => c.id === data.cid).name}!`); }
  if (type === 'owner' || type === 'continent') view.syncContinents(game);
  if (type === 'units') view.sync(game, data.tids);
  if (type === 'owner') { view.sync(game, [data.tid]); view.flash(data.tid, game.players[game.t(data.tid).owner].color); }
  if (type === 'turn') onTurn();
  if (type === 'draft') onDraft();
  if (type === 'phase') { deselect(); refreshUI(); }
  if (type === 'gameover') setTimeout(showGameOver, 600);
  if (type === 'eliminated' && !game.players[data.pid].isAI) { game.winner = data.by; setTimeout(showGameOver, 600); }
  if (type !== 'log') refreshUI();
}

// ---------- Opstelfase ----------
function onDraft() {
  busy = game.player.isAI;
  refreshUI();
  if (game.player.isAI) setTimeout(playAIDraft, $('fast').checked ? 60 : 250);
}

function playAIDraft() {
  if (game.phase !== 'setup' || !game.player.isAI) return;
  const tid = aiDraftPick(game);
  if (tid === null) { game.nextDraftPlayer(); return; }
  const before = game.current;
  game.draftPlace(tid);
  // zelfde speler nog aan de beurt? volgende soldaat
  if (game.phase === 'setup' && game.current === before) setTimeout(playAIDraft, $('fast').checked ? 60 : 300);
}

function onTurn() {
  deselect();
  busy = game.player.isAI;
  refreshUI();
  // uitstellen zodat een AI-beurt nooit genest binnen een andere start
  if (game.player.isAI) setTimeout(playAI, 0);
}

async function playAI() {
  if (game.winner !== null || !game.player.isAI) return;
  busy = true;
  refreshUI();
  await runAITurn(game, {
    sync: () => view.sync(game),
    speed: () => ($('fast').checked ? 0.25 : 1),
    onAttack: (plan) => view.arrow(plan.src, plan.tgt, game.player.color, $('fast').checked ? 0.5 : 1.3),
  });
  busy = game.winner !== null || game.player.isAI;
  refreshUI();
}

function toast(html) {
  const d = document.createElement('div');
  d.className = 'toast'; d.innerHTML = html;
  document.body.appendChild(d);
  setTimeout(() => d.classList.add('out'), 3200);
  setTimeout(() => d.remove(), 3800);
}

function addLog(msg, cls) {
  const d = document.createElement('div');
  d.className = cls; d.innerHTML = msg;
  $('log').prepend(d);
  while ($('log').children.length > 80) $('log').lastChild.remove();
}

// ---------- Selectie ----------
function deselect() {
  selected = -1;
  view?.setSelection(-1, []);
  refreshUI();
}

function onTerritoryClick(tid) {
  if (!game || game.winner !== null) return;
  if (!$('modal').classList.contains('hidden')) return;
  if (tid < 0) return deselect();
  const human = isHumanTurn() && !busy;
  if (human && game.phase === 'setup') {
    if (game.canDraft(tid)) { game.draftPlace(tid); selected = tid; refreshUI(); return; }
  }
  if (human && selected >= 0 && tid !== selected) {
    if (game.phase === 'attack' && game.attackTargets(selected).includes(tid)) return openBattleSetup(selected, tid);
    if (game.phase === 'move' && game.moveTargets(selected).includes(tid)) return openMove(selected, tid);
  }
  selected = tid === selected ? -1 : tid;
  updateHighlights();
  refreshUI();
}

function updateHighlights() {
  if (game.phase === 'setup') {
    const ok = isHumanTurn() && !busy ? game.owned(game.current).filter((t) => game.canDraft(t.id)).map((t) => t.id) : [];
    return view.setSelection(selected, ok, '#7dff9b');
  }
  if (selected < 0) return view.setSelection(-1, []);
  if (!isHumanTurn() || busy) return view.setSelection(selected, []);
  if (game.phase === 'attack') return view.setSelection(selected, game.attackTargets(selected), '#ff4d4d');
  if (game.phase === 'move') return view.setSelection(selected, game.moveTargets(selected), '#4dd2ff');
  view.setSelection(selected, []);
}

// ---------- UI ----------
function refreshUI() {
  if (!game) return;
  const p = game.player;
  $('players').innerHTML = game.players.map((pl) =>
    `<div title="${pl.name}" class="pchip ${pl.id === game.current ? 'active' : ''} ${pl.alive ? '' : 'dead'}"><span class="dot" style="background:${pl.color}"></span><span class="pname">${pl.name}</span> <span class="muted">${game.owned(pl.id).length}</span></div>`).join('');
  $('phases').innerHTML = game.phase === 'setup' ? `<div class="ph on">${PHASE_NAMES.setup}</div>` : PHASES.map((ph) => `<div class="ph ${ph === game.phase ? 'on' : ''}">${PHASE_NAMES[ph]}</div>`).join('<span class="muted">›</span>');
  const me = game.players.find((x) => !x.isAI);
  $('gold').innerHTML = `💰 ${me.gold} <small title="Continentbonus per beurt / rustgeld als je niet aanvalt">(+${game.income(me.id)} · rust +${game.restGold(me.id)})</small>`
    + SUPPORT_ORDER.filter((k) => me.support[k]).map((k) => ` <span class="chip" title="${SUPPORTS[k].name}">${SUPPORTS[k].icon} ${me.support[k]}</span>`).join('');
  const human = isHumanTurn() && !busy;
  $('nextBtn').disabled = !human || game.phase === 'setup';
  $('nextBtn').textContent = game.phase === 'move' ? (p.attacked ? 'Einde beurt ⏭' : 'Einde beurt 🎁') : 'Volgende fase ▶';
  $('nextBtn').title = !p.attacked ? `Je hebt deze beurt niet aangevallen: je krijgt ${game.restGold(p.id)} rustgeld` : '';

  let hint = '';
  if (game.winner !== null) hint = 'Spel afgelopen';
  else if (!isHumanTurn()) hint = `<b style="color:${p.color}">${p.name}</b> ${game.phase === 'setup' ? 'stelt op' : 'is aan zet'}…`;
  else if (game.phase === 'setup') hint = `Opstelling: klik op een groen oplichtend eigen gebied om een soldaat te plaatsen — nog <b>${game.draftTurnLeft}</b> deze beurt, ${p.draftLeft} in totaal`;
  else if (game.phase === 'buy') hint = selected >= 0 && game.t(selected).owner === p.id ? 'Koop eenheden of ondersteuning in het paneel rechts'
    : 'Kies een eigen gebied om eenheden te kopen, of koop ondersteuning rechts';
  else if (game.phase === 'attack') hint = selected >= 0 && game.canAttackFrom(selected) ? 'Kies een rood oplichtend vijandelijk gebied om aan te vallen'
    : `Kies een eigen gebied om vanuit aan te vallen${p.attacked ? '' : ` — of sla over voor ${game.restGold(p.id)} rustgeld 💰`}`;
  else if (game.phase === 'move') hint = selected >= 0 && game.canMoveFrom(selected) ? 'Kies een blauw oplichtend eigen gebied' : 'Kies een eigen gebied om eenheden te verplaatsen';
  $('hint').innerHTML = hint;
  updateHighlights();
  renderPanel();
}

/** Ondersteuning: voorraad tonen en (in de koopfase) kopen. */
function supportSection() {
  const me = game.players.find((x) => !x.isAI);
  const canShop = isHumanTurn() && !busy && game.phase === 'buy';
  if (!canShop && !SUPPORT_ORDER.some((k) => me.support[k])) return '';
  return `<div class="sect"><h3>Ondersteuning${canShop ? ` (💰 ${me.gold})` : ''}</h3>
    ${SUPPORT_ORDER.map((k) => {
      const sp = SUPPORTS[k];
      if (!canShop) return me.support[k] ? `<div class="urow">${sp.icon} ${sp.name}<span class="n">×${me.support[k]}</span></div>` : '';
      return `<button class="buybtn" data-support="${k}" ${game.canBuySupport(k) ? '' : 'disabled'} title="${sp.desc}">${sp.icon} ${sp.name}
        <span class="meta"><b>${sp.cost}</b><br>${me.support[k] ? `in bezit: ${me.support[k]}` : sp.desc.split(' ').slice(0, 3).join(' ') + '…'}</span></button>`;
    }).join('')}
    <div class="muted" style="margin-top:4px">Stuur je mee bij een aanval; slaat toe vóór het gevecht.</div></div>`;
}

function continentLine(t) {
  const c = game.continents.find((x) => x.id === t.continent);
  if (!c) return '';
  const o = game.continentOwner(c.id);
  const own = c.territories.filter((id) => game.t(id).owner === t.owner).length;
  return `<div class="bonusline">🌍 <b>${c.name}</b> – bonus <b>+${c.bonus}</b> per beurt (${c.territories.length} gebieden, ${c.entries} toegang${c.entries === 1 ? '' : 'en'})<br>
    <span class="muted">${o >= 0 ? `In bezit van <span style="color:${game.players[o].color}">${game.players[o].name}</span>` : `${game.players[t.owner].name} heeft ${own}/${c.territories.length}`}</span></div>`;
}

function continentOverview() {
  return `<div class="sect"><h3>Continenten</h3>${game.continents.map((c) => {
    const o = game.continentOwner(c.id);
    return `<div class="urow">🌍 ${c.name} <span class="muted">${c.territories.length} gb · ${c.entries} toeg.</span><span class="n" style="${o >= 0 ? `color:${game.players[o].color}` : ''}">+${c.bonus}</span></div>`;
  }).join('')}</div>`;
}

function renderPanel() {
  const el = $('panel');
  if (selected < 0) {
    el.innerHTML = `<h2>Overzicht</h2><div class="owner">Klik op een gebied voor details.</div>
      ${supportSection()}
      ${continentOverview()}
      <div class="sect"><h3>Eenheden</h3>${UNIT_ORDER.map((k) => `<div class="urow">${badge(k)} ${UNITS[k].name}<span class="muted" style="margin-left:auto">${UNITS[k].desc}</span></div>`).join('')}</div>`;
    bindSupportButtons(el);
    return;
  }
  const t = game.t(selected);
  const owner = game.players[t.owner];
  const used = game.used(t);
  const counts = {};
  for (const u of t.units) counts[u.type] = (counts[u.type] || 0) + 1;
  let html = `<h2>${t.name}</h2><div class="owner"><span style="color:${owner.color}">■</span> ${owner.name}</div>
    <div class="kv"><span>Capaciteit</span><span>${used} / ${t.capacity}</span></div>
    <div class="capbar"><div style="width:${(used / t.capacity) * 100}%"></div></div>`;
  html += continentLine(t);
  html += `<div class="unitlist">${UNIT_ORDER.filter((k) => counts[k]).map((k) =>
    `<div class="urow">${badge(k)} ${UNITS[k].name} <span class="muted">(${UNITS[k].size} plek)</span><span class="n">×${counts[k]}</span></div>`).join('')}</div>`;
  html += `<div class="kv"><span>Grenst aan</span><span>${t.neighbors.length} gebieden</span></div>`;

  const mine = isHumanTurn() && !busy && t.owner === game.current;
  if (mine && game.phase === 'buy') {
    html += `<div class="sect"><h3>Kopen (💰 ${game.player.gold})</h3>${UNIT_ORDER.map((k) => {
      const u = UNITS[k];
      return `<button class="buybtn" data-buy="${k}" ${game.canBuy(t.id, k) ? '' : 'disabled'} title="${u.desc}">${badge(k)} ${u.name}
        <span class="meta"><b>${u.cost}</b><br>${u.size} plek${u.mobile ? '' : ' · vast'}</span></button>`;
    }).join('')}</div>`;
    html += supportSection();
  }
  if (mine && game.phase === 'attack') {
    html += `<div class="sect"><h3>Aanvallen</h3><div class="muted">${game.canAttackFrom(t.id)
      ? `${game.attackTargets(t.id).length} doelwit(ten) beschikbaar. Klik op een rood gebied.`
      : 'Dit gebied heeft geen eenheden die kunnen aanvallen (er moet 1 achterblijven).'}</div></div>`;
  }
  if (mine && game.phase === 'move') {
    html += `<div class="sect"><h3>Verplaatsen</h3><div class="muted">${game.canMoveFrom(t.id)
      ? `${game.movable(t).length} eenheid/eenheden kunnen nog bewegen.` : 'Geen verplaatsbare eenheden.'}</div></div>`;
  }
  el.innerHTML = html;
  el.querySelectorAll('[data-buy]').forEach((b) => b.onclick = () => { game.buy(t.id, b.dataset.buy); refreshUI(); });
  bindSupportButtons(el);

}

function bindSupportButtons(el) {
  el.querySelectorAll('[data-support]').forEach((b) => b.onclick = () => { game.buySupport(b.dataset.support); refreshUI(); });
}

// ---------- Modal ----------
function openModal(html) {
  $('modalBox').innerHTML = html;
  $('modal').classList.remove('hidden');
  $('modalBox').querySelectorAll('[data-close]').forEach((b) => b.onclick = closeModal);
}
function closeModal() { $('modal').classList.add('hidden'); refreshUI(); }

function unitsByType(units) {
  const m = {};
  for (const u of units) (m[u.type] ||= []).push(u);
  return m;
}
function compHTML(units) {
  const c = unitsByType(units);
  return UNIT_ORDER.filter((k) => c[k]).map((k) => `<div class="urow">${badge(k)} ${UNITS[k].name}<span class="n">×${c[k].length}</span></div>`).join('') || '<div class="muted">—</div>';
}

// ---------- Gevecht ----------
function openBattleSetup(srcId, tgtId) {
  const src = game.t(srcId), tgt = game.t(tgtId);
  const avail = unitsByType(game.attackers(src));
  const max = game.maxAttackers(srcId);
  const sel = {};
  // standaard: alles wat mag
  let left = max;
  for (const k of ['tank', 'raket', 'soldaat']) { if (!avail[k]) continue; sel[k] = Math.min(avail[k].length, left); left -= sel[k]; }
  const me = game.player, foe = game.players[tgt.owner];
  view.arrow(srcId, tgtId, me.color, 1.2);

  const chosen = () => Object.entries(sel).flatMap(([k, n]) => avail[k].slice(0, n));
  const usable = game.usableSupport(tgtId);
  const useSup = new Set();
  const draw = () => {
    const total = Object.values(sel).reduce((a, b) => a + b, 0);
    const units = chosen();
    const supList = SUPPORT_ORDER.filter((k) => useSup.has(k));
    const odds = units.length ? simulate(units, tgt.units, supList, 400) : { winProb: 0 };
    // zekere kans op directe overwinning (alle verdedigers weg vóór het gevecht)?
    const instant = supportClearChance(tgt.units, supList);
    openModal(`<h2>Aanval: ${src.name} → ${tgt.name}</h2>
      <div class="sides">
        <div class="side"><h4><span class="dot" style="background:${me.color};width:10px;height:10px;border-radius:50%"></span>Aanvallers (${total}/${max})</h4>
          ${Object.keys(avail).map((k) => `<div class="stepper">${badge(k)}<span class="name">${UNITS[k].name}</span>
            <button data-dec="${k}">−</button><span class="val">${sel[k] || 0}</span><button data-inc="${k}">+</button></div>`).join('')}
          <div class="muted">Max ${max}: er blijft minstens 1 eenheid achter.</div></div>
        <div class="vs">VS</div>
        <div class="side"><h4><span style="color:${foe.color}">■</span> Verdedigers</h4>${compHTML(tgt.units)}</div>
      </div>
      ${usable.map((k) => `<label class="busterToggle ${useSup.has(k) ? 'on' : ''}"><input type="checkbox" data-sup="${k}" ${useSup.has(k) ? 'checked' : ''}/>
        ${SUPPORTS[k].icon} ${SUPPORTS[k].name} meesturen <span class="muted">(${game.player.support[k]} in bezit) — ${SUPPORTS[k].desc}</span></label>`).join('')}
      ${!usable.length && SUPPORT_ORDER.some((k) => game.player.support[k]) ? '<div class="muted" style="margin-top:8px">Je ondersteuning heeft geen effect op deze verdedigers.</div>' : ''}
      ${instant ? `<div class="bustline">Kans dat de ondersteuning alle verdedigers uitschakelt: <b>${Math.round(instant * 100)}%</b> (dan win je direct)</div>` : ''}
      <div class="odds">Geschatte winkans: <b style="color:${odds.winProb > 0.6 ? 'var(--good)' : odds.winProb > 0.35 ? 'var(--accent)' : 'var(--bad)'}">${Math.round(odds.winProb * 100)}%</b></div>
      <div class="actions"><button data-close>Annuleren</button><button id="bStep" ${total ? '' : 'disabled'}>1 ronde</button><button class="primary" id="bAuto" ${total ? '' : 'disabled'}>Aanvallen tot het einde</button></div>`);
    $('modalBox').querySelectorAll('[data-inc]').forEach((b) => b.onclick = () => {
      const k = b.dataset.inc; if ((sel[k] || 0) < avail[k].length && total < max) { sel[k] = (sel[k] || 0) + 1; draw(); }
    });
    $('modalBox').querySelectorAll('[data-dec]').forEach((b) => b.onclick = () => {
      const k = b.dataset.dec; if ((sel[k] || 0) > 0) { sel[k]--; draw(); }
    });
    $('modalBox').querySelectorAll('[data-sup]').forEach((c) => c.onchange = () => { if (c.checked) useSup.add(c.dataset.sup); else useSup.delete(c.dataset.sup); draw(); });
    const start = (auto) => runBattle(game.startBattle(srcId, tgtId, chosen(), { support: SUPPORT_ORDER.filter((k) => useSup.has(k)) }), auto);
    $('bStep').onclick = () => start(false);
    $('bAuto').onclick = () => start(true);
  };
  draw();
}

const pairHTML = (p) => `<div class="pair">
  <div class="l ${p.winner === 'att' ? 'win' : p.killed ? 'lose' : ''}">${UNITS[p.aType].name} ${badge(p.aType)}</div>
  <div><span class="die att">${p.aDie}</span><span class="mod">${p.aMod >= 0 ? '+' : ''}${p.aMod}</span> : <span class="die def">${p.dDie}</span><span class="mod">${p.dMod >= 0 ? '+' : ''}${p.dMod}</span></div>
  <div class="${p.winner === 'def' ? 'win' : p.killed ? 'lose' : ''}">${badge(p.dType)} ${UNITS[p.dType].name}</div></div>`;

async function runBattle(b, auto) {
  busy = true;
  const src = game.t(b.src), tgt = game.t(b.tgt);
  const me = game.players[b.attacker], foe = game.players[b.defender];
  const draw = () => {
    const res = b.done ? (b.result === 'won' ? `<div class="result win">🎉 ${tgt.name} veroverd!</div>`
      : b.result === 'lost' ? `<div class="result lose" style="text-decoration:none">Aanval mislukt</div>` : `<div class="result">Teruggetrokken</div>`) : '';
    openModal(`<h2>Gevecht om ${tgt.name}</h2>
      <div class="sides">
        <div class="side"><h4><span style="color:${me.color}">■</span> ${me.name} (${b.att.length})</h4>${compHTML(b.att)}</div>
        <div class="vs">VS</div>
        <div class="side"><h4><span style="color:${foe.color}">■</span> ${foe.name} (${b.def.length})</h4>${compHTML(b.def)}</div>
      </div>${b.strikes.map((st) => `<div class="bustline">${SUPPORTS[st.key].icon} ${SUPPORTS[st.key].name}: ${st.killed.length ? st.killed.map((k) => UNITS[k].name.toLowerCase()).join(', ') + ' uitgeschakeld' : 'geen eenheden uitgeschakeld'}</div>`).join('')}
      ${b.strikes.length && !b.rounds.length && b.result === 'won' ? '<div class="bustline">Geen verdedigers meer over!</div>' : ''}${res}
      <div class="rounds">${b.rounds.map((r, i) => `<div class="round"><div class="rh">Ronde ${i + 1}
        ${r.extraA.length ? ` · extra aanvalsworp: ${r.extraA.map((d) => `<span class="die att extra">${d}</span>`).join('')}` : ''}</div>${r.pairs.map(pairHTML).join('')}</div>`).join('')}</div>
      <div class="actions">${b.done ? '<button class="primary" id="bClose">Sluiten</button>'
        : `<button class="danger" id="bRetreat">Terugtrekken</button><button id="bNext">Volgende ronde</button><button class="primary" id="bAuto2">Automatisch</button>`}</div>`);
    if (b.done) $('bClose').onclick = () => { busy = false; closeModal(); deselect(); if (game.winner === null && b.result === 'won') { selected = b.tgt; refreshUI(); } };
    else {
      $('bRetreat').onclick = () => { game.retreat(b); draw(); };
      $('bNext').onclick = () => { game.battleRound(b); draw(); };
      $('bAuto2').onclick = () => autoRun();
    }
  };
  const autoRun = async () => {
    while (!b.done) {
      game.battleRound(b);
      draw();
      await new Promise((r) => setTimeout(r, $('fast').checked ? 60 : 280));
    }
  };
  if (b.done) draw(); // direct gewonnen door de ondersteuning
  else if (auto) await autoRun();
  else { game.battleRound(b); draw(); }
}

// ---------- Verplaatsen ----------
function openMove(srcId, tgtId) {
  const src = game.t(srcId), tgt = game.t(tgtId);
  const avail = unitsByType(game.movable(src));
  const sel = {};
  const draw = () => {
    const units = Object.entries(sel).flatMap(([k, n]) => avail[k].slice(0, n));
    const size = units.reduce((s, u) => s + UNITS[u.type].size, 0);
    const free = game.free(tgt);
    const ok = units.length > 0 && size <= free && units.length < src.units.length;
    openModal(`<h2>Verplaatsen: ${src.name} → ${tgt.name}</h2>
      <div class="side">${Object.keys(avail).map((k) => `<div class="stepper">${badge(k)}<span class="name">${UNITS[k].name} <span class="muted">(${UNITS[k].size} plek)</span></span>
        <button data-dec="${k}">−</button><span class="val">${sel[k] || 0}</span><button data-inc="${k}">+</button></div>`).join('')}</div>
      <div class="odds">Ruimte in ${tgt.name}: <b style="color:${size > free ? 'var(--bad)' : 'var(--text)'}">${size} / ${free}</b> vrij</div>
      ${units.length >= src.units.length ? '<div class="muted" style="text-align:center">Er moet minstens 1 eenheid achterblijven.</div>' : ''}
      <div class="actions"><button data-close>Annuleren</button><button class="primary" id="mGo" ${ok ? '' : 'disabled'}>Verplaatsen</button></div>`);
    $('modalBox').querySelectorAll('[data-inc]').forEach((b) => b.onclick = () => {
      const k = b.dataset.inc; if ((sel[k] || 0) < avail[k].length) { sel[k] = (sel[k] || 0) + 1; draw(); }
    });
    $('modalBox').querySelectorAll('[data-dec]').forEach((b) => b.onclick = () => {
      const k = b.dataset.dec; if ((sel[k] || 0) > 0) { sel[k]--; draw(); }
    });
    $('mGo').onclick = () => {
      if (game.moveUnits(srcId, tgtId, units)) { view.arrow(srcId, tgtId, '#4dd2ff', 0.9); closeModal(); selected = srcId; refreshUI(); }
    };
  };
  draw();
}

function showGameOver() {
  const w = game.players[game.winner];
  busy = true;
  openModal(`<h2>${w.isAI ? 'Verloren…' : '🏆 Overwinning!'}</h2>
    <p>${w.isAI ? `${w.name} heeft de wereld veroverd.` : 'Je hebt alle vijandelijke legers weggeveegd!'}</p>
    <div class="actions"><button class="primary" onclick="location.reload()">Nieuw spel</button></div>`);
}
