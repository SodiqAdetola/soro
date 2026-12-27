// T245 (TDD): the Google text-to-speech adapter on the Gemini API's generateContent, matching AI
// Studio's "Get code" for the designed voices (decided 2026-12-05): the text alone, no style,
// temperature 1, audio out, the designed voice ID in speechConfig.voiceConfig.voice. Fixtures only
// (ai/tests/fixtures/google-tts/; see its README). The fetch is a stub; with AI_LIVE unset the
// network guard refuses before it is called.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TtsVoiceConfig } from '../../src/interfaces.ts';
import { LiveCallRefused, type FetchInit, type FetchResponse } from '../../src/network-guard.ts';
import {
  createGoogleTts,
  GEMINI_INTERACTIONS_URL,
  geminiGenerateContentUrl,
  type TtsModelPricing,
} from '../../src/providers/google/tts.ts';

const dir = path.join(import.meta.dirname, '../fixtures/google-tts');
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(dir, name), 'utf8'));
const pricing = (
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, '../../config/tts-providers.json'), 'utf8'),
  ).google as { models: Record<string, TtsModelPricing> }
).models;

const TOLA: TtsVoiceConfig = {
  provider: 'google',
  model: 'gemini-3.8-flash-tts',
  voiceId: 'voice_hnw6tcazuaqa',
  style: null,
  sampleRateHz: 24000,
  phoneticInput: { supported: false, formats: [] },
  temperature: 1,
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

/** A fetch stub answering with each [status, body] in turn (the last one repeats). */
function stubFetch(...answers: [number, unknown][]) {
  const calls: { url: string; init: FetchInit }[] = [];
  const fn = async (url: string, init: FetchInit): Promise<FetchResponse> => {
    const [status, body] = answers[Math.min(calls.length, answers.length - 1)]!;
    calls.push({ url, init });
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => JSON.parse(text),
      text: async () => text,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  return { fn, calls };
}
const ok = (name = 'response-ok.json') => stubFetch([200, fixture(name)]);

/** A fake clock: `sleep` advances it, and records each wait. */
function fakeTime(start = 0) {
  let t = start;
  const waits: number[] = [];
  return {
    clock: () => t,
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
    waits,
  };
}

const adapter = (
  f: ReturnType<typeof stubFetch>,
  env: Record<string, string | undefined> = LIVE,
  now = DEC_2026,
  time = fakeTime(),
) => createGoogleTts({ env, fetchFn: f.fn, pricing, now, clock: time.clock, sleep: time.sleep });

describe('Google TTS adapter (T245): the request', () => {
  it('posts AI Studio’s generateContent request for the item’s designed voice', async () => {
    const f = ok();
    const r = await adapter(f).synthesize(req());
    expect(r.ok).toBe(true);
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0]!;
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent',
    );
    expect(url).toBe(geminiGenerateContentUrl('gemini-3.8-flash-tts'));
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'x-goog-api-key': 'test-key-not-real',
    });
    expect(JSON.parse(init.body!)).toEqual(fixture('request-tola.json'));
  });

  it('sends nothing AI Studio does not: no style, language code, sample rate or store', async () => {
    const f = ok();
    await adapter(f).synthesize(req());
    const body = f.calls[0]!.init.body!;
    for (const word of ['style', 'speech_metadata', 'language', 'sample', 'store', 'Rate']) {
      expect(body).not.toContain(word);
    }
  });

  it('leaves temperature out when tts.json does not set it', async () => {
    const f = ok();
    await adapter(f).synthesize(req({ temperature: undefined }));
    expect(JSON.parse(f.calls[0]!.init.body!).generationConfig).toEqual({
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { voice: 'voice_hnw6tcazuaqa' } },
    });
  });

  // T300: pronunciation settings for target-language lesson clips.
  // T300, amended after T301 (2026-12-26): style text inside the transcript is spoken by
  // gemini-3.8-flash-tts, so a lesson style goes only in the Interactions API's speech_metadata
  // annotation, never in any text that is read.
  const STYLE = 'Read this in Yoruba as a native speaker.';
  const LESSON = 'Ọ̀rọ̀ náà ni… ọkọ̀.';
  /** Every transcript string in a request body, whichever endpoint it is for. */
  const transcripts = (body: string): string[] => {
    const b = JSON.parse(body) as {
      contents?: { parts?: { text?: string }[] }[];
      input?: { content?: { text?: string }[] }[];
    };
    return [
      ...(b.contents ?? []).flatMap((c) => (c.parts ?? []).map((p) => p.text ?? '')),
      ...(b.input ?? []).flatMap((i) => (i.content ?? []).map((c) => c.text ?? '')),
    ];
  };
  const interactions = () => stubFetch([200, fixture('response-interactions-recorded.json')]);

  it('sends a lesson style in speech_metadata.style on the Interactions API', async () => {
    const f = interactions();
    const r = await adapter(f).synthesize(req({}, { text: LESSON, lessonStyle: STYLE }));
    expect(r.ok).toBe(true);
    expect(f.calls[0]!.url).toBe(GEMINI_INTERACTIONS_URL);
    expect(JSON.parse(f.calls[0]!.init.body!)).toEqual(fixture('request-tola-lesson.json'));
  });

  it('never puts style text in the transcript', async () => {
    for (const style of [STYLE, 'Pronounce every tone exactly as marked.']) {
      const f = interactions();
      await adapter(f).synthesize(req({}, { text: LESSON, lessonStyle: style }));
      const texts = transcripts(f.calls[0]!.init.body!);
      expect(texts).toEqual([LESSON]);
      for (const t of texts) expect(t).not.toContain(style);
    }
  });

  it('without a lesson style, keeps AI Studio’s generateContent request', async () => {
    const f = ok();
    await adapter(f).synthesize(req({}, { text: LESSON }));
    expect(f.calls[0]!.url).toBe(geminiGenerateContentUrl('gemini-3.8-flash-tts'));
    expect(transcripts(f.calls[0]!.init.body!)).toEqual([LESSON]);
  });

  it('parses the recorded Interactions response and costs it from its usage', async () => {
    const r = await adapter(interactions()).synthesize(
      req({}, { text: LESSON, lessonStyle: STYLE }),
    );
    if (!r.ok) throw new Error(r.error);
    expect(Buffer.from(r.value.audio.subarray(0, 4)).toString()).toBe('RIFF');
    // 4 input and 21 audio tokens (recorded 2026-12-05) at Dec 2026 prices.
    expect(r.provenance.costUsd).toBeCloseTo((4 * 0.5 + 21 * 9) / 1e6, 12);
  });

  it.each([
    [
      'a speech language code (the Interactions API documents none)',
      { speechLanguageCode: 'yo-NG' },
    ],
    ['a temperature other than 1 (not verified on the Interactions API)', { temperature: 0.5 }],
  ])('refuses a lesson style with %s before any call', async (_n, over) => {
    const f = interactions();
    const r = await adapter(f).synthesize(req(over, { text: LESSON, lessonStyle: STYLE }));
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_SETTING' });
    expect(f.calls).toHaveLength(0);
  });

  it('sends speechConfig.languageCode only when tts.json sets one', async () => {
    const f = ok();
    await adapter(f).synthesize(req({ speechLanguageCode: 'yo-NG' }));
    expect(JSON.parse(f.calls[0]!.init.body!).generationConfig.speechConfig).toEqual({
      voiceConfig: { voice: 'voice_hnw6tcazuaqa' },
      languageCode: 'yo-NG',
    });
  });

  // The API accepted yo-NG in the T301 experiment (2026-12-26); a refusal is still reported.
  it('a language code the API refuses comes back as PROVIDER_ERROR with HTTP 400', async () => {
    const f = stubFetch([400, fixture('error-400.json')]);
    const r = await adapter(f).synthesize(req({ speechLanguageCode: 'yo-NG' }));
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(!r.ok && r.detail).toMatch(/^HTTP 400: /);
    expect(f.calls).toHaveLength(1);
  });

  it('passes an error response’s status and body to onErrorResponse (for recording)', async () => {
    const f = stubFetch([400, fixture('error-400.json')]);
    const seen: [number, string][] = [];
    const time = fakeTime();
    const a = createGoogleTts({
      env: LIVE,
      fetchFn: f.fn,
      pricing,
      now: DEC_2026,
      clock: time.clock,
      sleep: time.sleep,
      onErrorResponse: (status, body) => seen.push([status, body]),
    });
    await a.synthesize(req());
    expect(seen).toEqual([[400, JSON.stringify(fixture('error-400.json'))]]);
  });

  it('parses the recorded T301 response whose inline style was spoken, and costs it', async () => {
    const r = await adapter(ok('response-lesson-recorded.json')).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    // 41 input and 331 audio tokens at Dec 2026 prices. 331 tokens is about 13 s for a 2 s carrier
    // clip: the style sent inline in the transcript was read aloud (T301).
    expect(r.provenance.costUsd).toBeCloseTo((41 * 0.5 + 331 * 9) / 1e6, 12);
  });

  it('the estimate counts the lesson style', () => {
    const a = adapter(ok());
    expect(
      a.estimateCostUsd({ text: TEXT, voice: TOLA, lessonStyle: 'x'.repeat(400) }),
    ).toBeGreaterThan(a.estimateCostUsd({ text: TEXT, voice: TOLA }));
  });

  it('never puts the key anywhere but the header', async () => {
    const f = ok();
    await adapter(f).synthesize(req());
    expect(f.calls[0]!.url).not.toContain('test-key-not-real');
    expect(f.calls[0]!.init.body).not.toContain('test-key-not-real');
  });
});

