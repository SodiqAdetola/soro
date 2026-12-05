// `soro tts smoke` (T245 follow-up, approved by the maintainer 2026-12-05): a one-off listening check
// of a language's voices. Every word in every voice, plus an optional reference script per voice,
// through the generation cache and the tts.synthesize budget, written outside this public
// repository. Recorded fixtures and a stubbed Google endpoint only: no network, no paid call.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createFixtureTts, createGoogleTts, type FetchLike } from '@soro/ai';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { ttsSmokeCommand, type TtsSmokeDeps } from '../src/commands/tts-smoke.ts';
import { loadTtsPricing } from '../src/lib/ai.ts';
import { budgetsFor, tempRepo } from './helpers/ai.ts';

const repoRoot = path.resolve(import.meta.dirname, '../..');
const okResponse = readFileSync(
  path.join(repoRoot, 'ai/tests/fixtures/google-tts/response-ok.json'),
  'utf8',
);
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup(opts: { google?: 'fixture' | 'stub'; budgetUsd?: number } = {}) {
  const root = tempRepo({
    budgets:
      opts.budgetUsd === undefined
        ? budgetsFor('tts.synthesize')
        : { limits: [{ task: 'tts.synthesize', period: 'month', limitUsd: opts.budgetUsd }] },
  });
  if (opts.google === 'stub') {
    const f = path.join(root, 'content/languages/zz-synthetic/tts.json');
    writeFileSync(
      f,
      JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), model: 'gemini-3.8-flash-tts' }),
    );
  }
  const out = mkdtempSync(path.join(tmpdir(), 'soro-smoke-'));
  const refs = mkdtempSync(path.join(tmpdir(), 'soro-refs-'));
  const fixture = createFixtureTts('google');
  const fetches: string[] = [];
  const stubFetch: FetchLike = async (url) => {
    fetches.push(url);
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(okResponse),
      text: async () => okResponse,
      arrayBuffer: async () => new ArrayBuffer(0),
    };
  };
  const deps: TtsSmokeDeps = {
    providers: (ctx, hooks) =>
      opts.google === 'stub'
        ? {
            google: createGoogleTts({
              env: { AI_LIVE: '1', GEMINI_API_KEY: 'k' },
              fetchFn: stubFetch,
              pricing: loadTtsPricing(ctx).google,
              now: () => new Date('2026-12-05T12:00:00Z'),
              sleep: async () => {},
              ...hooks,
            }),
          }
        : { google: fixture },
    now: () => new Date('2026-12-05T12:00:00Z'),
  };
  const env = {
    SORO_COST_LOG: path.join(root, 'cost.jsonl'),
    SORO_AUDIO_CACHE: path.join(root, 'clips'),
  };
  const lines: string[] = [];
  const io: Io = { out: (s) => lines.push(s), err: () => {} };
  const run = (args: string[]) =>
    main(
      ['tts', 'smoke', '--language', 'zz-synthetic', ...args, '--json'],
      { repoRoot: root, env, homeDir: root },
      io,
      [ttsSmokeCommand(deps)],
    );
  const result = () => JSON.parse(lines.at(-1)!) as { ok: boolean; data?: Json; errors: Json[] };
  return { root, out, refs, fixture, fetches, run, result };
}

