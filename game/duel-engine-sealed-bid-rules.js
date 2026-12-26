// BotArena duel engine — the sealed-bid delivery-order rules, exactly as briefed.
//
//   * A duel is exactly 30 delivery orders. Each order needs 1–5 capacity
//     units and has a price ceiling of 8–28 points.
//   * Each bot starts each playing with 24 capacity units.
//   * On every order both bots see the order size, the price ceiling and
//     their own remaining capacity, and each submits one hidden integer
//     bid, or passes (null).
//   * A bid is valid only if it is above the bot's cost (3 points per
//     capacity unit), not above the price ceiling, and the bot has enough
//     capacity left. An order with no valid bid goes to nobody.
//   * The lowest valid bid wins. On equal bids the fixed seat priority
//     decides: Seat 1 (the left seat) wins ties. This is shown in the app.
//   * The winner spends the capacity and earns its own bid minus its cost.
//   * The same 30 orders are played twice with the seats swapped, each bot
//     starting again with 24 units, so each bot holds Seat 1 priority once.
//   * The higher total score over both playings wins; equal totals draw.
//
// Everything here is pure and deterministic: the same seed and the same two
// bots always produce exactly the same duel log, byte for byte.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const UNIT_COST = 3;
export const MIN_ORDER_SIZE = 1;
export const MAX_ORDER_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
export const TIE_PRIORITY_SEAT = 1; // Seat 1 wins equal bids, in both playings.

