// The Google text-to-speech adapter (T245; contracts/ai-interface.md "TextToSpeech"; decided
// 2026-12-05). It calls the Gemini API's Interactions endpoint with a designed voice, so the
// maintainer's Google spend cap applies, and Soro's own budget guard (tools/) is checked before each
// call with `estimateCostUsd`. `tools/` only: neither the app nor the backend calls it.
//
// Request (aistudio.google.com/docs/speech-generation, read 2026-12-05): the text is read verbatim,
// the voice's style goes in a `speech_metadata` annotation, the designed voice ID in
// `generation_config.speech_config[0].voice`, WAV at the bundle's sample rate, and `store: false`
// (Soro keeps its own masters; Google need not store the interaction). The key is sent only in the
// `x-goog-api-key` header, from GEMINI_API_KEY in the environment.
import type {
  AiError,
  AiResult,
  SynthesizedAudio,
  TextToSpeech,
  TtsVoiceConfig,
} from '../../interfaces.ts';
import { assertLiveAllowed, guardedFetch, type Env, type FetchLike } from '../../network-guard.ts';
import { makeProvenance } from '../../provenance.ts';

export const GEMINI_INTERACTIONS_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

/** One model's prices, from ai/config/tts-providers.json. Each price applies from its UTC date. */
export type TtsModelPricing = {
  audioTokensPerSecond: number;
  prices: { from: string; inputUsdPerMTok: number; outputAudioUsdPerMTok: number }[];
};

type Price = TtsModelPricing['prices'][number];

/** The price in force at `at`, or undefined before the first listed date. */
function priceAt(p: TtsModelPricing | undefined, at: Date): Price | undefined {
  if (!p) return undefined;
  return [...p.prices]
    .sort((a, b) => a.from.localeCompare(b.from))
    .filter((x) => Date.parse(`${x.from}T00:00:00Z`) <= at.getTime())
    .at(-1);
}

/** UTF-8 length of `s` (`ai/src` has no DOM or Node types, so no TextEncoder). */
function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Standard base64 to bytes (`ai/src` has no DOM or Node types, so no atob or Buffer). */
function fromBase64(s: string): Uint8Array | undefined {
  const clean = s.replace(/[\s=]/g, '');
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) return undefined;
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (const c of clean) {
    acc = (acc << 6) | B64.indexOf(c);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

/** A PCM WAV's format and length; undefined if it is not one. */
function readWav(b: Uint8Array): { sampleRateHz: number; seconds: number } | undefined {
  const ascii = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  if (b.length < 44 || ascii(0, 4) !== 'RIFF' || ascii(8, 4) !== 'WAVE') return undefined;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 12;
  let fmt: { channels: number; rate: number; bits: number } | undefined;
  while (at + 8 <= b.length) {
    const id = ascii(at, 4);
    const size = v.getUint32(at + 4, true);
    if (id === 'fmt ' && size >= 16) {
      fmt = {
        channels: v.getUint16(at + 10, true),
        rate: v.getUint32(at + 12, true),
        bits: v.getUint16(at + 22, true),
      };
    } else if (id === 'data' && fmt && fmt.rate > 0 && fmt.channels > 0 && fmt.bits > 0) {
      const bytes = Math.min(size, b.length - at - 8);
      return {
        sampleRateHz: fmt.rate,
        seconds: bytes / (fmt.rate * fmt.channels * (fmt.bits / 8)),
      };
    }
    at += 8 + size + (size % 2);
  }
  return undefined;
}

type Usage = {
  total_input_tokens?: unknown;
  output_tokens_by_modality?: { modality?: unknown; tokens?: unknown }[];
};
type Interaction = {
  id?: unknown;
  status?: unknown;
  steps?: { type?: unknown; content?: { type?: unknown; data?: unknown; mime_type?: unknown }[] }[];
  usage?: Usage;
};

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined);

function audioOf(r: Interaction): { data: string; mimeType?: string } | undefined {
  for (const step of r.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content ?? []) {
      if (c.type === 'audio' && typeof c.data === 'string') {
        return {
          data: c.data,
          ...(typeof c.mime_type === 'string' ? { mimeType: c.mime_type } : {}),
        };
      }
    }
  }
  return undefined;
}

/** Google's message from an error body, shortened; never the request (which holds no key). */
async function errorDetail(res: { status: number; text(): Promise<string> }): Promise<string> {
  let message = '';
  try {
    const raw = await res.text();
    try {
      const j = JSON.parse(raw) as { error?: { message?: unknown } };
      message = typeof j.error?.message === 'string' ? j.error.message : raw;
    } catch {
      message = raw;
    }
  } catch {
    /* no body */
  }
  return `HTTP ${res.status}${message ? `: ${message.slice(0, 300)}` : ''}`;
}

export type GoogleTts = TextToSpeech & {
  readonly name: 'google';
  estimateCostUsd(req: { text: string; voice: TtsVoiceConfig }): number;
};

