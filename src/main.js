import { generateMap } from './map.js';
import { Game, PHASES, PHASE_NAMES } from './game.js';
import { Renderer } from './render.js';
import { runAITurn } from './ai.js';
import { simulate } from './combat.js';
import { UNITS, UNIT_ORDER, BONUSES, PLAYER_PRESETS, RULES, CLASS_NAMES, REINFORCEMENTS } from './config.js';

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
    <h3>Beurt</h3><ul>
      <li><b>Kopen &amp; droppen</b> – er is geen vast inkomen: geld komt alleen uit olievelden en steden (start: ${RULES.startGold}). Gekochte en gratis eenheden worden per parachute gedropt in een eigen gebied naar keuze (let op de capaciteit).</li>
      <li><b>Aanvallen</b> – kies een eigen gebied en een aangrenzend vijandelijk gebied. Er blijft altijd minstens 1 eenheid achter.</li>
      <li><b>Verplaatsen</b> – verplaats mobiele eenheden naar aangrenzende eigen gebieden (1× per eenheid per beurt).</li>
      <li><b>Rustbonus</b> – val je een beurt niet aan, dan krijg je aan het eind een willekeurige versterking:
        ${REINFORCEMENTS.map((r) => `${r.icon} ${r.name} (${r.desc.toLowerCase()})`).join(', ')}.</li></ul>
    <h3>Gevecht</h3><ul>
      <li>Aanvaller gooit tot ${RULES.attackDice} dobbelstenen, verdediger tot ${RULES.defendDice}. Hoogste worpen worden paarsgewijs vergeleken; gelijk = verdediger wint.</li>
      <li>Elke eenheid telt zijn modifier op bij de worp: basiswaarde + bonus tegen het type tegenstander.</li>
      <li>Vaste eenheden (bunker, antitankgeschut) vallen niet aan en verplaatsen niet, maar zijn goedkoop en sterk in verdediging.</li></ul>
    <h3>Eenheden</h3>
    <table class="units"><tr><th>Eenheid</th><th>Prijs</th><th>Grootte</th><th>Levens</th><th>Mobiel</th><th>Aanval</th><th>Verd.</th><th>Wapen</th></tr>${rows}</table>
    <h3>Gebiedsbonussen</h3><ul>${Object.values(BONUSES).map((b) => `<li>${b.icon} <b>${b.name}</b> – ${b.desc}</li>`).join('')}</ul>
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
  game.startTurn();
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
  if (type === 'buster') view.explode(data.tid);
  if (type === 'reinforcement' && !game.players[data.pid].isAI) toast(`${data.reinforcement.icon} Rustbonus: <b>${data.text}</b>`);
  if (type === 'units') view.sync(game, data.tids);
  if (type === 'owner') { view.sync(game, [data.tid]); view.flash(data.tid, game.players[game.t(data.tid).owner].color); }
  if (type === 'turn') onTurn();
  if (type === 'phase') { deselect(); refreshUI(); }
  if (type === 'gameover') setTimeout(showGameOver, 600);
  if (type === 'eliminated' && !game.players[data.pid].isAI) { game.winner = data.by; setTimeout(showGameOver, 600); }
  if (type !== 'log') refreshUI();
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
  if (human && selected >= 0 && tid !== selected) {
    if (game.phase === 'attack' && game.attackTargets(selected).includes(tid)) return openBattleSetup(selected, tid);
    if (game.phase === 'move' && game.moveTargets(selected).includes(tid)) return openMove(selected, tid);
  }
  selected = tid === selected ? -1 : tid;
  updateHighlights();
  refreshUI();
}

