// Voice assignment (T298; FR-106; contracts/language-bundle.md "tts.json"). Each spoken text item
// (a learning-item form or a sentence) is given one of the language's voice characters, so there is
// still exactly one clip per item. The choice is rendezvous hashing: the voice whose key scores
// highest in SHA-256(item ID, key). It is deterministic, balanced, independent of the voices' order,
// and stable: adding a voice moves only the items it wins, and removing one moves only its items.
// An item whose clip already records a voice key that is still listed keeps it.
import { createHash } from 'node:crypto';
import { ttsVoicesOf, type TtsConfig, type TtsVoice } from '@soro/content-schema';

const score = (itemId: string, key: string) =>
  createHash('sha256').update(`${itemId}\u0000${key}`, 'utf8').digest().readBigUInt64BE(0);

/** The voice for `itemId`: `keep` when it is a listed key, else the highest-scoring voice. Null
 * when the language has no provider. */
export function assignVoice(tts: TtsConfig, itemId: string, keep?: string): TtsVoice | null {
  const voices = ttsVoicesOf(tts);
  if (!voices.length) return null;
  const kept = keep === undefined ? undefined : voices.find((v) => v.key === keep);
  if (kept) return kept;
  let best = voices[0]!;
  let bestScore = score(itemId, best.key);
  for (const v of voices.slice(1)) {
    const s = score(itemId, v.key);
    if (s > bestScore || (s === bestScore && v.key < best.key)) {
      best = v;
      bestScore = s;
    }
  }
  return best;
}
