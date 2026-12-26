// Word clips by carrier phrase (T300; research "Pronunciation of target-language clips"). A form
// is spoken inside the language's `carrierPhrase`, which has a pause before the word; this finds
// that pause and cuts everything before the word.
//
// From 10 ms frame energy (RMS): a frame is silent when it is 30 dB or more under the loudest
// frame. The pause is the **last** silent stretch of at least 200 ms that has speech on both
// sides, with at least 80 ms of speech after it. The cut keeps 40 ms of the pause before the word
// (a soft onset is not clipped) and fades in over 10 ms. With no such pause there is no trimmed
// clip (`NO_CLEAR_PAUSE`): the caller reports it for review and never drafts it as a word clip.
// Language-agnostic: nothing here knows the carrier's words.

export type CarrierTrim = {
  method: 'carrierPause';
  /** The untrimmed clip's length. */
  sourceSeconds: number;
  pauseStartSec: number;
  pauseEndSec: number;
  /** Where the trimmed clip starts in the untrimmed one (inside the pause). */
  cutSec: number;
  fadeMs: number;
};

export type TrimOptions = {
  frameMs?: number;
  silenceDb?: number;
  minPauseMs?: number;
  minWordMs?: number;
  preRollMs?: number;
  fadeMs?: number;
};

export type TrimResult =
  | { ok: true; audio: Uint8Array; trim: CarrierTrim }
  | { ok: false; reason: 'NOT_PCM_WAV' | 'NO_CLEAR_PAUSE' };

const DEFAULTS: Required<TrimOptions> = {
  frameMs: 10,
  silenceDb: 30,
  minPauseMs: 200,
  minWordMs: 80,
  preRollMs: 40,
  fadeMs: 10,
};

/** A 16-bit mono PCM WAV's samples and rate; undefined for anything else. */
export function readPcm16Mono(b: Uint8Array): { rate: number; samples: Int16Array } | undefined {
  const ascii = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  if (b.length < 44 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | undefined;
  while (at + 8 <= b.length) {
    const id = ascii(at, 4);
    const size = v.getUint32(at + 4, true);
    if (id === 'fmt ' && size >= 16) {
      fmt = {
        format: v.getUint16(at + 8, true),
        channels: v.getUint16(at + 10, true),
        rate: v.getUint32(at + 12, true),
        bits: v.getUint16(at + 22, true),
      };
    } else if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.bits !== 16 || !fmt.rate) {
        return undefined;
      }
      const bytes = Math.min(size, b.length - at - 8) & ~1;
      const samples = new Int16Array(bytes / 2);
      for (let i = 0; i < samples.length; i++) samples[i] = v.getInt16(at + 8 + i * 2, true);
      return { rate: fmt.rate, samples };
    }
    at += 8 + size + (size % 2);
  }
  return undefined;
}

/** A 16-bit mono PCM WAV of `samples`. */
export function pcm16MonoWav(samples: Int16Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const ascii = (at: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, s, true));
  return out;
}

/** The RMS of each whole frame (the last partial frame is left out). */
function framesOf(samples: Int16Array, n: number): number[] {
  const rms: number[] = [];
  for (let k = 0; (k + 1) * n <= samples.length; k++) {
    let sum = 0;
    for (let i = k * n; i < (k + 1) * n; i++) sum += samples[i]! * samples[i]!;
    rms.push(Math.sqrt(sum / n));
  }
  return rms;
}

/** 10 ms RMS frames of a clip, rounded: recorded as test fixtures (energy only, no audio). */
export function frameEnvelope(
  wav: Uint8Array,
  frameMs = DEFAULTS.frameMs,
): { sampleRateHz: number; frameMs: number; rms: number[] } | undefined {
  const pcm = readPcm16Mono(wav);
  if (!pcm) return undefined;
  const n = Math.round((pcm.rate * frameMs) / 1000);
  return {
    sampleRateHz: pcm.rate,
    frameMs,
    rms: framesOf(pcm.samples, n).map((x) => Math.round(x)),
  };
}

const sec = (x: number) => Math.round(x * 1000) / 1000;

export function trimCarrier(wav: Uint8Array, options: TrimOptions = {}): TrimResult {
  const o = { ...DEFAULTS, ...options };
  const pcm = readPcm16Mono(wav);
  if (!pcm) return { ok: false, reason: 'NOT_PCM_WAV' };
  const n = Math.round((pcm.rate * o.frameMs) / 1000);
  const rms = framesOf(pcm.samples, n);
  const loudest = Math.max(0, ...rms);
  const none = { ok: false as const, reason: 'NO_CLEAR_PAUSE' as const };
  if (loudest === 0) return none;
  const threshold = loudest * 10 ** (-o.silenceDb / 20);
  const speech = rms.map((x) => x > threshold);
  const last = speech.lastIndexOf(true);
  const minPause = Math.ceil(o.minPauseMs / o.frameMs);

  // The last silent run of at least minPause frames with speech on both sides.
  let pause: { start: number; end: number } | undefined;
  for (let k = speech.indexOf(true); k <= last;) {
    if (speech[k]) {
      k++;
      continue;
    }
    const start = k;
    while (k <= last && !speech[k]) k++;
    if (k - start >= minPause && k <= last) pause = { start, end: k };
  }
  if (!pause) return none;
  const wordFrames = speech.slice(pause.end, last + 1).filter(Boolean).length;
  if (wordFrames * o.frameMs < o.minWordMs) return none;

  const preRoll = Math.min(Math.round(o.preRollMs / o.frameMs), pause.end - pause.start);
  const cutFrame = pause.end - preRoll;
  const out = pcm.samples.slice(cutFrame * n);
  const fade = Math.min(out.length, Math.round((pcm.rate * o.fadeMs) / 1000));
  for (let i = 0; i < fade; i++) out[i] = Math.round((out[i]! * i) / fade);
  return {
    ok: true,
    audio: pcm16MonoWav(out, pcm.rate),
    trim: {
      method: 'carrierPause',
      sourceSeconds: sec(pcm.samples.length / pcm.rate),
      pauseStartSec: sec((pause.start * n) / pcm.rate),
      pauseEndSec: sec((pause.end * n) / pcm.rate),
      cutSec: sec((cutFrame * n) / pcm.rate),
      fadeMs: o.fadeMs,
    },
  };
}