describe('Google TTS adapter (T245): the response', () => {
  it('wraps 16-bit PCM in a 24 kHz mono WAV master', async () => {
    const r = await adapter(ok()).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    const b = Buffer.from(r.value.audio);
    expect(b.subarray(0, 4).toString()).toBe('RIFF');
    expect(b.subarray(8, 12).toString()).toBe('WAVE');
    expect(b.readUInt16LE(22)).toBe(1); // mono
    expect(b.readUInt32LE(24)).toBe(24000);
    expect(b.readUInt16LE(34)).toBe(16);
    expect(b.readUInt32LE(40)).toBe(24000 * 0.4 * 2);
    expect(r.value.mimeType).toBe('audio/wav');
    expect(r.value.sampleRateHz).toBe(24000);
    expect(r.value.characters).toBe([...TEXT].length);
  });

  it('accepts a WAV as it is', async () => {
    const r = await adapter(ok('response-wav.json')).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.value.audio.length).toBe(44 + 24000 * 0.4 * 2);
  });

  it('records provenance with the cost from usageMetadata (Dec 2026 prices)', async () => {
    const r = await adapter(ok()).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.provenance).toMatchObject({
      provider: 'google',
      model: 'gemini-3.8-flash-tts',
      requestId: 'fixture-response-0001',
      timestamp: '2026-12-10T10:00:00Z',
    });
    expect(r.provenance.costUsd).toBeCloseTo(20 * 0.5e-6 + 10 * 9e-6, 12);
  });

  it('uses the 2027 prices for a call made in 2027', async () => {
    const r = await adapter(ok(), LIVE, JAN_2027).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.provenance.costUsd).toBeCloseTo(20 * 1e-6 + 10 * 18e-6, 12);
  });

  it('without usage, costs the audio by its length (25 tokens a second) and the input by bytes', async () => {
    const r = await adapter(ok('response-no-usage.json')).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    const inputBytes = Buffer.byteLength(TEXT, 'utf8');
    expect(r.provenance.costUsd).toBeCloseTo(inputBytes * 0.5e-6 + 0.4 * 25 * 9e-6, 12);
  });

  it('the estimate before a call is at least the real cost', async () => {
    const tts = adapter(ok('response-no-usage.json'));
    const estimate = tts.estimateCostUsd({ text: TEXT, voice: TOLA });
    const r = await tts.synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(estimate).toBeGreaterThanOrEqual(r.provenance.costUsd);
    expect(estimate).toBeLessThan(0.01);
  });

  it('passes each successful response body to onResponse', async () => {
    const seen: unknown[] = [];
    const f = ok();
    const time = fakeTime();
    const tts = createGoogleTts({
      env: LIVE,
      fetchFn: f.fn,
      pricing,
      now: DEC_2026,
      clock: time.clock,
      sleep: time.sleep,
      onResponse: (b) => seen.push(b),
    });
    await tts.synthesize(req());
    expect(seen).toEqual([fixture('response-ok.json')]);
  });
});