function updateHighlights() {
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
  $('phases').innerHTML = PHASES.map((ph) => `<div class="ph ${ph === game.phase ? 'on' : ''}">${PHASE_NAMES[ph]}</div>`).join('<span class="muted">›</span>');
  const me = game.players.find((x) => !x.isAI);
  const prod = game.production(me.id);
  $('gold').innerHTML = `💰 ${me.gold} <small>(+${game.income(me.id)}${prod.length ? ` · ${prod.map((k) => UNITS[k].short).join('')}` : ''}/beurt)</small>`
    + (me.reserve.length ? ` <span class="chip" title="Eenheden in reserve om te droppen">🪂 ${me.reserve.length}</span>` : '')
    + (me.busters ? ` <span class="chip" title="Bunker busters">💣 ${me.busters}</span>` : '');
  const human = isHumanTurn() && !busy;
  $('nextBtn').disabled = !human;
  $('nextBtn').textContent = game.phase === 'move' ? (p.attacked ? 'Einde beurt ⏭' : 'Einde beurt 🎁') : 'Volgende fase ▶';
  $('nextBtn').title = !p.attacked ? 'Je hebt deze beurt niet aangevallen: je krijgt een rustbonus' : '';

  let hint = '';
  if (game.winner !== null) hint = 'Spel afgelopen';
  else if (!isHumanTurn()) hint = `<b style="color:${p.color}">${p.name}</b> is aan zet…`;
  else if (game.phase === 'buy') hint = selected >= 0 && game.t(selected).owner === p.id ? (p.reserve.length ? 'Drop je reserve of koop eenheden in het paneel rechts' : 'Koop eenheden in het paneel rechts')
    : p.reserve.length ? `Je hebt ${p.reserve.length} eenheden in reserve: kies een eigen gebied om ze te droppen` : 'Kies een eigen gebied om eenheden te kopen';
  else if (game.phase === 'attack') hint = selected >= 0 && game.canAttackFrom(selected) ? 'Kies een rood oplichtend vijandelijk gebied om aan te vallen'
    : `Kies een eigen gebied om vanuit aan te vallen${p.attacked ? '' : ' — of sla over voor een rustbonus 🎁'}`;
  else if (game.phase === 'move') hint = selected >= 0 && game.canMoveFrom(selected) ? 'Kies een blauw oplichtend eigen gebied' : 'Kies een eigen gebied om eenheden te verplaatsen';
  $('hint').innerHTML = hint;
  updateHighlights();
  renderPanel();
}

function reserveSummary() {
  const me = game.players.find((x) => !x.isAI);
  if (!me.reserve.length && !me.busters) return '';
  const rc = {};
  for (const k of me.reserve) rc[k] = (rc[k] || 0) + 1;
  return `<div class="sect"><h3>Jouw voorraad</h3>
    ${UNIT_ORDER.filter((k) => rc[k]).map((k) => `<div class="urow">🪂 ${badge(k)} ${UNITS[k].name}<span class="n">×${rc[k]}</span></div>`).join('')}
    ${me.busters ? `<div class="urow">💣 Bunker buster<span class="n">×${me.busters}</span></div>` : ''}
    <div class="muted" style="margin-top:6px">Reserve drop je in de koopfase; een buster stuur je mee met een aanval op een gebied met verdedigingswerken.</div></div>`;
}

