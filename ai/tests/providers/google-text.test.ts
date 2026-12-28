// R-12 (T134): the Google text adapter on the Gemini API's generateContent (decided 2026-12-26).
// Stubbed fetch only: no live call. The response bodies follow the generateContent reference
// (candidates[].content.parts[].text, usageMetadata); replace them with a recorded response after
// the first approved live run.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LiveCallRefused, type FetchInit, type FetchResponse } from '../../src/network-guard.ts';
import { geminiGenerateContentUrl } from '../../src/providers/google/tts.ts';
import {
  createGoogleText,
  GoogleTextError,
  type TextModelPricing,
} from '../../src/providers/google/text.ts';

const pricing = (
  JSON.parse(
    readFileSync(path.join(import.meta.dirname, '../../config/text-providers.json'), 'utf8'),
  ).google as { models: Record<string, TextModelPricing> }
).models;

const LIVE = { AI_LIVE: '1', GEMINI_API_KEY: 'test-key-not-real' };
const DEC = () => new Date('2026-12-27T10:00:00Z');
const JAN = () => new Date('2027-01-02T10:00:00Z');
const FLASH = 'gemini-3.8-flash';
const NEON = 'gemini-4-neon';
const REQ = { task: 'draft.item', model: FLASH, prompt: 'Draft Ẹ káàárọ̀.', languageCode: 'yo' };

const response = (over: Record<string, unknown> = {}) => ({
  responseId: 'resp-1',
  candidates: [
    {
      finishReason: 'STOP',
      content: {
        role: 'model',
        parts: [{ text: 'thinking…', thought: true }, { text: '{"items":' }, { text: '[]}' }],
      },
    },
  ],
  usageMetadata: {
    promptTokenCount: 1000,
    candidatesTokenCount: 200,
    thoughtsTokenCount: 800,
  },
  ...over,
});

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

function fakeTime() {
  let t = 0;
  const waits: number[] = [];
  return {
    clock: () => t,
    sleep: async (ms: number) => {
      waits.push(ms);
      t += ms;
    },
    waits,
  };
}

const make = (fetch: ReturnType<typeof stubFetch>, over: Record<string, unknown> = {}) => {
  const time = fakeTime();
  return {
    time,
    p: createGoogleText({
      env: LIVE,
      fetchFn: fetch.fn,
      pricing,
      now: DEC,
      clock: time.clock,
      sleep: time.sleep,
      ...over,
    }),
  };
};

describe('Google text adapter: config', () => {
  it('prices both R-12 candidates, with the 3.8 Flash change on 2027-01-01', () => {
    expect(pricing[FLASH]!.prices).toEqual([
      { from: '2026-12-26', inputUsdPerMTok: 0.75, outputUsdPerMTok: 3.75 },
      { from: '2027-01-01', inputUsdPerMTok: 1.5, outputUsdPerMTok: 7.5 },
    ]);
    expect(pricing[NEON]!.prices).toEqual([
      { from: '2026-12-26', inputUsdPerMTok: 3, outputUsdPerMTok: 15 },
    ]);
    for (const m of [FLASH, NEON]) expect(pricing[m]!.requestsPerMinute).toBe(10);
  });
});

describe('Google text adapter: the request', () => {
  it('posts the prompt to generateContent, asks for JSON and bounds the output', async () => {
    const f = stubFetch([200, response()]);
    const { p } = make(f);
    await p.complete(REQ);
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.url).toBe(geminiGenerateContentUrl(FLASH));
    const init = f.calls[0]!.init;
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'x-goog-api-key': 'test-key-not-real',
    });
    expect(JSON.parse(String(init.body))).toEqual({
      contents: [{ role: 'user', parts: [{ text: REQ.prompt }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 16384 },
    });
    // The key is never in the URL.
    expect(f.calls[0]!.url).not.toContain('test-key');
  });

  it('sends the thinking level the model’s configuration sets, and only then', async () => {
    const f = stubFetch([200, response()]);
    await make(f).p.complete({ ...REQ, model: NEON });
    expect(JSON.parse(String(f.calls[0]!.init.body)).generationConfig).toEqual({
      responseMimeType: 'application/json',
      maxOutputTokens: 16384,
      thinkingConfig: { thinkingLevel: 'MEDIUM' },
    });
  });

  it('refuses without AI_LIVE, before fetch', async () => {
    const f = stubFetch([200, response()]);
    const { p } = make(f, { env: { GEMINI_API_KEY: 'k' } });
    await expect(p.complete(REQ)).rejects.toBeInstanceOf(LiveCallRefused);
    expect(f.calls).toHaveLength(0);
  });

  it('refuses without a key, or for a model with no price', async () => {
    const f = stubFetch([200, response()]);
    await expect(make(f, { env: { AI_LIVE: '1' } }).p.complete(REQ)).rejects.toBeInstanceOf(
      GoogleTextError,
    );
    await expect(make(f).p.complete({ ...REQ, model: 'gemini-x' })).rejects.toThrow(/no price/);
    expect(make(f).p.estimateCostUsd({ model: 'gemini-x', prompt: 'x' })).toBe(Infinity);
    const early = make(f, { now: () => new Date('2026-12-01T00:00:00Z') }).p;
    expect(early.estimateCostUsd({ model: FLASH, prompt: 'x' })).toBe(Infinity);
    expect(f.calls).toHaveLength(0);
  });
});

