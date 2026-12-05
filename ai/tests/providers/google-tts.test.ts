// T245 (TDD): the Google text-to-speech adapter, on the Gemini API (decided 2026-12-05), behind
// `TextToSpeech`. Fixtures only (ai/tests/fixtures/google-tts/, built from Google's documented shape;
// see its README). No test reaches the network: the fetch is a stub, and with AI_LIVE unset the
// network guard refuses before it is called.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TtsVoiceConfig } from '../../src/interfaces.ts';
import { LiveCallRefused, type FetchInit, type FetchResponse } from '../../src/network-guard.ts';
import {
  createGoogleTts,
  GEMINI_INTERACTIONS_URL,
  type TtsModelPricing,
} from '../../src/providers/google/tts.ts';

const dir = path.join(import.meta.dirname, '../fixtures/google-tts');
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const pricing = (
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, '../../config/tts-providers.json'), 'utf8'),
  ).google as { models: Record<string, TtsModelPricing> }
).models;

const STYLE = 'Speak clearly and naturally, at a slightly slow pace.';
const TOLA: TtsVoiceConfig = {
  provider: 'google',
  model: 'gemini-3.8-flash-tts',
  voiceId: 'voice_hnw6tcazuaqa',
  style: STYLE,
  sampleRateHz: 24000,
  phoneticInput: { supported: false, formats: [] },
};
const TEXT = 'ọkọ̀';
const req = (voice: Partial<TtsVoiceConfig> = {}, over: Record<string, unknown> = {}) => ({
  text: TEXT,
  speechInput: { kind: 'text' as const },
  languageCode: 'yo',
  voice: { ...TOLA, ...voice },
  ...over,
});

const LIVE = { AI_LIVE: '1', GEMINI_API_KEY: 'test-key-not-real' };
const DEC_2026 = () => new Date('2026-12-10T10:00:00Z');
const JAN_2027 = () => new Date('2027-01-02T10:00:00Z');

function stubFetch(status: number, body: unknown) {
  const calls: { url: string; init: FetchInit }[] = [];
  const fn = async (url: string, init: FetchInit): Promise<FetchResponse> => {
    calls.push({ url, init });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => JSON.parse(text),
      text: async () => text,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
    };
  };
  return { fn, calls };
}

const adapter = (
  f: ReturnType<typeof stubFetch>,
  env: Record<string, string | undefined> = LIVE,
  now = DEC_2026,
) => createGoogleTts({ env, fetchFn: f.fn, pricing, now });

describe('Google TTS adapter (T245): the request', () => {
  it('posts the documented Interactions request for the item’s designed voice', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f).synthesize(req());
    expect(r.ok).toBe(true);
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0]!;
    expect(url).toBe(GEMINI_INTERACTIONS_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'x-goog-api-key': 'test-key-not-real',
    });
    expect(JSON.parse(init.body!)).toEqual(fixture('request-tola.json'));
  });

  it('sends the text verbatim and leaves the style out when the voice has none', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    await adapter(f).synthesize(req({ style: null, voiceId: 'voice_zhc5qgocq71n' }));
    const body = JSON.parse(f.calls[0]!.init.body!);
    expect(body.input[0].content).toEqual([{ type: 'text', text: TEXT }]);
    expect(body.generation_config.speech_config).toEqual([{ voice: 'voice_zhc5qgocq71n' }]);
  });

  it('never puts the key anywhere but the header', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    await adapter(f).synthesize(req());
    expect(f.calls[0]!.url).not.toContain('test-key-not-real');
    expect(f.calls[0]!.init.body).not.toContain('test-key-not-real');
  });
});

describe('Google TTS adapter (T245): the response', () => {
  it('returns the WAV master, its sample rate and the character count', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    const head = new TextDecoder().decode(r.value.audio.slice(0, 4));
    expect(head).toBe('RIFF');
    expect(r.value.mimeType).toBe('audio/wav');
    expect(r.value.sampleRateHz).toBe(24000);
    expect(r.value.audio.length).toBe(44 + 24000 * 0.4 * 2);
    expect(r.value.characters).toBe([...TEXT].length);
  });

  it('records provenance with the cost from usage (Dec 2026 prices)', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.provenance).toMatchObject({
      provider: 'google',
      model: 'gemini-3.8-flash-tts',
      requestId: 'v1_fixture_interaction_0001',
      timestamp: '2026-12-10T10:00:00Z',
    });
    // 20 input tokens at $0.50/M + 10 audio tokens at $9.00/M.
    expect(r.provenance.costUsd).toBeCloseTo(20 * 0.5e-6 + 10 * 9e-6, 12);
  });

  it('uses the 2027 prices for a call made in 2027', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f, LIVE, JAN_2027).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.provenance.costUsd).toBeCloseTo(20 * 1e-6 + 10 * 18e-6, 12);
  });

  it('without usage, costs the audio by its length (25 tokens a second) and the input by bytes', async () => {
    const f = stubFetch(200, fixture('response-no-usage.json'));
    const r = await adapter(f).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    const inputBytes = new TextEncoder().encode(TEXT + STYLE).length;
    expect(r.provenance.costUsd).toBeCloseTo(inputBytes * 0.5e-6 + 0.4 * 25 * 9e-6, 12);
  });

  it('the estimate before a call is at least the real cost', async () => {
    const tts = adapter(stubFetch(200, fixture('response-no-usage.json')));
    const estimate = tts.estimateCostUsd({ text: TEXT, voice: TOLA });
    const r = await tts.synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(estimate).toBeGreaterThanOrEqual(r.provenance.costUsd);
    expect(estimate).toBeLessThan(0.01);
  });
});

