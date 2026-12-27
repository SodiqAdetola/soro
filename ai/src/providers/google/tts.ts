// The Google text-to-speech adapter (T245; contracts/ai-interface.md "TextToSpeech"; decided
// 2026-12-05). It calls the Gemini API's generateContent with a designed voice, so the maintainer's
// Google spend cap applies, and Soro's own budget guard (tools/) is checked before each call with
// `estimateCostUsd`. `tools/` only: neither the app nor the backend calls it.
//
// The request matches AI Studio's "Get code" for the designed voices (the maintainer, 2026-12-05):
// v1beta, the text (no voice style: the designed voices carry their accents, and a style prompt
// gave Tola and Kẹ́mi a Yoruba accent in English), `temperature` from tts.json's `pronunciation`,
// `responseModalities: ["AUDIO"]` and the voice ID in `speechConfig.voiceConfig.voice` (the
// generateContent reference: "Voice ID for stored voices"), and `speechConfig.languageCode` only
// when tts.json sets one. Nothing else is sent: no voice style or sample rate.
//
// A lesson style (T300; target-language lesson clips only) is never put in the transcript:
// gemini-3.8-flash-tts reads the transcript verbatim and spoke inline style text aloud in the T301
// experiment (2026-12-26). A clip with a lesson style goes to the Interactions API instead, with
// the style in a `speech_metadata` annotation (aistudio.google.com/docs/speech-generation), as the
// 2026-12-05 smoke run did. That request documents no language code, and temperature is not
// verified there, so a lesson style with either is refused. The 16-bit PCM returned is wrapped as a WAV master. Calls are spaced to stay
// under the model's requests a minute (ai/config/tts-providers.json), and an HTTP 429 is retried
// after the wait Google asks for. The key is sent only in the `x-goog-api-key` header, from
// GEMINI_API_KEY in the environment.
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

export const geminiGenerateContentUrl = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

/** One model's prices and rate limit, from ai/config/tts-providers.json. Each price applies from
 * its UTC date. */
