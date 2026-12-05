// UUIDv7 (RFC 9562): a 48-bit Unix-millisecond timestamp, then random bits. Used for attempt,
// outcome and sync op IDs (data-model.md `sync_outbox.op_id`, `item_outcomes.outcome_id`), so
// IDs sort by creation time. Randomness comes from the platform's secure generator: Web Crypto
// where the runtime has it (Node, Jest), otherwise expo-crypto (Hermes has no `crypto`).
type RandomFill = (bytes: Uint8Array) => Uint8Array;

function defaultRandom(): RandomFill {
  const c = (globalThis as { crypto?: { getRandomValues?: RandomFill } }).crypto;
  if (c?.getRandomValues) return (b) => c.getRandomValues!(b);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getRandomValues } = require('expo-crypto') as { getRandomValues: RandomFill };
  return getRandomValues;
}

let random: RandomFill | undefined;

export function uuidv7(now: number = Date.now(), fill: RandomFill = (random ??= defaultRandom())) {
  const b = fill(new Uint8Array(16));
  let ms = Math.max(0, Math.floor(now));
  for (let i = 5; i >= 0; i--) {
    b[i] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  b[6] = (b[6]! & 0x0f) | 0x70; // version 7
  b[8] = (b[8]! & 0x3f) | 0x80; // variant 10
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const UUIDV7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