export function createGoogleTts(opts: {
  env: Env;
  fetchFn: FetchLike;
  /** `google.models` from ai/config/tts-providers.json. */
  pricing: Readonly<Record<string, TtsModelPricing>>;
  now?: () => Date;
  /** Milliseconds, for latency. */
  clock?: () => number;
  /** Called with each successful response body (for usage logs and recording fixtures). */
  onResponse?: (body: unknown) => void;
}): GoogleTts {
  const now = opts.now ?? (() => new Date());
  const clock = opts.clock ?? (() => now().getTime());
  const fetch = guardedFetch(opts.env, opts.fetchFn);
  const fail = (error: AiError, detail: string) => ({ ok: false as const, error, detail });
  const inputText = (text: string, voice: TtsVoiceConfig) => text + (voice.style ?? '');

  return {
    name: 'google',

    /** An upper bound: a slow reading at 4 code points a second plus 2 s, and one input token per
     * UTF-8 byte plus 64. Infinity (refused by the budget) for a model or date with no price. */
    estimateCostUsd({ text, voice }) {
      const pricing = opts.pricing[voice.model];
      const price = priceAt(pricing, now());
      if (!pricing || !price) return Number.POSITIVE_INFINITY;
      const seconds = 2 + [...text].length / 4;
      const audioTokens = Math.ceil(seconds * pricing.audioTokensPerSecond);
      const inputTokens = utf8Bytes(inputText(text, voice)) + 64;
      return (
        (inputTokens * price.inputUsdPerMTok + audioTokens * price.outputAudioUsdPerMTok) / 1e6
      );
    },

    async synthesize(req): Promise<AiResult<SynthesizedAudio>> {
      const { voice } = req;
      // Refusals before any call.
      if (req.speechInput.kind !== 'text') {
        return fail('UNSUPPORTED_INPUT', 'Gemini TTS documents no phoneme input');
      }
      if (voice.speakingRate !== undefined || voice.pitch !== undefined) {
        return fail('UNSUPPORTED_SETTING', 'Gemini TTS has no speaking rate or pitch; use style');
      }
      if (voice.providerSettings && Object.keys(voice.providerSettings).length) {
        return fail('UNSUPPORTED_SETTING', 'the Google adapter takes no provider settings');
      }
      const pricing = opts.pricing[voice.model];
      const at = now();
      const price = priceAt(pricing, at);
      if (!pricing || !price) {
        return fail('UNSUPPORTED_SETTING', `no price for ${voice.model} on ${at.toISOString()}`);
      }
      assertLiveAllowed(opts.env);
      const key = opts.env.GEMINI_API_KEY;
      if (!key) return fail('PROVIDER_ERROR', 'GEMINI_API_KEY is not set');

      const content: Record<string, unknown> = { type: 'text', text: req.text };
      if (voice.style) content.annotations = [{ type: 'speech_metadata', style: voice.style }];
      const body = {
        model: voice.model,
        input: [{ type: 'user_input', content: [content] }],
        response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: voice.sampleRateHz },
        generation_config: { speech_config: [{ voice: voice.voiceId }] },
        store: false,
      };

      const started = clock();
      let res;
      try {
        res = await fetch(GEMINI_INTERACTIONS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify(body),
        });
      } catch (e) {
        if (e instanceof Error && e.name === 'LiveCallRefused') throw e;
        return fail('PROVIDER_ERROR', `network: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!res.ok) return fail('PROVIDER_ERROR', await errorDetail(res));

      let r: Interaction;
      try {
        r = (await res.json()) as Interaction;
      } catch {
        return fail('PROVIDER_ERROR', 'the response is not JSON');
      }
      opts.onResponse?.(r);
      if (r.status !== undefined && r.status !== 'completed') {
        return fail('PROVIDER_ERROR', `interaction status ${String(r.status)}`);
      }
      const found = audioOf(r);
      if (!found) return fail('PROVIDER_ERROR', 'no audio in the response');
      if (found.mimeType !== undefined && !found.mimeType.startsWith('audio/wav')) {
        return fail('PROVIDER_ERROR', `audio is ${found.mimeType}, not audio/wav`);
      }
      const audio = fromBase64(found.data);
      const wav = audio && readWav(audio);
      if (!audio || !wav) return fail('PROVIDER_ERROR', 'the audio is not a PCM WAV');

      const inputTokens = num(r.usage?.total_input_tokens) ?? utf8Bytes(inputText(req.text, voice));
      const audioTokens =
        num(r.usage?.output_tokens_by_modality?.find((m) => m.modality === 'audio')?.tokens) ??
        Math.ceil(wav.seconds * pricing.audioTokensPerSecond);
      const costUsd =
        (inputTokens * price.inputUsdPerMTok + audioTokens * price.outputAudioUsdPerMTok) / 1e6;

      return {
        ok: true,
        value: {
          audio,
          mimeType: 'audio/wav',
          sampleRateHz: wav.sampleRateHz,
          characters: [...req.text].length,
        },
        provenance: makeProvenance({
          provider: 'google',
          model: voice.model,
          requestId: typeof r.id === 'string' && r.id ? r.id : `google-${at.getTime()}`,
          at,
          costUsd,
          latencyMs: clock() - started,
        }),
      };
    },
  };
}
