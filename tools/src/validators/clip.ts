// The checks of a clip's file (added 2026-12-29). `media` (integrity): the file is there and is
// the one its record describes. `audio-length` and `audio-level` (quality): it can be the words
// it should say, and it can be heard. They read the sound alone and know no language; whether the
// words and tones are right is a listener's question (specs/002-review-console/research.md D19).
import { createHash } from 'node:crypto';
import type { ContentItem } from '@soro/content-schema';
import { readPcm16Mono } from '../lib/carrier-trim.ts';
import { checkClipLength } from '../lib/clip-length.ts';
import { result } from './core.ts';
import type { CheckDetail, CheckResult } from './interface.ts';

/** Under this a clip cannot hold a word. */
export const MIN_CLIP_SECONDS = 0.15;
/** A loudest sample under this (of 1) is close to silence. */
export const MIN_PEAK = 0.05;
/** More than this share of samples at full scale is audible distortion. */
export const MAX_CLIPPED = 0.001;

/** `file` is undefined when there is none at the record's path. */
export function mediaCheck(
  item: Pick<ContentItem, 'mediaPath' | 'sha256' | 'bytes'>,
  file: Uint8Array | undefined,
): CheckResult {
  const wrong: CheckDetail[] = [];
  if (!file) wrong.push({ message: `MEDIA_NOT_FOUND: ${item.mediaPath ?? 'no path'}` });
  else {
    if (item.bytes !== undefined && file.length !== item.bytes) {
      wrong.push({
        message: 'MEDIA_SIZE_MISMATCH',
        expected: String(item.bytes),
        actual: String(file.length),
      });
    }
    const sha256 = createHash('sha256').update(file).digest('hex');
    if (item.sha256 !== undefined && sha256 !== item.sha256) {
      wrong.push({ message: 'MEDIA_HASH_MISMATCH', expected: item.sha256, actual: sha256 });
    }
  }
  return result('media', wrong.length ? 'fail' : 'pass', wrong);
}

/** The quality checks of a WAV clip; none for a format they cannot read. */
export function clipChecks(file: Uint8Array, spoken: string): CheckResult[] {
  const pcm = readPcm16Mono(file);
  if (!pcm) return [];
  const length = checkClipLength(file, spoken);
  const tooShort = length.seconds < MIN_CLIP_SECONDS;
  let peak = 0;
  let full = 0;
  for (const s of pcm.samples) {
    const a = Math.abs(s);
    if (a > peak) peak = a;
    if (a >= 32767) full++;
  }
  const level: CheckDetail[] = [];
  if (peak / 32768 < MIN_PEAK) level.push({ message: 'CLIP_TOO_QUIET' });
  if (full / Math.max(1, pcm.samples.length) > MAX_CLIPPED)
    level.push({ message: 'CLIP_DISTORTED' });
  return [
    tooShort || !length.ok
      ? result('audio-length', 'fail', [
          {
            message: tooShort ? 'CLIP_TOO_SHORT' : 'CLIP_TOO_LONG',
            expected: tooShort ? `${MIN_CLIP_SECONDS} s` : `${length.maxSeconds} s`,
            actual: `${length.seconds} s`,
          },
        ])
      : result('audio-length', 'pass'),
    result('audio-level', level.length ? 'fail' : 'pass', level),
  ];
}