export type TtsModelPricing = {
  audioTokensPerSecond: number;
  /** The project's limit for this model; calls are spaced 10% wider than 60 s / limit. */
  requestsPerMinute?: number;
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
    acc = ((acc << 6) | B64.indexOf(c)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

/** A 16-bit mono PCM WAV around `pcm`. */
function wavOf(pcm: Uint8Array, sampleRateHz: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const v = new DataView(out.buffer);
  const ascii = (at: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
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
  v.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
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

/** The audio as a WAV: raw 16-bit PCM (`audio/L16;…rate=N` or `audio/pcm`) is wrapped; a WAV is
 * kept; anything else is refused. */
function toWav(mimeType: string, bytes: Uint8Array, defaultRate: number): Uint8Array | undefined {
  const m = mimeType.toLowerCase();
  if (m.startsWith('audio/wav') || m.startsWith('audio/x-wav')) return bytes;
  if (m.startsWith('audio/l16') || m.startsWith('audio/pcm')) {
    const rate = Number(/rate=(\d+)/.exec(m)?.[1] ?? defaultRate);
    return rate > 0 && bytes.length % 2 === 0 ? wavOf(bytes, rate) : undefined;
  }
  return undefined;
}

type GenerateContentResponse = {
  responseId?: unknown;
  candidates?: {
    content?: { parts?: { inlineData?: { mimeType?: unknown; data?: unknown } }[] };
  }[];
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    candidatesTokensDetails?: { modality?: unknown; tokenCount?: unknown }[];
  };
};

/** An Interactions API response (the lesson-style path). */
type Interaction = {
  id?: unknown;
  status?: unknown;
  steps?: { type?: unknown; content?: { type?: unknown; data?: unknown; mime_type?: unknown }[] }[];
  usage?: {
    total_input_tokens?: unknown;
    output_tokens_by_modality?: { modality?: unknown; tokens?: unknown }[];
  };
};

function interactionAudioOf(r: Interaction): { data: string; mimeType: string } | undefined {
  for (const step of r.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content ?? []) {
      if (c.type === 'audio' && typeof c.data === 'string') {
        return {
          data: c.data,
          mimeType: typeof c.mime_type === 'string' ? c.mime_type : 'audio/wav',
        };
      }
    }
  }
  return undefined;
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined);

function audioOf(r: GenerateContentResponse): { data: string; mimeType: string } | undefined {
  for (const c of r.candidates ?? []) {
    for (const p of c.content?.parts ?? []) {
      const d = p.inlineData;
      if (d && typeof d.data === 'string' && typeof d.mimeType === 'string') {
        if (d.mimeType.toLowerCase().startsWith('audio/')) {
          return { data: d.data, mimeType: d.mimeType };
        }
      }
    }
  }
  return undefined;
}

/** Google's message from an error body, shortened; never the request (which holds no key). */
async function errorMessage(
  res: { status: number; text(): Promise<string> },
  onBody?: (status: number, body: string) => void,
): Promise<string> {
  try {
    const raw = await res.text();
    onBody?.(res.status, raw);
    try {
      const j = JSON.parse(raw) as { error?: { message?: unknown } };
      return typeof j.error?.message === 'string' ? j.error.message : raw;
    } catch {
      return raw;
    }
  } catch {
    return '';
  }
}

/** Why the voice's settings cannot be sent, or undefined. This adapter takes no
 * `providerSettings`: temperature is in tts.json's `pronunciation` (T300). */
function settingsProblem(voice: TtsVoiceConfig): string | undefined {
  if (Object.keys(voice.providerSettings ?? {}).length) {
    return 'providerSettings takes nothing for Google; temperature is in pronunciation';
  }
  const t = voice.temperature;
  if (t !== undefined && !(typeof t === 'number' && t >= 0 && t <= 2)) {
    return 'temperature must be 0 to 2';
  }
  if (voice.speechLanguageCode !== undefined && !voice.speechLanguageCode) {
    return 'an empty speech language code';
  }
  return undefined;
}

const RETRIES_AFTER_429 = 2;

export type GoogleTts = TextToSpeech & {
  readonly name: 'google';
  estimateCostUsd(req: { text: string; voice: TtsVoiceConfig; lessonStyle?: string }): number;
};

export function createGoogleTts(opts: {
  env: Env;
  fetchFn: FetchLike;
  /** `google.models` from ai/config/tts-providers.json. */
  pricing: Readonly<Record<string, TtsModelPricing>>;
  now?: () => Date;
  /** Milliseconds, for latency and pacing. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Called with each successful response body (for usage logs and recording fixtures). */
  onResponse?: (body: unknown) => void;
  /** Called with each error response's status and body (for recording fixtures). */
  onErrorResponse?: (status: number, body: string) => void;
}): GoogleTts {
  const now = opts.now ?? (() => new Date());
  const clock = opts.clock ?? (() => Date.now());
  const sleep =
    opts.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        (globalThis as { setTimeout?: (f: () => void, ms: number) => unknown }).setTimeout!(
          resolve,
          ms,
        );
      }));
  const fetch = guardedFetch(opts.env, opts.fetchFn);
  const fail = (error: AiError, detail: string) => ({ ok: false as const, error, detail });
  /** When the last request was sent, per model, for pacing. */
  const lastSent = new Map<string, number>();

  async function paced(model: string): Promise<void> {
    const rpm = opts.pricing[model]?.requestsPerMinute;
    const last = lastSent.get(model);
    if (rpm && last !== undefined) {
      const wait = last + Math.ceil(66_000 / rpm) - clock();
      if (wait > 0) await sleep(wait);
    }
    lastSent.set(model, clock());
  }

  return {
    name: 'google',

    /** An upper bound: a slow reading at 4 code points a second plus 2 s, and one input token per
     * UTF-8 byte plus 64. Infinity (refused by the budget) for a model or date with no price. */
    estimateCostUsd({ text, voice, lessonStyle }) {
      const pricing = opts.pricing[voice.model];
      const price = priceAt(pricing, now());
      if (!pricing || !price) return Number.POSITIVE_INFINITY;
      const seconds = 2 + [...text].length / 4;
      const audioTokens = Math.ceil(seconds * pricing.audioTokensPerSecond);
      const inputTokens = utf8Bytes(text) + utf8Bytes(lessonStyle ?? '') + 64;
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
      if (voice.style !== null) {
        return fail('UNSUPPORTED_SETTING', 'no style is sent (decided 2026-12-05); set it to null');
      }
      if (voice.speakingRate !== undefined || voice.pitch !== undefined) {
        return fail('UNSUPPORTED_SETTING', 'Gemini TTS has no speaking rate or pitch');
      }
      const problem = settingsProblem(voice);
      if (problem) return fail('UNSUPPORTED_SETTING', problem);
      const temperature = voice.temperature;
      const style = req.lessonStyle;
      if (style && voice.speechLanguageCode) {
        return fail(
          'UNSUPPORTED_SETTING',
          'the Interactions API documents no speech language code',
        );
      }
      if (style && temperature !== undefined && temperature !== 1) {
        return fail('UNSUPPORTED_SETTING', 'temperature is not verified on the Interactions API');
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

      // The transcript is the text alone on both paths; a style is only ever an annotation.
      const url = style ? GEMINI_INTERACTIONS_URL : geminiGenerateContentUrl(voice.model);
      const body = style
        ? JSON.stringify({
            model: voice.model,
            input: [
              {
                type: 'user_input',
                content: [
                  {
                    type: 'text',
                    text: req.text,
                    annotations: [{ type: 'speech_metadata', style }],
                  },
                ],
              },
            ],
            response_format: {
              type: 'audio',
              mime_type: 'audio/wav',
              sample_rate: voice.sampleRateHz,
            },
            generation_config: { speech_config: [{ voice: voice.voiceId }] },
            store: false,
          })
        : JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: req.text }] }],
            generationConfig: {
              ...(temperature !== undefined ? { temperature } : {}),
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: { voice: voice.voiceId },
                ...(voice.speechLanguageCode ? { languageCode: voice.speechLanguageCode } : {}),
              },
            },
          });

      let res;
      let started: number;
      for (let attempt = 0; ; attempt++) {
        await paced(voice.model);
        started = clock();
        try {
          res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body,
          });
        } catch (e) {
          if (e instanceof Error && e.name === 'LiveCallRefused') throw e;
          return fail('PROVIDER_ERROR', `network: ${e instanceof Error ? e.message : String(e)}`);
        }
        if (res.ok) break;
        const message = await errorMessage(res, opts.onErrorResponse);
        if (res.status === 429 && attempt < RETRIES_AFTER_429) {
          const seconds = Number(/retry in (\d+(?:\.\d+)?)\s*s/i.exec(message)?.[1] ?? 59);
          await sleep(Math.ceil(seconds + 1) * 1000);
          continue;
        }
        return fail(
          'PROVIDER_ERROR',
          `HTTP ${res.status}${message ? `: ${message.slice(0, 300)}` : ''}`,
        );
      }

      let raw: unknown;
      try {
        raw = await res.json();
      } catch {
        return fail('PROVIDER_ERROR', 'the response is not JSON');
      }
      opts.onResponse?.(raw);
      let found: { data: string; mimeType: string } | undefined;
      let requestId: unknown;
      let reportedInput: number | undefined;
      let reportedAudio: number | undefined;
      if (style) {
        const r = raw as Interaction;
        if (r.status !== undefined && r.status !== 'completed') {
          return fail('PROVIDER_ERROR', `interaction status ${String(r.status)}`);
        }
        found = interactionAudioOf(r);
        requestId = r.id;
        reportedInput = num(r.usage?.total_input_tokens);
        reportedAudio = num(
          r.usage?.output_tokens_by_modality?.find((m) => m.modality === 'audio')?.tokens,
        );
      } else {
        const r = raw as GenerateContentResponse;
        found = audioOf(r);
        requestId = r.responseId;
        const u = r.usageMetadata;
        reportedInput = num(u?.promptTokenCount);
        reportedAudio =
          num(u?.candidatesTokensDetails?.find((m) => m.modality === 'AUDIO')?.tokenCount) ??
          num(u?.candidatesTokenCount);
      }
      if (!found) return fail('PROVIDER_ERROR', 'no audio in the response');
      const bytes = fromBase64(found.data);
      const audio = bytes && toWav(found.mimeType, bytes, voice.sampleRateHz);
      const wav = audio && readWav(audio);
      if (!audio || !wav) {
        return fail('PROVIDER_ERROR', `audio ${found.mimeType} is not 16-bit PCM or WAV`);
      }

      const inputTokens = reportedInput ?? utf8Bytes(req.text) + utf8Bytes(style ?? '');
      const audioTokens = reportedAudio ?? Math.ceil(wav.seconds * pricing.audioTokensPerSecond);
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
          requestId:
            typeof requestId === 'string' && requestId ? requestId : `google-${at.getTime()}`,
          at,
          costUsd,
          latencyMs: clock() - started,
        }),
      };
    },
  };
}
