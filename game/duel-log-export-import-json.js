// Duel-log export and import as JSON.
//
// A duel log (format "botarena-duel-log/v1", produced by
// runSealedBidDuel in duel-engine-sealed-bid-rules.js) is self-contained:
// seed, both bots, the 30 orders, every bid of both playings, totals and
// a short hash. Exporting downloads it as a .json file; importing reads
// one back, validates its shape, recomputes the hash, and hands it to
// the replay screen — so a loss can be shared and stepped through
// move by move on another machine, offline.

import { canonicalJson, hashDuelLog, ORDERS_PER_DUEL } from './duel-engine-sealed-bid-rules.js';

export const DUEL_LOG_FORMAT = 'botarena-duel-log/v1';

// Serialise a duel log for export: stable key order, readable indent.
export function exportDuelLogJson(log) {
  return `${JSON.stringify(JSON.parse(canonicalJson(log)), null, 2)}\n`;
}

// A suggested file name for an exported log, e.g.
// botarena-seed-20261227-taktik-vs-sprint-a1b2c3d4e5f6.json
export function duelLogFileName(log) {
  const [a, b] = log.bots;
  return `botarena-seed-${log.seed}-${a.id}-vs-${b.id}-${log.hash}.json`;
}

// Download the log as a JSON file (browser only; no network involved).
export function downloadDuelLogJson(log) {
  const blob = new Blob([exportDuelLogJson(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = duelLogFileName(log);
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// Validate an imported value as a duel log. Returns { ok, log, errors }.
// The hash is recomputed: a log whose hash does not match its contents
// is reported, never silently trusted.
export function validateDuelLog(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, log: null, errors: ['not a JSON object'] };
  }
  if (value.format !== DUEL_LOG_FORMAT) errors.push(`format must be "${DUEL_LOG_FORMAT}"`);
  if (!Number.isInteger(value.seed)) errors.push('seed must be a whole number');
  if (!Array.isArray(value.bots) || value.bots.length !== 2
    || value.bots.some((bot) => !bot || typeof bot.id !== 'string' || typeof bot.name !== 'string')) {
    errors.push('bots must list two bots with id and name');
  }
  if (!Array.isArray(value.orders) || value.orders.length !== ORDERS_PER_DUEL) {
    errors.push(`orders must list exactly ${ORDERS_PER_DUEL} orders`);
  }
  if (!Array.isArray(value.playings) || value.playings.length !== 2
    || value.playings.some((p) => !p || !Array.isArray(p.rows) || p.rows.length !== ORDERS_PER_DUEL)) {
    errors.push(`playings must hold two playings of ${ORDERS_PER_DUEL} rows each`);
  }
  if (!value.totals || typeof value.totals !== 'object') errors.push('totals are missing');
  if (errors.length > 0) return { ok: false, log: null, errors };

  const recomputed = hashDuelLog(value);
  if (value.hash !== recomputed) {
    errors.push(`hash mismatch: file says ${value.hash}, contents hash to ${recomputed}`);
    return { ok: false, log: null, errors };
  }
  return { ok: true, log: value, errors: [] };
}

// Parse imported JSON text (from a file or a paste) into a duel log.
export function importDuelLogJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, log: null, errors: [`not valid JSON: ${err.message}`] };
  }
  return validateDuelLog(parsed);
}

// Read an imported log file chosen by the developer. Resolves to the
// same { ok, log, errors } shape as importDuelLogJson.
export function importDuelLogFile(file) {
  return file.text().then((text) => importDuelLogJson(text));
}
