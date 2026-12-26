# botarena-duel

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/anemomonimo12-sys/botarena-duel/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/anemomonimo12-sys/botarena-duel/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable sealed-bid duel arena for autonomous bots: watch live duels order by order, replay any loss from its seed with a verifiable log hash, run a round-robin league, and compare bot versions on identical fixtures. Fully offline, no build step.

## Run it

```sh
node serve.ts  # then open the printed local URL
# or serve game/ with any static HTTP server
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=pqs0bqkp&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>

# BotArena — a replayable duel arena for autonomous bots

Two bot strategies bid in secret on 30 delivery orders. Watch the duel
order by order, replay a loss from its seed, run a round-robin league of
the built-in bots, and compare two versions of your own bot on identical
opponents and seeds. Everything is deterministic: the same seed and the
same two bots always produce exactly the same duel log, with the same
short hash shown on the arena and replay screens.

## The duel

- A duel has exactly **30 delivery orders**. Each needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**.
- Each bot starts each playing with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and
  their own remaining capacity. Each submits one hidden whole-number
  bid, or passes.
- A bid is valid only if it is **above the bot's cost (3 points per
  unit)**, **not above the ceiling**, and the bot has enough capacity
  left. An order with no valid bid goes to nobody.
- The **lowest valid bid wins**; on equal bids the fixed seat priority
  decides — **Seat 1 wins ties** (shown in the app).
- The winner spends the capacity and earns **its bid minus its cost**.
- The same 30 orders are played **twice with the seats swapped**, each
  bot starting again with 24 units, so each bot holds Seat 1 priority
  once. The higher total wins; equal totals are a draw.

## How to open the app

No build step, no network requests, no external fonts or scripts.

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Then open the printed URL in a desktop browser. Any static HTTP server
pointed at `game/` works just as well (Chrome does not load ES modules
from a file opened by double-click, so serve the folder).

Screens: **Arena** (choose bot A, bot B and a seed; play, pause, step
forward and back), **Replay** (open any finished duel from its seed and
step through every order, with why it was won or lost), **Leaderboard**
(round-robin of all built-in bots, both seat orders, 3 points per win
and 1 per draw), **Version compare** (version X vs Y against the same
three opponents on the same seeds, with the orders where results
changed), and **Developer** (the bot interface, JSON export/import of a
full duel log, and a no-code bot tuner).

## The bot interface

A bot is a JavaScript object with one `bid` function. It receives only
what the rules let it see and returns a whole-number bid, or `null` to
pass:

```js
export const myBot = {
  id: 'my-bot',
  name: 'My Bot',
  blurb: 'What it does, in one line.',
  bid({ orderSize, priceCeiling, cost, capacityLeft, ordersRemaining }) {
    if (capacityLeft < orderSize) return null;   // cannot carry it
    if (priceCeiling <= cost) return null;       // no valid bid exists
    const headroom = priceCeiling - cost;
    const share = ordersRemaining <= 8 ? 0.3 : 0.5;
    return cost + Math.max(1, Math.ceil(headroom * share));
  },
};
```

`visibleState` fields: `seed`, `playing` (1|2), `seat` (1|2),
`orderNumber` (1–30), `ordersRemaining`, `orderSize` (1–5),
`priceCeiling` (8–28), `unitCost` (3), `cost` (3 × orderSize),
`capacityLeft` (starts at 24), `scoreSoFar`.

## How to add a bot

1. Add your bot to `game/reference-bots-bot-interface.js` with
   `defineBot({ id, name, blurb, bid })` and include it in
   `REFERENCE_BOTS` (or `BOT_VERSIONS` for a version-comparison entry).
2. Keep it **deterministic**: derive any pseudo-randomness from the
   seed and the visible state (see `Zufall-fix`), never from
   `Math.random()` or the clock, or replays will diverge.
3. Reload — the bot appears in the arena, replay, leaderboard and
   version-comparison pickers.

Built-in reference bots: **Sprint** (bids low to win volume), **Marge**
(bids for margin), **Taktik** (adapts to remaining capacity and orders
left), **Zufall-fix** (seeded pseudo-random), **Kapitän** (prices
capacity by scarcity) and **Duellist** (undercuts hard on rich orders).

## Duel logs

Export downloads the full duel log as JSON (`botarena-duel-log/v1`:
seed, bots, orders, every bid of both playings, totals, hash). Import
validates the shape, recomputes the hash, and opens the log in the
replay — so a loss can be shared and stepped through move by move,
offline.

## Layout

- `game/index.html` — the app shell
- `game/duel-engine-sealed-bid-rules.js` — orders, bid validity, the
  two-playing duel, log hashing, league and version comparison
- `game/reference-bots-bot-interface.js` — the bot interface and bots
- `game/duel-log-export-import-json.js` — log export/import/validation
- `game/botarena-app-screens.js` — the five screens
- `game/botarena-styles.css` — styles (system fonts only)
- `main.ts` — hands `game/`, `screenshots/` and `dossier.json` to
  `/output` for the make.fun gate
- `serve.ts` — tiny local static server for `game/`

## License

MIT — see `LICENSE`. No third-party libraries are used.