// mulberry32: a small seeded PRNG. Integer arithmetic only, so the stream
// is identical in every JavaScript engine.
export function seededRandomFromSeed(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel, derived from the seed alone.
export function generateOrdersFromSeed(seed) {
  const random = seededRandomFromSeed(seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    const size = MIN_ORDER_SIZE + Math.floor(random() * (MAX_ORDER_SIZE - MIN_ORDER_SIZE + 1));
    const ceiling = MIN_CEILING + Math.floor(random() * (MAX_CEILING - MIN_CEILING + 1));
    orders.push({ number: i + 1, size, ceiling, cost: size * UNIT_COST });
  }
  return orders;
}

// Why a bid counts or does not. `bid` is an integer or null (pass).
export function judgeBidValidity(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'passed' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not a whole number' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity left' };
  if (bid <= order.cost) return { valid: false, reason: `not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, reason: `above ceiling ${order.ceiling}` };
  return { valid: true, reason: 'valid' };
}

// One playing of the 30 orders. `seatBots` is [seat1Bot, seat2Bot]; a bot is
// { id, name, bid(visibleState) } — see reference-bots-bot-interface.js.
// The visible state is only what the rules allow a bot to see: the order
// size, the price ceiling, its own remaining capacity (plus the order
// number, orders remaining, its seat and its own score so far).
export function playOrderSequenceOnce(orders, seatBots, seed, playing) {
  const capacity = [START_CAPACITY, START_CAPACITY];
  const score = [0, 0];
  const won = [0, 0];
  const rows = [];
  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const bids = seatBots.map((bot, seat) => {
      const visibleState = {
        seed,
        playing,
        seat: seat + 1,
        orderNumber: order.number,
        ordersRemaining: orders.length - i,
        orderSize: order.size,
        priceCeiling: order.ceiling,
        unitCost: UNIT_COST,
        cost: order.cost,
        capacityLeft: capacity[seat],
        scoreSoFar: score[seat],
      };
      const bid = bot.bid(visibleState);
      return bid === undefined ? null : bid;
    });
    const judged = bids.map((bid, seat) => judgeBidValidity(bid, order, capacity[seat]));
    let winnerSeat = null;
    if (judged[0].valid && judged[1].valid) {
      if (bids[0] < bids[1]) winnerSeat = 0;
      else if (bids[1] < bids[0]) winnerSeat = 1;
      else winnerSeat = TIE_PRIORITY_SEAT - 1; // equal bids: Seat 1 priority
    } else if (judged[0].valid) winnerSeat = 0;
    else if (judged[1].valid) winnerSeat = 1;

    const earned = [0, 0];
    if (winnerSeat !== null) {
      capacity[winnerSeat] -= order.size;
      earned[winnerSeat] = bids[winnerSeat] - order.cost;
      score[winnerSeat] += earned[winnerSeat];
      won[winnerSeat] += 1;
    }
    rows.push({
      playing,
      order: order.number,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      bids,
      bidNotes: judged.map((j) => j.reason),
      winnerSeat: winnerSeat === null ? null : winnerSeat + 1,
      earned,
      capacityAfter: [...capacity],
      scoreAfter: [...score],
    });
  }
  return { rows, score, capacityLeft: capacity, ordersWon: won };
}

// A full duel: the same orders played twice, seats swapped for the second
// playing. `botA` holds Seat 1 in playing 1, `botB` in playing 2.
// Returns the complete duel log — the single source every screen reads.
export function runSealedBidDuel(botA, botB, seed) {
  const orders = generateOrdersFromSeed(seed);
  const first = playOrderSequenceOnce(orders, [botA, botB], seed, 1);
  const second = playOrderSequenceOnce(orders, [botB, botA], seed, 2);
  // Re-express playing 2 in bot order (A, B) so totals line up; the raw
  // seat-order rows stay in the log for the replay's "why" explanations.
  const totals = {
    [botA.id]: first.score[0] + second.score[1],
    [botB.id]: first.score[1] + second.score[0],
  };
  const ordersWon = {
    [botA.id]: first.ordersWon[0] + second.ordersWon[1],
    [botB.id]: first.ordersWon[1] + second.ordersWon[0],
  };
  const winnerId = totals[botA.id] === totals[botB.id]
    ? null
    : totals[botA.id] > totals[botB.id] ? botA.id : botB.id;
  const log = {
    format: 'botarena-duel-log/v1',
    seed,
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    rules: {
      orders: ORDERS_PER_DUEL,
      startCapacity: START_CAPACITY,
      unitCost: UNIT_COST,
      tiePriority: 'Seat 1 wins equal bids',
      playings: 'same 30 orders twice, seats swapped, capacity reset to 24',
    },
    orders,
    playings: [
      { playing: 1, seats: [botA.id, botB.id], rows: first.rows },
      { playing: 2, seats: [botB.id, botA.id], rows: second.rows },
    ],
    totals,
    ordersWon,
    winnerId,
    result: winnerId === null ? 'draw' : `${winnerId} wins`,
  };
  log.hash = hashDuelLog(log);
  return log;
}

// A short, stable hash of the duel log (cyrb53 over its canonical JSON,
// the hash field itself excluded). Same seed + same bots → same hash.
export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const text = canonicalJson(rest);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(16).padStart(14, '0').slice(0, 12);
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

// Plain-language reason an order ended the way it did, for the replay.
// `seatNames` is [seat1Name, seat2Name] for the row's playing.
export function explainOrderOutcome(row, seatNames) {
  const [a, b] = seatNames;
  const bidText = (seat) => (row.bids[seat] === null ? 'passed' : `bid ${row.bids[seat]}`);
  if (row.winnerSeat === null) {
    const why = row.bidNotes
      .map((note, seat) => `${seatNames[seat]} ${bidText(seat)} (${note})`)
      .join('; ');
    return `No valid bid, so the order goes to nobody. ${why}. Cost was ${row.cost} (3 × ${row.size}), ceiling ${row.ceiling}.`;
  }
  const w = row.winnerSeat - 1;
  const l = 1 - w;
  const winner = seatNames[w];
  const loser = seatNames[l];
  let head;
  if (row.bids[l] === null || row.bidNotes[l] !== 'valid') {
    head = `${winner} takes it with the only valid bid (${row.bids[w]}); ${loser} ${bidText(l)} (${row.bidNotes[l]}).`;
  } else if (row.bids[0] === row.bids[1]) {
    head = `Equal bids of ${row.bids[0]} — fixed Seat 1 priority gives the order to ${a}.`;
  } else {
    head = `${winner}'s ${row.bids[w]} is the lowest valid bid, under ${loser}'s ${row.bids[l]}.`;
  }
  return `${head} ${winner} spends ${row.size} capacity and earns ${row.bids[w]} − ${row.cost} cost = +${row.earned[w]} points.`;
}

// Round-robin league: every pair meets in both seat orders (A-vs-B and
// B-vs-A fixtures, each itself two swapped playings), on seeds derived
// from the league seed. League points: 3 per win, 1 per draw.
export function runRoundRobinLeague(bots, leagueSeed) {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, totalScore: 0, ordersWon: 0,
  }]));
  const fixtures = [];
  let fixtureIndex = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = 0; j < bots.length; j++) {
      if (i === j) continue;
      const seed = leagueSeed + fixtureIndex * 7919;
      fixtureIndex += 1;
      const log = runSealedBidDuel(bots[i], bots[j], seed);
      fixtures.push({ seed, a: bots[i].id, b: bots[j].id, totals: log.totals, winnerId: log.winnerId, hash: log.hash });
      for (const bot of [bots[i], bots[j]]) {
        const row = table.get(bot.id);
        row.played += 1;
        row.totalScore += log.totals[bot.id];
        row.ordersWon += log.ordersWon[bot.id];
        if (log.winnerId === null) { row.draws += 1; row.leaguePoints += 1; }
        else if (log.winnerId === bot.id) { row.wins += 1; row.leaguePoints += 3; }
        else row.losses += 1;
      }
    }
  }
  const standings = [...table.values()]
    .map((row) => ({ ...row, averageScore: row.played ? row.totalScore / row.played : 0 }))
    .sort((x, y) => y.leaguePoints - x.leaguePoints || y.averageScore - x.averageScore || x.name.localeCompare(y.name));
  return { leagueSeed, standings, fixtures };
}

// Version comparison: version X and version Y each face the same three
// opponents on the same seeds. Returns both score lines, the difference,
// and every order whose winner or earnings changed between the versions.
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const runs = [];
  const changedOrders = [];
  let xTotal = 0;
  let yTotal = 0;
  let xWins = 0;
  let yWins = 0;
  let draws = 0;
  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runSealedBidDuel(versionX, opponent, seed);
      const logY = runSealedBidDuel(versionY, opponent, seed);
      xTotal += logX.totals[versionX.id];
      yTotal += logY.totals[versionY.id];
      if (logX.winnerId === versionX.id) xWins += 1;
      if (logY.winnerId === versionY.id) yWins += 1;
      if (logX.winnerId === null) draws += 1;
      runs.push({
        opponent: opponent.name, seed,
        xScore: logX.totals[versionX.id], xAgainst: logX.totals[opponent.id], xHash: logX.hash,
        yScore: logY.totals[versionY.id], yAgainst: logY.totals[opponent.id], yHash: logY.hash,
      });
      for (let p = 0; p < 2; p++) {
        for (let r = 0; r < ORDERS_PER_DUEL; r++) {
          const rx = logX.playings[p].rows[r];
          const ry = logY.playings[p].rows[r];
          // Compare from the version's point of view: in playing 1 the
          // version holds Seat 1, in playing 2 Seat 2.
          const seat = p === 0 ? 0 : 1;
          const xWon = rx.winnerSeat === seat + 1;
          const yWon = ry.winnerSeat === seat + 1;
          if (xWon !== yWon || rx.earned[seat] !== ry.earned[seat] || rx.bids[seat] !== ry.bids[seat]) {
            changedOrders.push({
              opponent: opponent.name, seed, playing: p + 1, order: rx.order,
              size: rx.size, ceiling: rx.ceiling,
              xBid: rx.bids[seat], yBid: ry.bids[seat],
              xEarned: rx.earned[seat], yEarned: ry.earned[seat],
              xWon, yWon,
            });
          }
        }
      }
    }
  }
  return {
    versionX: { id: versionX.id, name: versionX.name, total: xTotal, wins: xWins },
    versionY: { id: versionY.id, name: versionY.name, total: yTotal, wins: yWins },
    draws,
    difference: yTotal - xTotal,
    runs,
    changedOrders,
  };
}