// The first real generateContent response (2026-12-05, "ọkọ" in Tola's voice, no style), audio
// replaced by a tone in the same format. It came back as audio/wav, not raw PCM.
describe('Google TTS adapter (T245): the recorded response', () => {
  it('parses it, and costs it from its usageMetadata', async () => {
    const recorded = fixture('response-recorded.json') as {
      responseId: string;
      usageMetadata: {
        promptTokenCount: number;
        candidatesTokensDetails: { tokenCount: number }[];
      };
    };
    const r = await adapter(stubFetch([200, recorded])).synthesize(req());
    if (!r.ok) throw new Error(r.error);
    expect(r.value.mimeType).toBe('audio/wav');
    expect(r.value.sampleRateHz).toBe(24000);
    expect(r.provenance.requestId).toBe(recorded.responseId);
    const input = recorded.usageMetadata.promptTokenCount;
    const audio = recorded.usageMetadata.candidatesTokensDetails[0]!.tokenCount;
    expect(r.provenance.costUsd).toBeCloseTo(input * 0.5e-6 + audio * 9e-6, 12);
  });
});

describe('Google TTS adapter (T245): the rate limit', () => {
  it('spaces calls to stay under the model’s requests a minute (10: 6.6 s apart)', async () => {
    const time = fakeTime(1_000_000);
    const f = ok();
    const tts = adapter(f, LIVE, DEC_2026, time);
    await tts.synthesize(req());
    await tts.synthesize(req());
    time.advance(2000);
    await tts.synthesize(req());
    expect(f.calls).toHaveLength(3);
    expect(time.waits).toEqual([6600, 4600]);
  });

  it('after HTTP 429, waits as Google asks and tries again, at most twice', async () => {
    const limited = {
      error: {
        code: 429,
        message: 'Rate limit exceeded. Please retry in 37s.',
        status: 'RESOURCE_EXHAUSTED',
      },
    };
    const time = fakeTime();
    const f = stubFetch([429, limited], [200, fixture('response-ok.json')]);
    const r = await adapter(f, LIVE, DEC_2026, time).synthesize(req());
    expect(r.ok).toBe(true);
    expect(f.calls).toHaveLength(2);
    expect(time.waits).toContain(38_000);

    const always = stubFetch([429, limited]);
    const r2 = await adapter(always, LIVE, DEC_2026, fakeTime()).synthesize(req());
    expect(r2).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(always.calls).toHaveLength(3);
  });
});

