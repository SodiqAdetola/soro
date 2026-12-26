// The clip length check (T300 follow-up; the maintainer, 2026-12-26). A clip much longer than its
// text should take means the model said something it was not asked to: in the T301 experiment,
// style text sent inline in the transcript was read aloud, making 1–2 s clips 9–13 s long. The
// limit is 2 s plus 0.2 s for each letter (Unicode category L) of what was spoken: in T301 the
// longest clean clip was 0.56 of its limit, and the shortest with spoken style 1.98 times it.
// Language-agnostic. A flagged clip is reported for review.
import { readPcm16Mono } from './carrier-trim.ts';

export const maxClipSeconds = (spoken: string): number =>
  2 + 0.2 * [...spoken.normalize('NFC')].filter((ch) => /\p{L}/u.test(ch)).length;

const round = (x: number) => Math.round(x * 1000) / 1000;

export type ClipLengthCheck =
  | { ok: true; seconds: number; maxSeconds: number }
  | { ok: false; reason: 'CLIP_TOO_LONG'; seconds: number; maxSeconds: number };

/** `wav` is the provider's untrimmed clip; `spoken` is exactly what it was asked to say. */
export function checkClipLength(wav: Uint8Array, spoken: string): ClipLengthCheck {
  const pcm = readPcm16Mono(wav);
  const seconds = pcm ? round(pcm.samples.length / pcm.rate) : 0;
  const maxSeconds = round(maxClipSeconds(spoken));
  return seconds > maxSeconds
    ? { ok: false, reason: 'CLIP_TOO_LONG', seconds, maxSeconds }
    : { ok: true, seconds, maxSeconds };
}
