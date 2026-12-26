// The BotArena bot interface, and the built-in reference bots.
//
// A bot is a plain JavaScript object with a `bid` function:
//
//   const myBot = {
//     id: 'my-bot',            // unique, lowercase, no spaces
//     name: 'My Bot',          // shown in the arena
//     blurb: 'What it does.',  // one line, shown on the developer page
//     bid(visibleState) {      // called once per order, per playing
//       return visibleState.cost + 2;   // an integer bid…
//       // …or return null to pass.
//     },
//   };
//
// `visibleState` is everything the rules let a bot see, and nothing else:
//   seed, playing (1|2), seat (1|2), orderNumber (1–30),
//   ordersRemaining, orderSize (1–5), priceCeiling (8–28),
//   unitCost (3), cost (3 × orderSize), capacityLeft (starts at 24),
//   scoreSoFar (this bot's points in this playing).
//
// A bid is valid only if it is a whole number above `cost`, not above
// `priceCeiling`, and `capacityLeft >= orderSize`. The lowest valid bid
// wins; Seat 1 wins ties. Bots must be deterministic: derive any
// pseudo-randomness from the seed and the visible state (as Zufall-fix
// does), never from Math.random() or the clock, or replays will diverge.

import { seededRandomFromSeed } from './duel-engine-sealed-bid-rules.js';

// Wrap a bid function into a bot, with the interface's safety rails: a
// non-integer or out-of-range return becomes a pass at the engine's
// validity check, but a bot that throws should not kill the duel.
export function defineBot({ id, name, blurb, bid }) {
  return {
    id,
    name,
    blurb,
    bid(visibleState) {
      try {
        const value = bid(visibleState);
        return value === undefined ? null : value;
      } catch {
        return null;
      }
    },
  };
}

// Helper for strategy authors: the profitable bid window for this order,
// or null when no valid bid exists (ceiling at or below cost, or the
// order does not fit the remaining capacity).
export function profitableBidWindow(visibleState) {
  const { cost, priceCeiling, orderSize, capacityLeft } = visibleState;
  if (capacityLeft < orderSize) return null;
  if (priceCeiling <= cost) return null;
  return { lowest: cost + 1, highest: priceCeiling, headroom: priceCeiling - cost };
}

function clampBid(state, wanted) {
  const window = profitableBidWindow(state);
  if (!window) return null;
  return Math.max(window.lowest, Math.min(window.highest, Math.round(wanted)));
}

// Sprint — bids cost+1 to win volume. Earns 1 point an order but takes
// almost everything it can carry; capacity is its real budget.
export const sprintBot = defineBot({
  id: 'sprint',
  name: 'Sprint',
  blurb: 'Bids cost+1 to win volume; capacity, not margin, is its budget.',
  bid(state) {
    return clampBid(state, state.cost + 1);
  },
});

// Marge — bids for margin: asks most of the headroom and accepts losing
// orders to cheaper rivals. Skips thin orders entirely.
export const margeBot = defineBot({
  id: 'marge',
  name: 'Marge',
  blurb: 'Bids for margin near the ceiling; skips orders with thin headroom.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window || window.headroom < 4) return null;
    return clampBid(state, state.cost + Math.ceil(window.headroom * 0.8));
  },
});

// Taktik — adapts to remaining capacity and orders left: generous early
// while capacity is plentiful, sharper as capacity runs scarce, and it
// stops chasing small orders when it is saving room for big ones.
export const taktikBot = defineBot({
  id: 'taktik',
  name: 'Taktik',
  blurb: 'Adapts its margin to capacity left versus orders remaining.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window) return null;
    const capacityPerOrder = state.capacityLeft / state.ordersRemaining;
    // Plenty of capacity per remaining order → bid low and take volume.
    // Scarce capacity → only spend it where the margin pays.
    const share = capacityPerOrder >= 1.2 ? 0.25 : capacityPerOrder >= 0.7 ? 0.45 : 0.7;
    if (capacityPerOrder < 0.6 && window.headroom < 6) return null;
    return clampBid(state, state.cost + Math.max(1, Math.ceil(window.headroom * share)));
  },
});

// Zufall-fix — seeded pseudo-random: the same seed always replays the
// same bids. Its stream is derived from (seed, playing, order, seat), so
// it needs no memory between calls and replays cannot drift.
export const zufallFixBot = defineBot({
  id: 'zufall-fix',
  name: 'Zufall-fix',
  blurb: 'Seeded pseudo-random bids; identical on every replay of a seed.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window) return null;
    const streamSeed = (state.seed * 2654435761
      ^ state.playing * 40503
      ^ state.orderNumber * 65599
      ^ state.seat * 12289) >>> 0;
    const roll = seededRandomFromSeed(streamSeed)();
    if (roll < 0.12) return null; // sometimes sits an order out
    return clampBid(state, window.lowest + Math.floor(roll * window.headroom));
  },
});

