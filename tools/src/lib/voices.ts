// Voice assignment (T298; FR-106; contracts/language-bundle.md "tts.json"). Each spoken text item
// (a learning-item form or a sentence) is given one of the language's voice characters, so there is
// still exactly one clip per item. The choice is rendezvous hashing: the voice whose key scores
// highest in SHA-256(item ID, key). It is deterministic, balanced, independent of the voices' order,
// and stable: adding a voice moves only the items it wins, and removing one moves only its items.
// An item whose clip already records a voice key that is still listed keeps it.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  TTS_NO_PROVIDER,
  ttsVoicesOf,
  wholeWord,
  type ProperName,
  type TtsConfig,
  type TtsVoice,
} from '@soro/content-schema';
import { bundleDir, PART_FILES } from './bundle.ts';

/** Whether a language has a voice, so audio steps, from the voices its tts.json lists. Only a
 * missing tts.json, provider "none" or an empty list means no voice. It reads nothing but that
 * list: a mistake anywhere in the language's files is reported by the step that needs them, and
 * must not look like a language that has no voice (2026-12-28). */
export function languageHasVoices(contentRoot: string, languageCode: string): boolean {
  const file = path.join(bundleDir(contentRoot, languageCode), PART_FILES.tts);
  if (!existsSync(file)) return false;
  let tts: { provider?: unknown; voices?: unknown } | null;
  try {
    tts = JSON.parse(readFileSync(file, 'utf8')) as typeof tts;
  } catch {
    return true;
  }
  if (tts?.provider === TTS_NO_PROVIDER) return false;
  return !(Array.isArray(tts?.voices) && tts.voices.length === 0);
}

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

/** The voice of the character a sentence has introducing themselves (added 2026-12-27): when the
 * text contains one of tts.json's `selfIntroductions` lines with a character's name (in either
 * form) in its `{name}` slot, that character's voice, instead of the usual assignment. Else null. */
export function selfIntroducedVoice(
  tts: TtsConfig,
  text: string,
  names: readonly ProperName[],
): TtsVoice | null {
  if (tts.provider === TTS_NO_PROVIDER) return null;
  const lines = (tts as { selfIntroductions?: string[] }).selfIntroductions ?? [];
  const voices = ttsVoicesOf(tts);
  const said = text.normalize('NFC');
  for (const n of names) {
    const voice = n.voiceKey === undefined ? undefined : voices.find((v) => v.key === n.voiceKey);
    if (!voice) continue;
    for (const line of lines) {
      for (const form of [n.display, n.spoken]) {
        if (wholeWord(line.replace('{name}', form)).test(said)) return voice;
      }
    }
  }
  return null;
}
