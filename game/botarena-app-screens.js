// BotArena screens: arena (live duel), replay, leaderboard, version
// comparison and the developer page. Every screen is driven by the real
// duel engine — nothing here is hard-coded results. A duel is computed
// once from (bot A, bot B, seed); stepping simply reveals more of its
// deterministic log, so play, pause, step back and replay always agree.

import {
  explainOrderOutcome, runRoundRobinLeague, runSealedBidDuel, compareBotVersions,
  ORDERS_PER_DUEL, START_CAPACITY,
} from './duel-engine-sealed-bid-rules.js';
import {
  REFERENCE_BOTS, BOT_VERSIONS, BOT_INTERFACE_EXAMPLE,
  botVersionById, makeCustomBot, referenceBotById,
} from './reference-bots-bot-interface.js';
import {
  downloadDuelLogJson, exportDuelLogJson, importDuelLogFile, importDuelLogJson,
} from './duel-log-export-import-json.js';

const params = new URLSearchParams(location.search);
const intParam = (name, fallback) => {
  const value = Number.parseInt(params.get(name) ?? '', 10);
  return Number.isInteger(value) ? value : fallback;
};

const customBots = [];
const allBots = () => [...REFERENCE_BOTS, ...customBots];
const botById = (id) => allBots().find((bot) => bot.id === id) ?? botVersionById(id) ?? REFERENCE_BOTS[0];

const state = {
  screen: ['arena', 'replay', 'league', 'compare', 'developer'].includes(params.get('screen'))
    ? params.get('screen') : 'arena',
  arena: {
    aId: params.get('a') ?? 'marge',
    bId: params.get('b') ?? 'taktik',
    seed: intParam('seed', 20261227),
    cursor: intParam('step', 18),
    playing: false,
    speed: 1,
    timer: null,
  },
  replay: {
    aId: params.get('a') ?? 'marge',
    bId: params.get('b') ?? 'taktik',
    seed: intParam('seed', 20261227),
    cursor: intParam('step', 41),
    importedLog: null,
    notice: '',
  },
  league: { seed: intParam('seed', 20261227), result: null },
  compare: {
    xId: params.get('x') ?? 'taktik-v1',
    yId: params.get('y') ?? 'taktik-v2',
    seed: intParam('seed', 20261227),
    opponentIds: ['sprint', 'marge', 'zufall-fix'],
    result: null,
  },
  developer: { notice: '', noticeOk: true },
};

const app = document.querySelector('#app');
const esc = (text) => String(text).replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

// Flatten a duel log into 60 steps (playing 1 orders 1–30, then playing 2),
// each row annotated with the seat bot ids/names of its playing.
function duelSteps(log) {
  const nameOf = (id) => log.bots.find((bot) => bot.id === id)?.name ?? id;
  const steps = [];
  for (const playing of log.playings) {
    for (const row of playing.rows) {
      steps.push({ ...row, seatIds: playing.seats, seatNames: playing.seats.map(nameOf) });
    }
  }
  return steps;
}

// Cumulative duel totals (both playings) after `cursor` revealed steps.
function totalsAtCursor(log, steps, cursor) {
  const totals = Object.fromEntries(log.bots.map((bot) => [bot.id, 0]));
  const won = Object.fromEntries(log.bots.map((bot) => [bot.id, 0]));
  for (let i = 0; i < cursor; i++) {
    const step = steps[i];
    step.seatIds.forEach((id, seat) => { totals[id] += step.earned[seat]; });
    if (step.winnerSeat) won[step.seatIds[step.winnerSeat - 1]] += 1;
  }
  return { totals, won };
}

function botOptions(selectedId, bots = allBots()) {
  return bots.map((bot) => `<option value="${esc(bot.id)}" ${bot.id === selectedId ? 'selected' : ''}>${esc(bot.name)}</option>`).join('');
}

function seedHashLine(log, size = 19) {
  return `<span class="seedline" style="font-size:${size}px">seed ${log.seed} · log <span class="hash">#${log.hash}</span></span>`;
}

