// T300 (TDD): word clips by carrier phrase. A form is spoken inside the language's carrier phrase
// ("Ọ̀rọ̀ náà ni… {word}." for Yoruba), and everything before the word is cut at the pause, with a
// short fade-in. No clear pause means no trimmed clip: it fails safely and goes to review.
// Synthetic audio here, and frame envelopes recorded from real carrier clips (T301) in
// fixtures/carrier-trim/ (energy only: provider audio never goes in this public repository).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameEnvelope, trimCarrier, type CarrierTrim } from '../src/lib/carrier-trim.ts';

const RATE = 24000;

/** Segments of [seconds, amplitude 0..1] as 16-bit mono PCM: a 200 Hz tone, or silence at 0. */
function pcm(segments: [number, number][], rate = RATE): Int16Array {
  const out: number[] = [];
  for (const [sec, amp] of segments) {
    const n = Math.round(sec * rate);
    for (let i = 0; i < n; i++)
      out.push(Math.round(amp * 20000 * Math.sin((2 * Math.PI * 200 * i) / rate)));
  }
  return Int16Array.from(out);
}

function wav(samples: Int16Array, rate = RATE, channels = 1, bits = 16): Uint8Array {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE((rate * channels * bits) / 8, 28);
  h.writeUInt16LE((channels * bits) / 8, 32);
  h.writeUInt16LE(bits, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(data.length, 40);
  return new Uint8Array(Buffer.concat([h, data]));
}

const samplesOf = (w: Uint8Array) =>
  new Int16Array(w.buffer.slice(w.byteOffset + 44, w.byteOffset + w.byteLength));

const trimmed = (r: ReturnType<typeof trimCarrier>) => {
  if (!r.ok) throw new Error(r.reason);
  return r;
};

describe('trimCarrier (T300)', () => {
  it('cuts at the pause before the word, keeping 40 ms of it, and records where', () => {
    // carrier 0.6 s, pause 0.35 s, word 0.4 s, tail 0.1 s
    const src = wav(
      pcm([
        [0.6, 0.5],
        [0.35, 0],
        [0.4, 0.5],
        [0.1, 0],
      ]),
    );
    const r = trimmed(trimCarrier(src));
    expect(r.trim).toEqual<CarrierTrim>({
      method: 'carrierPause',
      sourceSeconds: 1.45,
      pauseStartSec: 0.6,
      pauseEndSec: 0.95,
      cutSec: 0.91,
      fadeMs: 10,
    });
    expect(samplesOf(r.audio).length).toBe(Math.round((1.45 - 0.91) * RATE));
    // The header is a 16-bit mono WAV at the source rate.
    expect(Buffer.from(r.audio.subarray(0, 4)).toString()).toBe('RIFF');
    expect(Buffer.from(r.audio).readUInt32LE(24)).toBe(RATE);
  });

  it('fades in over the first 10 ms', () => {
    const src = wav(
      pcm([
        [0.5, 0.5],
        [0.3, 0],
        [0.3, 0.5],
      ]),
    );
    const r = trimmed(trimCarrier(src, { preRollMs: 0 }));
    const s = samplesOf(r.audio);
    expect(s[0]).toBe(0);
    const fade = RATE / 100;
    const peak = (from: number, to: number) =>
      Math.max(...Array.from(s.subarray(from, to), (x) => Math.abs(x)));
    expect(peak(0, fade / 4)).toBeLessThan(peak(fade, fade * 2) / 3);
  });

  it('uses the last clear pause when the carrier has one of its own', () => {
    const src = wav(
      pcm([
        [0.3, 0.5],
        [0.25, 0],
        [0.3, 0.5],
        [0.3, 0],
        [0.4, 0.5],
      ]),
    );
    const r = trimmed(trimCarrier(src));
    expect(r.trim.pauseStartSec).toBe(0.85);
    expect(r.trim.pauseEndSec).toBe(1.15);
  });

  it('ignores short gaps (a stop consonant, a breath) under 200 ms', () => {
    const src = wav(
      pcm([
        [0.6, 0.5],
        [0.3, 0],
        [0.15, 0.5],
        [0.12, 0],
        [0.2, 0.5],
      ]),
    );
    const r = trimmed(trimCarrier(src));
    expect(r.trim.pauseStartSec).toBe(0.6);
  });

  it('treats quiet noise in the pause (40 dB down) as silence', () => {
    const src = wav(
      pcm([
        [0.6, 0.5],
        [0.35, 0.005],
        [0.4, 0.5],
      ]),
    );
    expect(trimmed(trimCarrier(src)).trim.pauseEndSec).toBe(0.95);
  });

  it.each([
    ['no pause at all', [[1.2, 0.5]]],
    [
      'only a short gap',
      [
        [0.6, 0.5],
        [0.15, 0],
        [0.4, 0.5],
      ],
    ],
    [
      'a pause with nothing after it but silence',
      [
        [0.6, 0.5],
        [0.4, 0],
      ],
    ],
    [
      'a pause with only a click after it (under 80 ms)',
      [
        [0.6, 0.5],
        [0.3, 0],
        [0.05, 0.5],
      ],
    ],
    ['silence', [[1, 0]]],
  ] as [string, [number, number][]][])('fails safely with %s (NO_CLEAR_PAUSE)', (_n, segs) => {
    expect(trimCarrier(wav(pcm(segs)))).toEqual({ ok: false, reason: 'NO_CLEAR_PAUSE' });
  });

  it('refuses anything but a 16-bit mono PCM WAV', () => {
    expect(trimCarrier(new Uint8Array(10))).toEqual({ ok: false, reason: 'NOT_PCM_WAV' });
    const stereo = wav(
      pcm([
        [0.5, 0.5],
        [0.3, 0],
        [0.3, 0.5],
      ]),
      RATE,
      2,
    );
    expect(trimCarrier(stereo)).toEqual({ ok: false, reason: 'NOT_PCM_WAV' });
  });

  it('frameEnvelope gives 10 ms RMS frames', () => {
    const env = frameEnvelope(
      wav(
        pcm([
          [0.1, 0.5],
          [0.1, 0],
        ]),
      ),
    );
    expect(env?.frameMs).toBe(10);
    expect(env?.rms).toHaveLength(20);
    expect(env!.rms[0]).toBeGreaterThan(5000);
    expect(env!.rms[15]).toBe(0);
  });
});

// Frame envelopes recorded from real carrier clips in the T301 listening experiment: each file has
// the 10 ms RMS frames of one untrimmed clip and the cut found then. The detector must find the
// same pause in the envelope rebuilt as audio.
describe('trimCarrier on recorded carrier envelopes (T301)', () => {
  const dir = path.join(import.meta.dirname, 'fixtures/carrier-trim');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

  it('has recorded envelopes', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s', (file) => {
    const f = JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as {
      sampleRateHz: number;
      frameMs: number;
      rms: number[];
      expected: CarrierTrim | { reason: string };
    };
    const n = (f.sampleRateHz * f.frameMs) / 1000;
    // Each frame as a 200 Hz tone with that frame's RMS (a sine's RMS is its peak over √2).
    const s = new Int16Array(f.rms.length * n);
    f.rms.forEach((rms, k) => {
      for (let i = 0; i < n; i++) {
        const j = k * n + i;
        s[j] = Math.round(rms * Math.SQRT2 * Math.sin((2 * Math.PI * 200 * j) / f.sampleRateHz));
      }
    });
    const r = trimCarrier(wav(s, f.sampleRateHz));
    if ('reason' in f.expected) expect(r).toEqual({ ok: false, reason: f.expected.reason });
    else {
      // The rebuilt audio is whole frames, so only its length may differ (by under 10 ms).
      const { sourceSeconds, ...cut } = f.expected;
      expect(r.ok).toBe(true);
      const { sourceSeconds: rebuilt, ...found } = (r as { trim: CarrierTrim }).trim;
      expect(found).toEqual(cut);
      expect(Math.abs(rebuilt - sourceSeconds)).toBeLessThan(0.01);
    }
  });
});