// Kapitän — capacity accountant: prices each unit of capacity by how
// much of the duel is left, and refuses to spend scarce units cheaply.
export const kapitaenBot = defineBot({
  id: 'kapitaen',
  name: 'Kapitän',
  blurb: 'Prices capacity by scarcity; hoards units for high-ceiling orders.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window) return null;
    const scarcity = 1 - state.capacityLeft / 24;
    const perUnit = 1 + Math.round(scarcity * 3) + (state.ordersRemaining <= 6 ? -1 : 0);
    const wanted = state.cost + Math.max(1, perUnit * state.orderSize);
    if (wanted > state.priceCeiling && state.ordersRemaining > 8) return null;
    return clampBid(state, wanted);
  },
});

// Duellist — reads the ceiling as a signal: on rich orders it undercuts
// hard to be sure of winning, on poor orders it barely bothers.
export const duellistBot = defineBot({
  id: 'duellist',
  name: 'Duellist',
  blurb: 'Undercuts hard on rich orders, barely bids on poor ones.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window) return null;
    if (window.headroom >= 10) return clampBid(state, state.cost + 2);
    if (window.headroom >= 5) return clampBid(state, state.cost + Math.ceil(window.headroom * 0.5));
    return clampBid(state, state.priceCeiling);
  },
});

export const REFERENCE_BOTS = [sprintBot, margeBot, taktikBot, zufallFixBot, kapitaenBot, duellistBot];

export function referenceBotById(id) {
  return REFERENCE_BOTS.find((bot) => bot.id === id) ?? null;
}

// --- Bot versions, for the version-comparison screen ---------------------
// Two shipped lineages, each in an older and a newer tuning, so a
// developer can see exactly what a tuning change bought on identical
// opponents and seeds. A version is just a bot with its own id.

export const taktikV1Bot = defineBot({
  id: 'taktik-v1',
  name: 'Taktik v1',
  blurb: 'First tuning: flat 50% of headroom, whatever the capacity.',
  bid(state) {
    const window = profitableBidWindow(state);
    if (!window) return null;
    return clampBid(state, state.cost + Math.max(1, Math.ceil(window.headroom * 0.5)));
  },
});

export const taktikV2Bot = defineBot({
  id: 'taktik-v2',
  name: 'Taktik v2',
  blurb: 'Capacity-aware margin, skips thin orders when capacity is scarce.',
  bid: taktikBot.bid,
});

export const margeV1Bot = defineBot({
  id: 'marge-v1',
  name: 'Marge v1',
  blurb: 'First tuning: always bids the ceiling, takes every thin order.',
  bid(state) {
    return clampBid(state, state.priceCeiling);
  },
});

export const margeV2Bot = defineBot({
  id: 'marge-v2',
  name: 'Marge v2',
  blurb: 'Asks 80% of headroom and skips headroom under 4.',
  bid: margeBot.bid,
});

export const sprintV1Bot = defineBot({
  id: 'sprint-v1',
  name: 'Sprint v1',
  blurb: 'First tuning: cost+3 on everything it can carry.',
  bid(state) {
    return clampBid(state, state.cost + 3);
  },
});

export const sprintV2Bot = defineBot({
  id: 'sprint-v2',
  name: 'Sprint v2',
  blurb: 'Cost+1 volume bidding, the current Sprint.',
  bid: sprintBot.bid,
});

export const BOT_VERSIONS = [taktikV1Bot, taktikV2Bot, margeV1Bot, margeV2Bot, sprintV1Bot, sprintV2Bot];

export function botVersionById(id) {
  return BOT_VERSIONS.find((bot) => bot.id === id) ?? referenceBotById(id);
}

// A parameterised bot a developer can tune on the developer page without
// writing code: margin share of headroom, minimum headroom to bother,
// and a capacity reserve kept for the last orders. Still deterministic.
export function makeCustomBot({ name, marginShare, minHeadroom, capacityReserve }) {
  const safeName = String(name || 'Custom').slice(0, 24);
  return defineBot({
    id: `custom-${safeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name: safeName,
    blurb: `Custom tuning: ${Math.round(marginShare * 100)}% of headroom, min headroom ${minHeadroom}, reserve ${capacityReserve}.`,
    bid(state) {
      const window = profitableBidWindow(state);
      if (!window || window.headroom < minHeadroom) return null;
      if (state.ordersRemaining > 5 && state.capacityLeft - state.orderSize < capacityReserve) return null;
      return clampBid(state, state.cost + Math.max(1, Math.ceil(window.headroom * marginShare)));
    },
  });
}

// The interface example shown verbatim on the developer page.
export const BOT_INTERFACE_EXAMPLE = `// A BotArena bot is one bid function.
// It sees only: order size, price ceiling, own capacity left
// (plus order number, orders remaining, seat, own score).
// Return a whole-number bid, or null to pass.

export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  bid({ orderSize, priceCeiling, cost, capacityLeft, ordersRemaining }) {
    if (capacityLeft < orderSize) return null;   // cannot carry it
    if (priceCeiling <= cost) return null;       // no valid bid exists
    const headroom = priceCeiling - cost;
    // Bid halfway into the headroom; sharper late in the duel.
    const share = ordersRemaining <= 8 ? 0.3 : 0.5;
    return cost + Math.max(1, Math.ceil(headroom * share));
  },
};
// Valid only if: cost < bid <= priceCeiling.
// Lowest valid bid wins; Seat 1 wins ties.
// Winner earns bid - cost and spends orderSize capacity.`;