// ---------------------------------------------------------------- arena
function renderArenaLiveDuel() {
  const { arena } = state;
  const botA = botById(arena.aId);
  const botB = botById(arena.bId);
  const log = runSealedBidDuel(botA, botB, arena.seed);
  const steps = duelSteps(log);
  arena.cursor = Math.max(0, Math.min(steps.length, arena.cursor));
  const current = arena.cursor > 0 ? steps[arena.cursor - 1] : null;
  const next = arena.cursor < steps.length ? steps[arena.cursor] : null;
  const shown = current ?? next;
  const { totals, won } = totalsAtCursor(log, steps, arena.cursor);
  const finished = arena.cursor >= steps.length;
  const playingNow = shown.playing;
  const seatBots = shown.seatIds.map(botById);
  const capacityNow = current && current.playing === playingNow
    ? current.capacityAfter : [START_CAPACITY, START_CAPACITY];
  const playingScore = current && current.playing === playingNow ? current.scoreAfter : [0, 0];

  const botCard = (seat) => {
    const bot = seatBots[seat];
    const bid = current && current.playing === playingNow ? current.bids[seat] : null;
    const note = current && current.playing === playingNow ? current.bidNotes[seat] : '';
    const wonOrder = current && current.playing === playingNow && current.winnerSeat === seat + 1;
    return `
    <article class="bot-card ${seat === 0 ? 'seat-a' : 'seat-b'} ${wonOrder ? 'is-winner' : ''}">
      <div class="seat">Seat ${seat + 1}${seat === 0 ? ' · wins ties' : ''} · ${playingNow === 1 ? 'first' : 'second'} playing</div>
      <div class="name">${esc(bot.name)}</div>
      <div class="blurb">${esc(bot.blurb ?? '')}</div>
      <div class="big-score">${totals[bot.id]}</div>
      <div class="score-label">duel total · ${playingScore[seat]} this playing · ${won[bot.id]} orders won</div>
      <div class="capbar" role="img" aria-label="capacity ${capacityNow[seat]} of ${START_CAPACITY} left"><div style="width:${(capacityNow[seat] / START_CAPACITY) * 100}%"></div></div>
      <div class="cap-note"><span>capacity left</span><strong>${capacityNow[seat]} / ${START_CAPACITY} units</strong></div>
      <div class="bid-reveal ${wonOrder ? 'won' : ''}">
        <span class="bid-label">sealed bid</span>
        <span class="bid-value">${current && current.playing === playingNow ? (bid === null ? 'pass' : bid) : '•••'}</span>
        <span class="bid-note">${wonOrder ? `wins · +${current.earned[seat]} pts` : esc(note)}</span>
      </div>
    </article>`;
  };

  const order = shown;
  const dots = steps.map((step, i) => {
    const cls = i < arena.cursor
      ? (step.winnerSeat === null ? 'won-none' : step.winnerSeat === 1 ? 'won-a' : 'won-b')
      : '';
    return `<span class="${cls} ${i === arena.cursor - 1 ? 'current' : ''} ${i === ORDERS_PER_DUEL ? 'playing-break' : ''}" title="Playing ${step.playing}, order ${step.order}"></span>`;
  }).join('');

  const logRows = steps.slice(Math.max(0, arena.cursor - 9), arena.cursor).map((step) => `
    <tr class="${step === current ? 'current' : ''}">
      <td>P${step.playing}#${step.order}</td><td>${step.size}u/≤${step.ceiling}</td>
      <td>${step.bids[0] ?? 'pass'}</td><td>${step.bids[1] ?? 'pass'}</td>
      <td class="${step.winnerSeat === 1 ? 'win-a' : step.winnerSeat === 2 ? 'win-b' : 'win-none'}">${step.winnerSeat ? esc(step.seatNames[step.winnerSeat - 1]) : 'nobody'}</td>
      <td>${step.scoreAfter[0]}–${step.scoreAfter[1]}</td>
    </tr>`).join('');

  const verdict = finished
    ? (log.winnerId === null
      ? `🤝 Draw — both bots finish on ${log.totals[botA.id]} points over the two playings.`
      : `🏆 ${esc(botById(log.winnerId).name)} wins the duel ${Math.max(log.totals[botA.id], log.totals[botB.id])}–${Math.min(log.totals[botA.id], log.totals[botB.id])} over both playings (seats swapped, capacity reset to 24).`)
    : current
      ? esc(explainOrderOutcome(current, current.seatNames))
      : 'Press play or step forward: both bots bid in secret, then the bids are revealed.';

  app.innerHTML = `
  <div class="arena-grid">
    <section class="panel">
      <div class="controls">
        <div class="field"><label for="arena-a">Bot A (Seat 1 first)</label>
          <select id="arena-a">${botOptions(arena.aId)}</select></div>
        <div class="field"><label for="arena-b">Bot B</label>
          <select id="arena-b">${botOptions(arena.bId)}</select></div>
        <div class="field"><label for="arena-seed">Seed</label>
          <input id="arena-seed" type="number" value="${arena.seed}"></div>
        <button class="btn primary" id="arena-new" type="button">New duel</button>
        <span style="margin-left:auto">${seedHashLine(log, 21)}</span>
      </div>

      <div class="versus">
        ${botCard(0)}
        <div class="order-card">
          <div class="order-kicker">Playing ${playingNow} of 2 · seats ${playingNow === 1 ? 'as chosen' : 'swapped'}</div>
          <div class="order-kicker">Order ${order.order} / ${ORDERS_PER_DUEL}</div>
          <div class="cubes">${Array.from({ length: 5 }, (_, i) => `<span class="${i < order.size ? '' : 'empty'}"></span>`).join('')}</div>
          <div class="order-size">${order.size} <small>units</small></div>
          <div class="order-meta">ceiling <strong>${order.ceiling} pts</strong><br>
          cost <strong>${order.cost} pts</strong> (3 × ${order.size})<br>
          valid bid: <strong>${order.cost + 1}–${order.ceiling}</strong>${order.ceiling <= order.cost ? '<br><strong>no valid bid exists</strong>' : ''}</div>
        </div>
        ${botCard(1)}
      </div>

      <div class="transport">
        <button class="btn" id="arena-restart" type="button" title="Back to order 1">⏮ Restart</button>
        <button class="btn" id="arena-back" type="button" ${arena.cursor === 0 ? 'disabled' : ''}>◀ Step back</button>
        <button class="btn primary" id="arena-play" type="button">${arena.playing ? '⏸ Pause' : '▶ Play'}</button>
        <button class="btn" id="arena-step" type="button" ${finished ? 'disabled' : ''}>Step forward ▶</button>
        <div class="field"><label for="arena-speed">Speed</label>
          <select id="arena-speed" style="min-width:84px">
            ${[0.5, 1, 2, 4].map((s) => `<option value="${s}" ${arena.speed === s ? 'selected' : ''}>${s}×</option>`).join('')}
          </select></div>
        <span class="spacer"></span>
        <span class="badge amber">order ${Math.min(arena.cursor, 60)} / 60 revealed</span>
        <button class="btn small" id="arena-export" type="button">⬇ Export log JSON</button>
        <button class="btn small cyan" id="arena-replay" type="button">↺ Open in replay</button>
      </div>
      <div class="progress-dots" aria-hidden="true">${dots}</div>
      <p class="verdict">${verdict}</p>
    </section>

    <aside class="panel">
      <h3>Order log <span class="badge">live</span></h3>
      <p class="sub">Both sealed bids, the winner, and the running score of the current playing. Amber = Seat 1, cyan = Seat 2.</p>
      <table class="compact"><thead><tr><th>#</th><th>u/≤ceil</th><th>${esc(seatBots[0].name)}</th><th>${esc(seatBots[1].name)}</th><th>Winner</th><th>Score</th></tr></thead>
      <tbody>${logRows || '<tr><td colspan="6">No orders revealed yet.</td></tr>'}</tbody></table>
      <p class="sub" style="margin-top:12px">Same seed + same bots = same log, every time.
      Duel hash <span class="mono" style="color:var(--cyan)">#${log.hash}</span> is computed over the full 60-order log.</p>
    </aside>
  </div>`;

  const restart = (patch) => { stopArenaPlayback(); Object.assign(arena, patch, { cursor: 0 }); render(); };
  document.querySelector('#arena-a').addEventListener('change', (e) => restart({ aId: e.target.value }));
  document.querySelector('#arena-b').addEventListener('change', (e) => restart({ bId: e.target.value }));
  document.querySelector('#arena-new').addEventListener('click', () => {
    restart({ seed: Number.parseInt(document.querySelector('#arena-seed').value, 10) || 0 });
  });
  document.querySelector('#arena-restart').addEventListener('click', () => restart({}));
  document.querySelector('#arena-back').addEventListener('click', () => { stopArenaPlayback(); arena.cursor -= 1; render(); });
  document.querySelector('#arena-step').addEventListener('click', () => { stopArenaPlayback(); arena.cursor += 1; render(); });
  document.querySelector('#arena-play').addEventListener('click', () => {
    if (arena.playing) { stopArenaPlayback(); render(); return; }
    if (finished) arena.cursor = 0;
    arena.playing = true;
    arena.timer = setInterval(() => {
      arena.cursor += 1;
      if (arena.cursor >= 60) stopArenaPlayback();
      render();
    }, 900 / arena.speed);
    render();
  });
  document.querySelector('#arena-speed').addEventListener('change', (e) => { arena.speed = Number(e.target.value); });
  document.querySelector('#arena-export').addEventListener('click', () => downloadDuelLogJson(log));
  document.querySelector('#arena-replay').addEventListener('click', () => {
    stopArenaPlayback();
    Object.assign(state.replay, { aId: arena.aId, bId: arena.bId, seed: arena.seed, cursor: Math.max(1, arena.cursor), importedLog: null });
    state.screen = 'replay';
    render();
  });
}