// The first real response (2026-12-05, "ọkọ" in Tola's voice), audio replaced by a tone. It has no
// `id` and no `sample_rate` on the audio, unlike the documented shape.
describe('Google TTS adapter (T245): the recorded response', () => {
  it('parses it, and costs it from its usage', async () => {
    const recorded = fixture('response-recorded.json') as {
      usage: { total_input_tokens: number; output_tokens_by_modality: { tokens: number }[] };
    };
    const r = await adapter(stubFetch(200, recorded)).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.value.mimeType).toBe('audio/wav');
    expect(r.value.sampleRateHz).toBe(24000);
    expect(r.provenance.requestId).toMatch(/^google-\d+$/);
    const input = recorded.usage.total_input_tokens;
    const audio = recorded.usage.output_tokens_by_modality[0]!.tokens;
    expect(r.provenance.costUsd).toBeCloseTo(input * 0.5e-6 + audio * 9e-6, 12);
  });
});

describe('Google TTS adapter (T245): response hook', () => {
  it('passes each successful response body to onResponse', async () => {
    const seen: unknown[] = [];
    const f = stubFetch(200, fixture('response-ok.json'));
    const tts = createGoogleTts({
      env: LIVE,
      fetchFn: f.fn,
      pricing,
      now: DEC_2026,
      onResponse: (b) => seen.push(b),
    });
    await tts.synthesize(req());
    expect(seen).toEqual([fixture('response-ok.json')]);
  });
});

describe('Google TTS adapter (T245): refusals and errors', () => {
  it('a provider error is PROVIDER_ERROR with Google’s message as detail', async () => {
    const f = stubFetch(400, fixture('error-400.json'));
    const r = await adapter(f).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(!r.ok && r.detail).toContain('HTTP 400');
    expect(!r.ok && r.detail).toContain('was not found in this project');
  });

  it('a response with no audio, or audio that is not a WAV, is PROVIDER_ERROR', async () => {
    const noAudio = await adapter(stubFetch(200, fixture('response-no-audio.json'))).synthesize(
      req(),
    );
    expect(noAudio).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    const bad = structuredClone(fixture('response-ok.json')) as {
      steps: { content: { data?: string }[] }[];
    };
    bad.steps[1]!.content[0]!.data = 'bm90IGEgd2F2'; // "not a wav"
    const r = await adapter(stubFetch(200, bad)).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
  });

  it('a missing key is refused before any call', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f, { AI_LIVE: '1' }).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(!r.ok && r.detail).toContain('GEMINI_API_KEY');
    expect(f.calls).toHaveLength(0);
  });

  it('refuses phoneme input (Gemini TTS documents none) before any call', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f).synthesize(
      req({}, { speechInput: { kind: 'phonemes', format: 'ipa', value: 'ɔ̄kɔ̄' } }),
    );
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_INPUT' });
    expect(f.calls).toHaveLength(0);
  });

  it.each([
    ['a speaking rate', { speakingRate: 0.9 }],
    ['a pitch', { pitch: 1 }],
    ['provider settings', { providerSettings: { temperature: 1 } }],
    ['a model with no price', { model: 'gemini-9-tts' }],
  ])('refuses %s before any call (UNSUPPORTED_SETTING)', async (_n, over) => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const r = await adapter(f).synthesize(req(over));
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_SETTING' });
    expect(f.calls).toHaveLength(0);
  });

  it('refuses a call dated before the first listed price', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    const early = () => new Date('2026-06-01T00:00:00Z');
    const r = await adapter(f, LIVE, early).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_SETTING' });
    expect(f.calls).toHaveLength(0);
  });

  it('the network guard refuses any live call when AI_LIVE is not 1, even with a key', async () => {
    const f = stubFetch(200, fixture('response-ok.json'));
    for (const AI_LIVE of [undefined, '0']) {
      await expect(
        adapter(f, { AI_LIVE, GEMINI_API_KEY: 'k' }).synthesize(req()),
      ).rejects.toBeInstanceOf(LiveCallRefused);
    }
    expect(f.calls).toHaveLength(0);
  });
});
