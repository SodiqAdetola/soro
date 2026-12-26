// T300 follow-up (TDD; the maintainer, 2026-12-26): flag a clip much longer than its text should
// take, the sign that the model said something it was not asked to (in T301, style text sent inline
// was read aloud). The limit is 2 s plus 0.2 s a letter of what was spoken. Checked against the
// 72 recorded T301 clip lengths: every clean clip passes, every clip with spoken style is flagged.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkClipLength, maxClipSeconds } from '../src/lib/clip-length.ts';

const RATE = 24000;
const wavOfSeconds = (sec: number) => {
  const n = Math.round(sec * RATE);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + n * 2, 4);
  h.write('WAVEfmt ', 8, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(n * 2, 40);
  return new Uint8Array(Buffer.concat([h, Buffer.alloc(n * 2)]));
};

describe('clip length check', () => {
  it('allows 2 s plus 0.2 s a letter (marks, spaces and punctuation are not letters)', () => {
    expect(maxClipSeconds('ọkọ̀')).toBeCloseTo(2.6, 9);
    expect(maxClipSeconds('Ọ̀rọ̀ náà ni… ọkọ̀.')).toBeCloseTo(4.2, 9);
  });

  it('passes a clip within the limit, and flags one beyond it', () => {
    expect(checkClipLength(wavOfSeconds(2.5), 'ọkọ̀')).toEqual({
      ok: true,
      seconds: 2.5,
      maxSeconds: 2.6,
    });
    expect(checkClipLength(wavOfSeconds(9), 'ọkọ̀')).toEqual({
      ok: false,
      reason: 'CLIP_TOO_LONG',
      seconds: 9,
      maxSeconds: 2.6,
    });
  });

  it('separates the T301 clips: every clean clip passes, every spoken style is flagged', () => {
    const f = JSON.parse(
      readFileSync(
        path.join(import.meta.dirname, 'fixtures/clip-length/t301-lengths.json'),
        'utf8',
      ),
    ) as { clips: { spoken: string; seconds: number; styleSpoken: boolean }[] };
    expect(f.clips).toHaveLength(72);
    for (const c of f.clips) {
      expect(c.seconds > maxClipSeconds(c.spoken)).toBe(c.styleSpoken);
    }
  });
});