function stopArenaPlayback() {
  state.arena.playing = false;
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
}

// ---------------------------------------------------------------- replay
function renderReplayFromSeed() {
  const { replay } = state;
  const log = replay.importedLog
    ?? runSealedBidDuel(botById(replay.aId), botById(replay.bId), replay.seed);
  const steps = duelSteps(log);
  replay.cursor = Math.max(1, Math.min(steps.length, replay.cursor));
  const current = steps[replay.cursor - 1];
  const { totals } = totalsAtCursor(log, steps, replay.cursor);
  const [nameA, nameB] = log.bots.map((bot) => bot.name);

  const rows = steps.map((step, i) => `
    <tr class="${i === replay.cursor - 1 ? 'current' : i >= replay.cursor ? 'future' : ''}" data-step="${i + 1}" style="cursor:pointer">
      <td>P${step.playing}#${step.order}</td><td>${step.size}u/≤${step.ceiling}</td>
      <td>${step.bids[0] ?? 'pass'}</td><td>${step.bids[1] ?? 'pass'}</td>
      <td class="${step.winnerSeat === 1 ? 'win-a' : step.winnerSeat === 2 ? 'win-b' : 'win-none'}">${step.winnerSeat ? esc(step.seatNames[step.winnerSeat - 1]) : 'nobody'}</td>
      <td>${step.capacityAfter[0]}/${step.capacityAfter[1]}</td>
      <td>${step.scoreAfter[0]}–${step.scoreAfter[1]}</td>
    </tr>`).join('');

  app.innerHTML = `
  <div class="replay-banner">
    <div><div class="banner-label">Replay · seed</div><div class="seed-big">${log.seed}</div></div>
    <div><div class="banner-label">Duel-log hash</div><div class="hash-big">#${log.hash}</div></div>
    <div style="margin-left:auto;text-align:right">
      <div class="banner-label">${esc(nameA)} vs ${esc(nameB)}${replay.importedLog ? ' · imported log' : ''}</div>
      <div style="font-size:21px;font-weight:800;margin-top:6px">
        ${log.winnerId === null ? 'Draw' : `${esc(log.bots.find((b) => b.id === log.winnerId).name)} wins`} ·
        ${esc(nameA)} ${log.totals[log.bots[0].id]}–${log.totals[log.bots[1].id]} ${esc(nameB)}</div>
      <div class="sub" style="margin:2px 0 0">same seed + same bots → this exact log, every time</div>
    </div>
  </div>

  <div class="replay-grid">
    <section class="panel">
      <div class="controls">
        <div class="field"><label for="replay-a">Bot A</label><select id="replay-a">${botOptions(replay.aId)}</select></div>
        <div class="field"><label for="replay-b">Bot B</label><select id="replay-b">${botOptions(replay.bId)}</select></div>
        <div class="field"><label for="replay-seed">Open seed</label><input id="replay-seed" type="number" value="${replay.seed}"></div>
        <button class="btn primary" id="replay-open" type="button">Open replay</button>
        <button class="btn" id="replay-export" type="button">⬇ Export JSON</button>
      </div>

      <div class="versus" style="grid-template-columns:1fr 190px 1fr">
        ${[0, 1].map((seat) => `
        <article class="bot-card ${seat === 0 ? 'seat-a' : 'seat-b'} ${current.winnerSeat === seat + 1 ? 'is-winner' : ''}" style="order:${seat === 0 ? 1 : 3}">
          <div class="seat">Seat ${seat + 1}${seat === 0 ? ' · wins ties' : ''}</div>
          <div class="name">${esc(current.seatNames[seat])}</div>
          <div class="big-score" style="font-size:40px">${totals[current.seatIds[seat]]}</div>
          <div class="score-label">duel total so far · capacity ${current.capacityAfter[seat]}/${START_CAPACITY}</div>
          <div class="bid-reveal ${current.winnerSeat === seat + 1 ? 'won' : ''}">
            <span class="bid-label">bid</span>
            <span class="bid-value">${current.bids[seat] ?? 'pass'}</span>
            <span class="bid-note">${current.winnerSeat === seat + 1 ? `+${current.earned[seat]} pts` : esc(current.bidNotes[seat])}</span>
          </div>
        </article>`).join('')}
        <div class="order-card" style="order:2">
          <div class="order-kicker">Playing ${current.playing} · order ${current.order}/${ORDERS_PER_DUEL}</div>
          <div class="cubes">${Array.from({ length: 5 }, (_, i) => `<span class="${i < current.size ? '' : 'empty'}"></span>`).join('')}</div>
          <div class="order-size">${current.size} <small>units</small></div>
          <div class="order-meta">ceiling <strong>${current.ceiling}</strong> · cost <strong>${current.cost}</strong></div>
        </div>
      </div>

      <p class="verdict"><strong>Why:</strong> ${esc(explainOrderOutcome(current, current.seatNames))}</p>

      <div class="transport">
        <button class="btn" id="replay-first" type="button">⏮ First</button>
        <button class="btn" id="replay-back" type="button" ${replay.cursor <= 1 ? 'disabled' : ''}>◀ Prev order</button>
        <input id="replay-range" type="range" min="1" max="60" value="${replay.cursor}" style="flex:1" aria-label="Replay position">
        <button class="btn" id="replay-next" type="button" ${replay.cursor >= 60 ? 'disabled' : ''}>Next order ▶</button>
        <button class="btn" id="replay-last" type="button">Last ⏭</button>
        <span class="badge amber">step ${replay.cursor} / 60</span>
      </div>
      ${replay.notice ? `<div class="notice ok">${esc(replay.notice)}</div>` : ''}
    </section>

    <aside class="panel">
      <h3>Full duel log</h3>
      <p class="sub">Click any order to jump to it. P1/P2 = the two playings, seats swapped, capacity reset to 24. Score is the current playing; cards show duel totals.</p>
      <div class="log-scroll" style="max-height:470px">
      <table class="compact"><thead><tr><th>#</th><th>u/≤ceil</th><th>S1 bid</th><th>S2 bid</th><th>Winner</th><th>Cap</th><th>Score</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    </aside>
  </div>`;

  const open = (patch) => { Object.assign(replay, patch, { importedLog: null, notice: '' }); render(); };
  document.querySelector('#replay-open').addEventListener('click', () => open({
    aId: document.querySelector('#replay-a').value,
    bId: document.querySelector('#replay-b').value,
    seed: Number.parseInt(document.querySelector('#replay-seed').value, 10) || 0,
    cursor: 1,
  }));
  document.querySelector('#replay-export').addEventListener('click', () => downloadDuelLogJson(log));
  const go = (cursor) => { replay.cursor = cursor; render(); };
  document.querySelector('#replay-first').addEventListener('click', () => go(1));
  document.querySelector('#replay-last').addEventListener('click', () => go(60));
  document.querySelector('#replay-back').addEventListener('click', () => go(replay.cursor - 1));
  document.querySelector('#replay-next').addEventListener('click', () => go(replay.cursor + 1));
  document.querySelector('#replay-range').addEventListener('input', (e) => go(Number(e.target.value)));
  app.querySelectorAll('tr[data-step]').forEach((row) => {
    row.addEventListener('click', () => go(Number(row.dataset.step)));
  });
  const currentRow = app.querySelector('tr.current');
  const logBox = app.querySelector('.log-scroll');
  if (currentRow && logBox) logBox.scrollTop = Math.max(0, currentRow.offsetTop - logBox.clientHeight / 2);
}

