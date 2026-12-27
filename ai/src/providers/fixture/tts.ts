// A recorded-fixture text-to-speech provider (T244): it never touches the network, records every
// call, and returns a short deterministic WAV whose samples depend on the request, so the same
// request gives the same clip and another voice or text gives another. Used by tests and by
// `tools/` fixture runs; registered under any adapter name (for example `google`), so a bundle's
// `tts.json` can be switched between providers without a live call.
import type {
  AiError,
  AiResult,
  SynthesizedAudio,
  TextToSpeech,
  TtsVoiceConfig,
  SpeechInput,
} from '../../interfaces.ts';
import { makeProvenance } from '../../provenance.ts';

export type TtsCall = {
  text: string;
  speechInput: SpeechInput;
  languageCode: string;
  lessonStyle?: string;
  voice: TtsVoiceConfig;
};

/** 32 bytes that depend on every character of `s` (FNV-1a, eight seeds). Not cryptographic. */
function digestOf(s: string): Uint8Array {
  const out = new Uint8Array(32);
  for (let seed = 0; seed < 8; seed++) {
    let h = (0x811c9dc5 ^ seed) >>> 0;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    new DataView(out.buffer).setUint32(seed * 4, h);
  }
  return out;
}

/** A 16-bit mono PCM WAV holding `samples`. */
function wav(samples: Uint8Array, sampleRateHz: number): Uint8Array {
  const out = new Uint8Array(44 + samples.length);
  const v = new DataView(out.buffer);
  const ascii = (at: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + samples.length, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRateHz, true);
  v.setUint32(28, sampleRateHz * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  ascii(36, 'data');
  v.setUint32(40, samples.length, true);
  out.set(samples, 44);
  return out;
}

export function createFixtureTts(
  name: string,
  opts: { fail?: AiError; now?: () => Date } = {},
): TextToSpeech & { readonly name: string; calls: TtsCall[] } {
  const calls: TtsCall[] = [];
  const now = opts.now ?? (() => new Date('2026-01-01T00:00:00Z'));
  return {
    name,
    calls,
    async synthesize(req): Promise<AiResult<SynthesizedAudio>> {
      calls.push(JSON.parse(JSON.stringify(req)) as TtsCall);
      if (opts.fail) return { ok: false, error: opts.fail };
      const digest = digestOf(
        JSON.stringify([name, req.text, req.speechInput, req.lessonStyle ?? null, req.voice]),
      );
      return {
        ok: true,
        value: {
          audio: wav(digest, req.voice.sampleRateHz),
          mimeType: 'audio/wav',
          sampleRateHz: req.voice.sampleRateHz,
          characters: [...req.text].length,
        },
        provenance: makeProvenance({
          provider: name,
          model: req.voice.model,
          requestId: `fixture-${calls.length}`,
          at: now(),
          costUsd: 0,
          latencyMs: 0,
        }),
      };
    },
  };
}