describe('soro tts smoke', () => {
  it('speaks every word in every voice, and a reference script per voice', async () => {
    const s = setup();
    const code = await s.run([
      '--words',
      'ab,ac',
      '--reference',
      'ab ac, well done',
      '--out',
      s.out,
      '--reference-dir',
      s.refs,
    ]);
    expect(code).toBe(0);
    // Two voices in zz-synthetic's tts.json: 2 words × 2 voices + 2 references.
    expect(s.fixture.calls).toHaveLength(6);
    expect(s.fixture.calls.map((c) => c.voice.voiceId)).toEqual([
      'zz-voice-a',
      'zz-voice-a',
      'zz-voice-a',
      'zz-voice-b',
      'zz-voice-b',
      'zz-voice-b',
    ]);
    for (const key of ['zz-a', 'zz-b']) {
      expect(existsSync(path.join(s.out, key, '01-ab.wav'))).toBe(true);
      expect(existsSync(path.join(s.out, key, '02-ac.wav'))).toBe(true);
      expect(existsSync(path.join(s.refs, key, 'reference.wav'))).toBe(true);
    }
    const data = s.result().data!;
    expect(data.clips).toHaveLength(6);
    expect(data.totalCostUsd).toBe(0);
    // Every call is in the cost log.
    const log = readFileSync(path.join(s.root, 'cost.jsonl'), 'utf8').trim().split('\n');
    expect(log).toHaveLength(6);
    expect(JSON.parse(log[0]!)).toMatchObject({ task: 'tts.synthesize', provider: 'google' });
  });

  it('a second run reuses every clip from the cache: no calls, no cost', async () => {
    const s = setup();
    const args = ['--words', 'ab', '--out', s.out];
    await s.run(args);
    expect(s.fixture.calls).toHaveLength(2);
    expect(await s.run(args)).toBe(0);
    expect(s.fixture.calls).toHaveLength(2);
    expect(s.result().data!.clips.every((c: Json) => c.reused)).toBe(true);
  });

  it('refuses to write provider audio inside this public repository', async () => {
    const s = setup();
    expect(await s.run(['--words', 'ab', '--out', path.join(s.root, 'tmp-clips')])).toBe(1);
    expect(s.result().errors[0]!.code).toBe('PUBLIC_REPOSITORY');
    expect(
      await s.run(['--words', 'ab', '--out', s.out, '--reference', 'x', '--reference-dir', s.root]),
    ).toBe(1);
    expect(s.fixture.calls).toHaveLength(0);
  });

  it('stops before a call the budget would not allow', async () => {
    const s = setup({ google: 'stub', budgetUsd: 0.0000001 });
    expect(await s.run(['--words', 'ab', '--out', s.out])).toBe(1);
    expect(s.result().errors[0]!.code).toBe('BUDGET_EXCEEDED');
    expect(s.fetches).toHaveLength(0);
  });

  it('logs each response’s usage, and records one as a fixture with the audio replaced', async () => {
    const s = setup({ google: 'stub' });
    const fixtureFile = path.join(s.out, 'recorded.json');
    expect(await s.run(['--words', 'ab', '--out', s.out, '--record-fixture', fixtureFile])).toBe(0);
    expect(s.fetches).toHaveLength(2);
    const data = s.result().data!;
    // 20 input tokens at $0.50/M + 10 audio tokens at $9.00/M, twice.
    expect(data.totalCostUsd).toBeCloseTo(2 * (20 * 0.5e-6 + 10 * 9e-6), 12);
    const responses = readFileSync(path.join(s.out, 'responses.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    expect(responses).toHaveLength(2);
    expect(responses[0].response.usageMetadata.promptTokenCount).toBe(20);
    expect(JSON.stringify(responses)).toContain('base64 characters omitted'); // no audio in the log
    const recorded = JSON.parse(readFileSync(fixtureFile, 'utf8'));
    const original = JSON.parse(okResponse);
    expect(recorded.usageMetadata).toEqual(original.usageMetadata);
    expect(recorded.responseId).toBe(original.responseId);
    const audio = recorded.candidates[0].content.parts[0].inlineData;
    expect(audio.mimeType).toBe('audio/L16;codec=pcm;rate=24000');
    // Replaced by a tone in the same format: 0.4 s of raw 16-bit PCM at 24 kHz.
    expect(Buffer.from(audio.data, 'base64').length).toBe(24000 * 0.4 * 2);
    expect(recorded.$comment).toMatch(/replaced/);
  });

  it('reads the reference script from a file exactly, "!" included', async () => {
    const s = setup();
    const file = path.join(s.out, 'script.txt');
    writeFileSync(file, 'Hello! ab. Well done!\n');
    expect(
      await s.run([
        '--words',
        'ab',
        '--out',
        s.out,
        '--reference-file',
        file,
        '--reference-dir',
        s.refs,
      ]),
    ).toBe(0);
    expect(s.fixture.calls.filter((c) => c.text.startsWith('Hello')).map((c) => c.text)).toEqual([
      'Hello! ab. Well done!',
      'Hello! ab. Well done!',
    ]);
  });

  it('needs --words and --out', async () => {
    const s = setup();
    expect(await s.run(['--out', s.out])).toBe(2);
    expect(await s.run(['--words', 'ab'])).toBe(2);
  });
});