// ------------------------------------------------------------ leaderboard
function renderLeaderboardRoundRobin() {
  const { league } = state;
  if (!league.result || league.result.leagueSeed !== league.seed) {
    league.result = runRoundRobinLeague(REFERENCE_BOTS, league.seed);
  }
  const { standings, fixtures } = league.result;
  const medals = ['🥇', '🥈', '🥉'];
  const rows = standings.map((row, i) => `
    <tr class="${i === 0 ? 'rank-1' : ''}">
      <td><span class="medal">${medals[i] ?? `${i + 1}.`}</span> <strong>${esc(row.name)}</strong></td>
      <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
      <td><strong>${row.leaguePoints}</strong></td>
      <td>${row.averageScore.toFixed(1)}</td><td>${row.ordersWon}</td>
    </tr>`).join('');
  const fixtureRows = fixtures.map((fixture) => `
    <tr><td>${esc(botById(fixture.a).name)} vs ${esc(botById(fixture.b).name)}</td>
    <td class="mono">${fixture.seed}</td>
    <td>${fixture.totals[fixture.a]}–${fixture.totals[fixture.b]}</td>
    <td>${fixture.winnerId ? esc(botById(fixture.winnerId).name) : 'draw'}</td></tr>`).join('');

  app.innerHTML = `
  <div class="two-col">
    <section class="panel">
      <h2>🏆 Leaderboard — round-robin league</h2>
      <p class="sub">Every built-in bot meets every other in <strong>both seat orders</strong>
      (${fixtures.length} duels; each duel itself plays the 30 orders twice with seats swapped).
      League points: <strong>3 per win, 1 per draw</strong>. Average score is duel points per duel.</p>
      <div class="controls" style="margin-bottom:12px">
        <div class="field"><label for="league-seed">League seed</label>
          <input id="league-seed" type="number" value="${league.seed}"></div>
        <button class="btn primary" id="league-run" type="button">Run league</button>
        <span class="badge">deterministic · same seed, same table</span>
      </div>
      <table><thead><tr><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th><th>Orders won</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="sub" style="margin-top:12px">Volume bidding (Sprint) wins the most orders but earns
      1 point each; margin and capacity-aware bots earn far more per unit of their 24 capacity.
      That tension is the game.</p>
    </section>
    <aside class="panel">
      <h3>All ${fixtures.length} fixtures</h3>
      <p class="sub">Each fixture is a full duel on its own derived seed — open any seed in Replay to step through it.</p>
      <div class="log-scroll" style="max-height:520px">
      <table><thead><tr><th>Fixture</th><th>Seed</th><th>Score</th><th>Winner</th></tr></thead>
      <tbody>${fixtureRows}</tbody></table></div>
    </aside>
  </div>`;

  document.querySelector('#league-run').addEventListener('click', () => {
    league.seed = Number.parseInt(document.querySelector('#league-seed').value, 10) || 0;
    league.result = null;
    render();
  });
}