describe('Google TTS adapter (T245): refusals and errors', () => {
  it('a provider error is PROVIDER_ERROR with Google’s message as detail', async () => {
    const r = await adapter(stubFetch([400, fixture('error-400.json')])).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(!r.ok && r.detail).toContain('HTTP 400');
    expect(!r.ok && r.detail).toContain('was not found in this project');
  });

  it('a response with no audio, or audio in another format, is PROVIDER_ERROR', async () => {
    expect(await adapter(ok('response-text-only.json')).synthesize(req())).toMatchObject({
      ok: false,
      error: 'PROVIDER_ERROR',
    });
    const mp3 = structuredClone(fixture('response-ok.json')) as {
      candidates: { content: { parts: { inlineData: { mimeType: string } }[] } }[];
    };
    mp3.candidates[0]!.content.parts[0]!.inlineData.mimeType = 'audio/mp3';
    expect(await adapter(stubFetch([200, mp3])).synthesize(req())).toMatchObject({
      ok: false,
      error: 'PROVIDER_ERROR',
    });
  });

  it('a missing key is refused before any call', async () => {
    const f = ok();
    const r = await adapter(f, { AI_LIVE: '1' }).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'PROVIDER_ERROR' });
    expect(!r.ok && r.detail).toContain('GEMINI_API_KEY');
    expect(f.calls).toHaveLength(0);
  });

  it('refuses phoneme input before any call', async () => {
    const f = ok();
    const r = await adapter(f).synthesize(
      req({}, { speechInput: { kind: 'phonemes', format: 'ipa', value: 'ɔ̄kɔ̄' } }),
    );
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_INPUT' });
    expect(f.calls).toHaveLength(0);
  });

  it.each([
    ['a style (kept in tts.json for future use; none is sent)', { style: 'Speak slowly.' }],
    ['a speaking rate', { speakingRate: 0.9 }],
    ['a pitch', { pitch: 1 }],
    ['an unknown provider setting', { providerSettings: { topK: 3 } }],
    [
      'temperature as a provider setting (it is in pronunciation now)',
      { providerSettings: { temperature: 1 } },
    ],
    ['a temperature out of range', { temperature: 3 }],
    ['an empty speech language code', { speechLanguageCode: '' }],
    ['a model with no price', { model: 'gemini-9-tts' }],
  ])('refuses %s before any call (UNSUPPORTED_SETTING)', async (_n, over) => {
    const f = ok();
    const r = await adapter(f).synthesize(req(over));
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_SETTING' });
    expect(f.calls).toHaveLength(0);
  });

  it('refuses a call dated before the first listed price', async () => {
    const f = ok();
    const r = await adapter(f, LIVE, () => new Date('2026-06-01T00:00:00Z')).synthesize(req());
    expect(r).toMatchObject({ ok: false, error: 'UNSUPPORTED_SETTING' });
    expect(f.calls).toHaveLength(0);
  });

  it('the network guard refuses any live call when AI_LIVE is not 1, even with a key', async () => {
    const f = ok();
    for (const AI_LIVE of [undefined, '0']) {
      await expect(
        adapter(f, { AI_LIVE, GEMINI_API_KEY: 'k' }).synthesize(req()),
      ).rejects.toBeInstanceOf(LiveCallRefused);
    }
    expect(f.calls).toHaveLength(0);
  });
});