describe('Google text adapter: the response and its cost', () => {
  it('returns the answer text without thought parts, and charges thinking as output', async () => {
    const { p } = make(stubFetch([200, response()]));
    const r = await p.complete(REQ);
    expect(r.text).toBe('{"items":[]}');
    expect(r.requestId).toBe('resp-1');
    // 1000 × $0.75 + (200 + 800) × $3.75, per million.
    expect(r.costUsd).toBeCloseTo((1000 * 0.75 + 1000 * 3.75) / 1e6, 10);
  });

  it('uses the price in force: Neon, and 3.8 Flash after 2027-01-01', async () => {
    const neon = await make(stubFetch([200, response()])).p.complete({ ...REQ, model: NEON });
    expect(neon.costUsd).toBeCloseTo((1000 * 3 + 1000 * 15) / 1e6, 10);
    const jan = await make(stubFetch([200, response()]), { now: JAN }).p.complete(REQ);
    expect(jan.costUsd).toBeCloseTo((1000 * 1.5 + 1000 * 7.5) / 1e6, 10);
  });

  it('estimates an upper bound: a token per UTF-8 byte plus 64, and the full output allowance', () => {
    const { p } = make(stubFetch([200, response()]));
    const bytes = new TextEncoder().encode(REQ.prompt).length;
    expect(p.estimateCostUsd(REQ)).toBeCloseTo(((bytes + 64) * 0.75 + 16384 * 3.75) / 1e6, 10);
    expect(p.estimateCostUsd({ ...REQ, model: NEON })).toBeCloseTo(
      ((bytes + 64) * 3 + 16384 * 15) / 1e6,
      10,
    );
  });

  it('returns a billed response even when cut off, so its cost is logged', async () => {
    const cut = response({
      candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"items":[' }] } }],
    });
    const r = await make(stubFetch([200, cut])).p.complete(REQ);
    expect(r.text).toBe('{"items":[');
    expect(r.truncated).toBe(true);
    expect(r.costUsd).toBeGreaterThan(0);
  });

  it('charges the upper bound when usage is missing', async () => {
    const { p } = make(stubFetch([200, response({ usageMetadata: undefined })]));
    const r = await p.complete(REQ);
    expect(r.costUsd).toBeCloseTo(p.estimateCostUsd(REQ), 10);
  });

  it('throws on an HTTP error (nothing billed), with Google’s message', async () => {
    const f = stubFetch([400, { error: { message: 'bad request' } }]);
    await expect(make(f).p.complete(REQ)).rejects.toThrow('HTTP 400: bad request');
  });
});

describe('Google text adapter: pacing', () => {
  it('spaces calls to one model 10% wider than 60 s ÷ its requests a minute', async () => {
    const { p, time } = make(stubFetch([200, response()]));
    await p.complete(REQ);
    await p.complete(REQ);
    await p.complete({ ...REQ, model: NEON });
    expect(time.waits).toEqual([6600]);
  });

  it('retries an HTTP 429 after the wait Google asks for, at most twice', async () => {
    const limited = { error: { message: 'Quota exceeded. Please retry in 12.5s.' } };
    const f = stubFetch([429, limited], [200, response()]);
    const { p, time } = make(f);
    const r = await p.complete(REQ);
    expect(r.text).toBe('{"items":[]}');
    expect(time.waits).toContain(14000);
    const always = stubFetch([429, limited]);
    await expect(make(always).p.complete(REQ)).rejects.toThrow('HTTP 429');
    expect(always.calls).toHaveLength(3);
  });
});