// -------------------------------------------------------- version compare
function renderVersionComparison() {
  const { compare } = state;
  const versionX = botVersionById(compare.xId);
  const versionY = botVersionById(compare.yId);
  const opponents = compare.opponentIds.map((id) => referenceBotById(id));
  const seeds = [compare.seed, compare.seed + 101, compare.seed + 202];
  const result = compareBotVersions(versionX, versionY, opponents, seeds);
  compare.result = result;

  const runRows = result.runs.map((run) => `
    <tr><td>${esc(run.opponent)}</td><td class="mono">${run.seed}</td>
    <td>${run.xScore}–${run.xAgainst}</td><td>${run.yScore}–${run.yAgainst}</td>
    <td class="${run.yScore - run.xScore >= 0 ? 'win-b' : 'win-a'}">${run.yScore - run.xScore >= 0 ? '+' : ''}${run.yScore - run.xScore}</td></tr>`).join('');

  const changed = result.changedOrders.slice(0, 60).map((change) => `
    <tr><td>${esc(change.opponent)} · P${change.playing}#${change.order}</td>
    <td>${change.size}u / ≤${change.ceiling}</td>
    <td>${change.xBid ?? 'pass'} → ${change.yBid ?? 'pass'}</td>
    <td>${change.xWon ? `won +${change.xEarned}` : '—'} → ${change.yWon ? `won +${change.yEarned}` : '—'}</td></tr>`).join('');

  app.innerHTML = `
  <section class="panel">
    <h2>⇄ Version comparison — same opponents, same seeds</h2>
    <p class="sub" style="margin-bottom:8px">Version X and version Y each face the same three opponents
    on the same three seeds (${seeds.join(', ')}), so every point of difference is the tuning, not the draw.</p>
    <div class="controls">
      <div class="field"><label for="compare-x">Version X</label>
        <select id="compare-x">${botOptions(compare.xId, BOT_VERSIONS)}</select></div>
      <div class="field"><label for="compare-y">Version Y</label>
        <select id="compare-y">${botOptions(compare.yId, BOT_VERSIONS)}</select></div>
      ${compare.opponentIds.map((id, i) => `
      <div class="field"><label for="compare-opp-${i}">Opponent ${i + 1}</label>
        <select id="compare-opp-${i}">${botOptions(id, REFERENCE_BOTS)}</select></div>`).join('')}
      <div class="field"><label for="compare-seed">Base seed</label>
        <input id="compare-seed" type="number" value="${compare.seed}"></div>
      <button class="btn primary" id="compare-run" type="button">Compare</button>
    </div>

    <div class="diff-hero">
      <div class="diff-card x"><div class="who">${esc(versionX.name)} · ${result.versionX.wins}/9 duel wins</div>
        <div class="total">${result.versionX.total}</div><div class="who">${esc(versionX.blurb)}</div></div>
      <div class="diff-mid">
        <div class="delta ${result.difference < 0 ? 'neg' : ''}">${result.difference >= 0 ? '+' : ''}${result.difference}</div>
        <div class="delta-label">points, Y − X, over 9 identical duels<br>${result.changedOrders.length} orders changed</div>
      </div>
      <div class="diff-card y"><div class="who">${esc(versionY.name)} · ${result.versionY.wins}/9 duel wins</div>
        <div class="total">${result.versionY.total}</div><div class="who">${esc(versionY.blurb)}</div></div>
    </div>

    <div class="two-col" style="grid-template-columns:1fr 1.15fr">
      <div>
        <h3>Per-duel scores (version – opponent)</h3>
        <table><thead><tr><th>Opponent</th><th>Seed</th><th>${esc(versionX.name)}</th><th>${esc(versionY.name)}</th><th>Δ</th></tr></thead>
        <tbody>${runRows}</tbody></table>
      </div>
      <div>
        <h3>Orders where the result changed <span class="badge">${result.changedOrders.length} total</span></h3>
        <div class="log-scroll" style="max-height:300px">
        <table><thead><tr><th>Where</th><th>Order</th><th>Bid X → Y</th><th>Outcome X → Y</th></tr></thead>
        <tbody>${changed || '<tr><td colspan="4">No order changed — the versions bid identically.</td></tr>'}</tbody></table></div>
      </div>
    </div>

    <div class="verdict" style="border-left-color:var(--cyan)">
      <strong>{ } Developer:</strong> a bot is one function —
      <span class="mono">bid(visibleState) → whole-number bid | null</span> (pass).
      It sees order size, ceiling and its own capacity left; valid only above cost, at or below the ceiling.
      <button class="btn small" id="compare-export" type="button">⬇ Export a duel log (JSON)</button>
      <button class="btn small cyan" id="compare-dev" type="button">Open developer page</button>
    </div>
  </section>`;

  const rerun = () => {
    compare.xId = document.querySelector('#compare-x').value;
    compare.yId = document.querySelector('#compare-y').value;
    compare.opponentIds = compare.opponentIds.map((_, i) => document.querySelector(`#compare-opp-${i}`).value);
    compare.seed = Number.parseInt(document.querySelector('#compare-seed').value, 10) || 0;
    render();
  };
  document.querySelector('#compare-run').addEventListener('click', rerun);
  document.querySelector('#compare-export').addEventListener('click', () => {
    downloadDuelLogJson(runSealedBidDuel(versionY, opponents[0], seeds[0]));
  });
  document.querySelector('#compare-dev').addEventListener('click', () => { state.screen = 'developer'; render(); });
}