function renderPanel() {
  const el = $('panel');
  if (selected < 0) {
    el.innerHTML = `<h2>Overzicht</h2><div class="owner">Klik op een gebied voor details.</div>
      ${reserveSummary()}
      <div class="sect"><h3>Eenheden</h3>${UNIT_ORDER.map((k) => `<div class="urow">${badge(k)} ${UNITS[k].name}<span class="muted" style="margin-left:auto">${UNITS[k].desc}</span></div>`).join('')}</div>`;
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
  if (t.bonus) html += `<div class="bonusline">${BONUSES[t.bonus].icon} <b>${BONUSES[t.bonus].name}</b> – ${BONUSES[t.bonus].desc}</div>`;
  html += `<div class="unitlist">${UNIT_ORDER.filter((k) => counts[k]).map((k) =>
    `<div class="urow">${badge(k)} ${UNITS[k].name} <span class="muted">(${UNITS[k].size} plek)</span><span class="n">×${counts[k]}</span></div>`).join('')}</div>`;
  html += `<div class="kv"><span>Grenst aan</span><span>${t.neighbors.length} gebieden</span></div>`;

  const mine = isHumanTurn() && !busy && t.owner === game.current;
  if (mine && game.phase === 'buy' && game.player.reserve.length) {
    const rc = {};
    for (const k of game.player.reserve) rc[k] = (rc[k] || 0) + 1;
    html += `<div class="sect"><h3>🪂 Reserve droppen</h3>${UNIT_ORDER.filter((k) => rc[k]).map((k) =>
      `<button class="buybtn" data-place="${k}" ${game.canPlace(t.id, k) ? '' : 'disabled'}>${badge(k)} ${UNITS[k].name}
        <span class="meta"><b>×${rc[k]}</b><br>${UNITS[k].size} plek</span></button>`).join('')}
      ${Object.keys(rc).length ? `<button class="buybtn" data-placeall>Alles droppen dat past</button>` : ''}</div>`;
  }
  if (mine && game.phase === 'buy') {
    html += `<div class="sect"><h3>Kopen (💰 ${game.player.gold})</h3>${UNIT_ORDER.map((k) => {
      const u = UNITS[k];
      return `<button class="buybtn" data-buy="${k}" ${game.canBuy(t.id, k) ? '' : 'disabled'} title="${u.desc}">${badge(k)} ${u.name}
        <span class="meta"><b>${u.cost}</b><br>${u.size} plek${u.mobile ? '' : ' · vast'}</span></button>`;
    }).join('')}</div>`;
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
  el.querySelectorAll('[data-place]').forEach((b) => b.onclick = () => { game.place(t.id, b.dataset.place); refreshUI(); });
  el.querySelector('[data-placeall]')?.addEventListener('click', () => {
    for (const k of ['tank', 'raket', 'soldaat', 'bunker', 'pak']) while (game.canPlace(t.id, k)) game.place(t.id, k);
    refreshUI();
  });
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
  const canBust = game.canBuster(tgtId);
  let useBuster = false;
  const draw = () => {
    const total = Object.values(sel).reduce((a, b) => a + b, 0);
    const units = chosen();
    const victim = useBuster ? game.busterVictim(tgtId) : null;
    const defenders = tgt.units.filter((u) => u !== victim);
    const odds = units.length ? simulate(units, defenders, tgt.bonus === 'fort', 300) : { winProb: 0 };
    openModal(`<h2>Aanval: ${src.name} → ${tgt.name}</h2>
      <div class="sides">
        <div class="side"><h4><span class="dot" style="background:${me.color};width:10px;height:10px;border-radius:50%"></span>Aanvallers (${total}/${max})</h4>
          ${Object.keys(avail).map((k) => `<div class="stepper">${badge(k)}<span class="name">${UNITS[k].name}</span>
            <button data-dec="${k}">−</button><span class="val">${sel[k] || 0}</span><button data-inc="${k}">+</button></div>`).join('')}
          <div class="muted">Max ${max}: er blijft minstens 1 eenheid achter.</div></div>
        <div class="vs">VS</div>
        <div class="side"><h4><span style="color:${foe.color}">■</span> Verdedigers ${tgt.bonus === 'fort' ? '🏰 +1' : ''}</h4>${compHTML(defenders)}
          ${victim ? `<div class="urow busted">💣 ${badge(victim.type)} ${UNITS[victim.type].name}<span class="n">gesloopt</span></div>` : ''}</div>
      </div>
      ${canBust ? `<label class="busterToggle ${useBuster ? 'on' : ''}"><input type="checkbox" id="bBuster" ${useBuster ? 'checked' : ''}/>
        💣 Bunker buster meesturen <span class="muted">(${game.player.busters} beschikbaar) — sloopt vóór het gevecht een ${UNITS[game.busterVictim(tgtId).type].name.toLowerCase()}${tgt.units.length === 1 ? '; dit is de enige verdediger, dus je wint direct' : ''}</span></label>` : ''}
      <div class="odds">Geschatte winkans: <b style="color:${odds.winProb > 0.6 ? 'var(--good)' : odds.winProb > 0.35 ? 'var(--accent)' : 'var(--bad)'}">${Math.round(odds.winProb * 100)}%</b></div>
      <div class="actions"><button data-close>Annuleren</button><button id="bStep" ${total ? '' : 'disabled'}>1 ronde</button><button class="primary" id="bAuto" ${total ? '' : 'disabled'}>Aanvallen tot het einde</button></div>`);
    $('modalBox').querySelectorAll('[data-inc]').forEach((b) => b.onclick = () => {
      const k = b.dataset.inc; if ((sel[k] || 0) < avail[k].length && total < max) { sel[k] = (sel[k] || 0) + 1; draw(); }
    });
    $('modalBox').querySelectorAll('[data-dec]').forEach((b) => b.onclick = () => {
      const k = b.dataset.dec; if ((sel[k] || 0) > 0) { sel[k]--; draw(); }
    });
    if ($('bBuster')) $('bBuster').onchange = (e) => { useBuster = e.target.checked; draw(); };
    const start = (auto) => runBattle(game.startBattle(srcId, tgtId, chosen(), { buster: useBuster }), auto);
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
        <div class="side"><h4><span style="color:${foe.color}">■</span> ${foe.name} (${b.def.length}) ${b.fort ? '🏰' : ''}</h4>${compHTML(b.def)}</div>
      </div>${b.busted ? `<div class="bustline">💣 De bunker buster sloopte een ${UNITS[b.busted].name.toLowerCase()}${!b.rounds.length && b.result === 'won' ? ' — geen verdedigers meer over!' : '.'}</div>` : ''}${res}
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
  if (b.done) draw(); // direct gewonnen door de buster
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