// -------------------------------------------------------------- developer
function renderDeveloperPage() {
  const { developer } = state;
  const sampleLog = runSealedBidDuel(botById(state.arena.aId), botById(state.arena.bId), state.arena.seed);
  app.innerHTML = `
  <div class="dev-grid">
    <section class="panel">
      <h2>{ } Developer — the bot interface</h2>
      <p class="sub">A bot is a JavaScript function that receives the visible state and returns
      a bid or pass. Add one to <span class="mono">reference-bots-bot-interface.js</span> and it
      appears in every screen. Keep it deterministic: derive randomness from the seed, never
      <span class="mono">Math.random()</span>, or replays diverge.</p>
      <pre class="code">${esc(BOT_INTERFACE_EXAMPLE)}</pre>
      <h3 style="margin-top:16px">Built-in reference bots</h3>
      <div class="roster">
        ${REFERENCE_BOTS.map((bot) => `<div class="bot-chip"><strong>${esc(bot.name)}</strong><span>${esc(bot.blurb)}</span></div>`).join('')}
      </div>
    </section>

    <section class="panel">
      <h2>Duel-log export &amp; import (JSON)</h2>
      <p class="sub">Export the current arena duel (${esc(sampleLog.bots[0].name)} vs ${esc(sampleLog.bots[1].name)},
      seed ${sampleLog.seed}, hash <span class="mono">#${sampleLog.hash}</span>), or import a log file /
      pasted JSON. Imports are validated and the hash is recomputed before the replay opens.</p>
      <div class="controls">
        <button class="btn primary" id="dev-export" type="button">⬇ Export duel log JSON</button>
        <label class="btn" for="dev-import-file">⬆ Import log file…</label>
        <input id="dev-import-file" type="file" accept="application/json,.json" hidden>
      </div>
      <p class="sub" style="margin-top:14px">…or paste a duel log here:</p>
      <textarea class="logbox" id="dev-import-text" placeholder='{"format":"botarena-duel-log/v1","seed":…}'></textarea>
      <div class="controls" style="margin-top:9px">
        <button class="btn cyan" id="dev-import-paste" type="button">Import pasted JSON → replay</button>
        <button class="btn" id="dev-copy" type="button">Copy current log JSON</button>
      </div>
      ${developer.notice ? `<div class="notice ${developer.noticeOk ? 'ok' : 'err'}">${esc(developer.notice)}</div>` : ''}

      <h3 style="margin-top:20px">Tune your own bot (no code)</h3>
      <p class="sub">A parameterised strategy, added to the arena roster. Still deterministic,
      still bound by the same bid-validity rules.</p>
      <div class="field"><label for="custom-name">Bot name</label>
        <input id="custom-name" type="text" value="My Bot" maxlength="24"></div>
      <div class="slider-row"><label>Margin share of headroom <output id="custom-margin-out">45%</output></label>
        <input id="custom-margin" type="range" min="5" max="95" value="45"></div>
      <div class="slider-row"><label>Minimum headroom to bid <output id="custom-headroom-out">3</output></label>
        <input id="custom-headroom" type="range" min="1" max="12" value="3"></div>
      <div class="slider-row"><label>Capacity reserve for late orders <output id="custom-reserve-out">4</output></label>
        <input id="custom-reserve" type="range" min="0" max="16" value="4"></div>
      <button class="btn primary" id="custom-add" type="button">Add bot &amp; open arena</button>
    </section>
  </div>`;

  const openImported = (result) => {
    if (!result.ok) {
      developer.notice = `Import refused: ${result.errors.join('; ')}`;
      developer.noticeOk = false;
      render();
      return;
    }
    state.replay.importedLog = result.log;
    state.replay.cursor = 1;
    state.replay.notice = `Imported duel log verified — seed ${result.log.seed}, hash #${result.log.hash} recomputed and matched.`;
    developer.notice = '';
    state.screen = 'replay';
    render();
  };
  document.querySelector('#dev-export').addEventListener('click', () => downloadDuelLogJson(sampleLog));
  document.querySelector('#dev-import-file').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    if (file) openImported(await importDuelLogFile(file));
  });
  document.querySelector('#dev-import-paste').addEventListener('click', () => {
    openImported(importDuelLogJson(document.querySelector('#dev-import-text').value));
  });
  document.querySelector('#dev-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(exportDuelLogJson(sampleLog));
      developer.notice = 'Current duel log copied as JSON.';
      developer.noticeOk = true;
    } catch {
      developer.notice = 'Clipboard unavailable here — use Export instead.';
      developer.noticeOk = false;
    }
    render();
  });
  const bindSlider = (id, outId, format) => {
    const slider = document.querySelector(id);
    slider.addEventListener('input', () => { document.querySelector(outId).textContent = format(slider.value); });
  };
  bindSlider('#custom-margin', '#custom-margin-out', (v) => `${v}%`);
  bindSlider('#custom-headroom', '#custom-headroom-out', (v) => v);
  bindSlider('#custom-reserve', '#custom-reserve-out', (v) => v);
  document.querySelector('#custom-add').addEventListener('click', () => {
    const bot = makeCustomBot({
      name: document.querySelector('#custom-name').value,
      marginShare: Number(document.querySelector('#custom-margin').value) / 100,
      minHeadroom: Number(document.querySelector('#custom-headroom').value),
      capacityReserve: Number(document.querySelector('#custom-reserve').value),
    });
    const existing = customBots.findIndex((entry) => entry.id === bot.id);
    if (existing >= 0) customBots[existing] = bot; else customBots.push(bot);
    state.arena.aId = bot.id;
    state.arena.cursor = 0;
    state.screen = 'arena';
    render();
  });
}

// ------------------------------------------------------------------ shell
const RENDERERS = {
  arena: renderArenaLiveDuel,
  replay: renderReplayFromSeed,
  league: renderLeaderboardRoundRobin,
  compare: renderVersionComparison,
  developer: renderDeveloperPage,
};

function render() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.screen === state.screen);
  });
  RENDERERS[state.screen]();
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    stopArenaPlayback();
    state.screen = tab.dataset.screen;
    render();
  });
});

render();
