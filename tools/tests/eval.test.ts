// T134–T136: the eval harnesses and `soro eval run|score`, on recorded fixtures only (no network,
// no cost). The text suite is the synthetic language's (Principle I: no language in code).
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { evalCommands, type EvalDeps } from '../src/commands/eval.ts';
import { applySuggestions, markErrors } from '../src/eval-harness/text.ts';
import {
  parseRatings,
  prepareBlind,
  scoreBlind,
  type TtsTestSet,
} from '../src/eval-harness/tts-blind.ts';
import { createFixtureTextProvider } from '@soro/ai';
import { repoRoot } from './helpers/bundle.ts';
import { captureIo } from './helpers/fake-backend.ts';

const A = 'בָּכ';
const profile = JSON.parse(
  readFileSync(path.join(repoRoot, 'content/languages/zz-synthetic/profile.json'), 'utf8'),
);
const NOW = new Date('2026-11-30T12:00:00Z');
/** The synthetic profile segments by character; the unit tests use words. */
const spaced = { ...profile, segmentation: 'space' };

function setup(env: Record<string, string> = {}, live: EvalDeps['liveProviders'] = () => ({})) {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-eval-'));
  for (const d of ['ai/config', 'ai/prompts', 'content/languages', 'evals/text', 'evals/tts']) {
    cpSync(path.join(repoRoot, d), path.join(root, d), { recursive: true });
  }
  const ctx = {
    repoRoot: root,
    env: { SORO_COST_LOG: path.join(root, 'cost.jsonl'), ...env },
    homeDir: root,
  };
  const deps: EvalDeps = { liveProviders: live, now: () => NOW };
  const cap = captureIo();
  const run = (args: string[]) => main([...args, '--json'], ctx, cap.io, evalCommands(deps));
  return { root, ctx, run, ...cap };
}

describe('mark scoring', () => {
  it('applies a check’s suggestions word by word', () => {
    expect(
      applySuggestions('בכ בכ', { words: [{ index: 1, ok: false, suggestion: A }] }, spaced),
    ).toBe(`בכ ${A}`.normalize('NFC'));
  });

  it('counts wrong words per dimension, by the engine grader', () => {
    expect(markErrors(`${A} ${A}`, `${A} ${A}`, spaced)).toEqual({
      words: 2,
      comparedWords: 2,
      wrongWordsByDimension: { quantity: 0, glow: 0 },
      missingWords: [],
      extraWords: [],
      missingPlaceholders: [],
      exact: true,
    });
    const m = markErrors(`${A} בָכ`, `${A} ${A}`, profile);
    expect(m.wrongWordsByDimension).toEqual({ quantity: 0, glow: 1 });
    expect(m.exact).toBe(false);
  });

  it('reports a missing or extra word on its own, not as wrong marks (2026-12-26)', () => {
    const m = markErrors(A, `${A} ${A}`, spaced);
    expect(m).toMatchObject({
      words: 2,
      comparedWords: 1,
      wrongWordsByDimension: { quantity: 0, glow: 0 },
      missingWords: [A],
      extraWords: [],
      exact: false,
    });
    expect(markErrors(`${A} ${A}`, A, spaced)).toMatchObject({ extraWords: [A], exact: false });
  });

  it('on Yoruba: a dropped word or placeholder is not a tone or underdot error (R-12 run)', () => {
    const yo = JSON.parse(
      readFileSync(path.join(repoRoot, 'content/languages/yo/profile.json'), 'utf8'),
    );
    const none = { tone: 0, underdot: 0 };
    expect(markErrors('Ǹlẹ́', 'Ǹlẹ́ o', yo)).toMatchObject({
      comparedWords: 1,
      wrongWordsByDimension: none,
      missingWords: ['o'],
      missingPlaceholders: [],
      exact: false,
    });
    expect(markErrors('Orúkọ mi ni', 'Orúkọ mi ni …', yo)).toMatchObject({
      words: 3,
      comparedWords: 3,
      wrongWordsByDimension: none,
      missingWords: [],
      missingPlaceholders: ['…'],
      exact: false,
    });
    expect(markErrors('Orúkọ mi ni …', 'Orúkọ mi ni …', yo).exact).toBe(true);
    // Wrong marks are still caught, word by word, after a missing word.
    expect(markErrors('ẹ kaaaro', 'Ẹ káàárọ̀ mà', yo)).toMatchObject({
      comparedWords: 2,
      wrongWordsByDimension: { tone: 1, underdot: 1 },
      missingWords: ['mà'],
    });
  });
});

describe('soro eval run <text suite>', () => {
  it('replays recorded responses and reports validity, mark accuracy per dimension and cost', async () => {
    const s = setup();
    const code = await s.run([
      'eval',
      'run',
      'synthetic-text-drafting',
      '--fixtures',
      path.join(repoRoot, 'evals/text/zz-synthetic/recordings.json'),
      '--out',
      path.join(s.root, 'out'),
    ]);
    expect(code).toBe(0);
    const data = s.last().data;
    expect(data.live).toBe(false);
    const tasks = data.summary[0].tasks;
    expect(tasks['check.toneDiacritics']).toMatchObject({
      items: 2,
      validOutputRate: 1,
      markAccuracy: { quantity: 1, glow: 0.75 },
      exactMatchRate: 0.5,
      costUsd: 0.002,
      costPer100Usd: 0.1,
    });
    // Drafting by item and sentence (T259), each with its latest prompt version's schema.
    expect(tasks['draft.item']).toMatchObject({ items: 1, validOutputRate: 1 });
    expect(tasks['draft.sentence']).toMatchObject({ items: 1, validOutputRate: 1 });
    expect(tasks['draft.alternatives']).toMatchObject({ items: 1, validOutputRate: 1 });
    const sheet = readFileSync(data.ratingSheet, 'utf8');
    expect(sheet.split('\n')[0]).toBe('evalId,candidate,task,output,rating');
    expect(sheet).toContain('draft-1,fixture-a,draft.sentence');
  });

  it('adds grammaticality from a filled rating sheet', async () => {
    const s = setup();
    const ratings = path.join(s.root, 'ratings.csv');
    writeFileSync(
      ratings,
      'evalId,candidate,task,output,rating\ndraft-1,fixture-a,draft.sentence,"{}",4\n',
    );
    await s.run([
      'eval',
      'run',
      'synthetic-text-drafting',
      '--fixtures',
      path.join(repoRoot, 'evals/text/zz-synthetic/recordings.json'),
      '--ratings',
      ratings,
      '--out',
      path.join(s.root, 'out'),
    ]);
    expect(s.last().data.summary[0].tasks['draft.sentence'].grammaticality).toEqual({
      meanRating: 4,
      rated: 1,
    });
  });

  it('a live run requires AI_LIVE=1', async () => {
    const s = setup();
    expect(await s.run(['eval', 'run', 'synthetic-text-drafting'])).toBe(1);
    expect(s.last().errors[0].code).toBe('AI_LIVE_REQUIRED');
  });

  it('a live run stops before any call when a candidate has no adapter', async () => {
    const s = setup({ AI_LIVE: '1' });
    expect(await s.run(['eval', 'run', 'synthetic-text-drafting'])).toBe(1);
    expect(s.last().errors[0].code).toBe('NO_ADAPTER');
  });

  it('a suite with no candidates does not run, nor an unknown suite', async () => {
    const s = setup({ AI_LIVE: '1' });
    const suite = read(path.join(s.root, 'evals/text/zz-synthetic/suite.json'));
    mkdirSync(path.join(s.root, 'evals/text/empty'));
    writeFileSync(
      path.join(s.root, 'evals/text/empty/suite.json'),
      JSON.stringify({ ...suite, suiteId: 'empty-suite', candidates: [] }),
    );
    expect(await s.run(['eval', 'run', 'empty-suite'])).toBe(1);
    expect(s.last().errors[0].code).toBe('NO_CANDIDATES');
    expect(await s.run(['eval', 'run', 'no-such-suite'])).toBe(1);
    expect(s.last().errors[0].code).toBe('SUITE_NOT_FOUND');
  });

  it('routes Yoruba drafting to gemini-4-neon (R-12 decision, rev-yo-01, 2026-12-26)', () => {
    const r = read(path.join(repoRoot, 'content/languages/yo/ai-routing.json'));
    const neon = { provider: 'google', model: 'gemini-4-neon' };
    expect(r.tasks).toEqual({
      'draft.item': neon,
      'draft.sentence': neon,
      'draft.alternatives': neon,
      // The language check measured in Shadow Mode (2026-12-29): the cheaper model.
      'check.toneDiacritics': { provider: 'google', model: 'gemini-3.8-flash' },
    });
  });

  it('the Yoruba suite compares the two Google candidates on a private set (R-12, 2026-12-26)', () => {
    const suite = read(path.join(repoRoot, 'evals/text/yo/suite.json'));
    expect(suite.evalSet).toBe('private:evals/text/yo/eval-set.json');
    expect(suite.candidates.map((c: { model: string }) => c.model)).toEqual([
      'gemini-3.8-flash',
      'gemini-4-neon',
    ]);
    expect(suite.promptVersions).toEqual({ 'draft.sentence': '2', 'check.toneDiacritics': '1' });
    expect(suite.maxRunUsd).toBe(1);
  });
});

// --- Private eval sets, scoring against expected answers, the run stop (R-12, 2026-12-26) ---

const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));

/** The synthetic suite moved to a private repository, with expected answers added. */
function privateSetup(
  env: Record<string, string> = {},
  live?: EvalDeps['liveProviders'],
  verifiedBy = ['fixture-reviewer'],
) {
  const s = setup(env, live);
  const priv = mkdtempSync(path.join(tmpdir(), 'soro-content-'));
  mkdirSync(path.join(priv, 'content/courses'), { recursive: true });
  mkdirSync(path.join(priv, 'evals/text/zz'), { recursive: true });
  const set = read(path.join(repoRoot, 'evals/text/zz-synthetic/eval-set.json'));
  for (const i of set.items) {
    if (i.task === 'draft.item') i.expected = { forms: { 'li.a': A, 'li.z': A } };
    if (i.task === 'draft.alternatives') i.expected = { alternatives: ['Test word A!', 'other'] };
  }
  set.verifiedBy = verifiedBy;
  writeFileSync(path.join(priv, 'evals/text/zz/eval-set.json'), JSON.stringify(set));
  const suiteFile = path.join(s.root, 'evals/text/zz-synthetic/suite.json');
  writeFileSync(
    suiteFile,
    JSON.stringify({ ...read(suiteFile), evalSet: 'private:evals/text/zz/eval-set.json' }),
  );
  const fixtures = path.join(repoRoot, 'evals/text/zz-synthetic/recordings.json');
  const courses = path.join(priv, 'content/courses');
  return { ...s, priv, fixtures, courses };
}

describe('soro eval run: private sets, expected answers and the run stop', () => {
  it('reads a private set from the content repository and writes its reports there', async () => {
    const s = privateSetup();
    expect(await s.run(['eval', 'run', 'synthetic-text-drafting', '--fixtures', s.fixtures])).toBe(
      1,
    );
    expect(s.last().errors[0].code).toBe('COURSES_ROOT_REQUIRED');
    expect(
      await s.run([
        'eval',
        'run',
        'synthetic-text-drafting',
        '--fixtures',
        s.fixtures,
        '--courses',
        s.courses,
      ]),
    ).toBe(0);
    const data = s.last().data;
    const runs = path.join(s.priv, 'evals/text/zz-synthetic/runs/synthetic-text-drafting');
    expect(path.dirname(data.report)).toBe(runs);
    expect(readdirSync(runs).some((f) => f.endsWith('-comparison.md'))).toBe(true);
    // Never inside the public repository.
    expect(
      await s.run([
        'eval',
        'run',
        'synthetic-text-drafting',
        '--fixtures',
        s.fixtures,
        '--courses',
        s.courses,
        '--out',
        path.join(s.root, 'build'),
      ]),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('PUBLIC_REPOSITORY');
  });

  it('scores drafted forms against the approved ones, and finds expected alternatives', async () => {
    const s = privateSetup();
    await s.run([
      'eval',
      'run',
      'synthetic-text-drafting',
      '--fixtures',
      s.fixtures,
      '--courses',
      s.courses,
    ]);
    const data = s.last().data;
    const tasks = data.summary[0].tasks;
    // li.a is drafted exactly; li.z is missing: its word is counted missing, not wrongly marked.
    expect(tasks['draft.item']).toMatchObject({
      formMarkAccuracy: { quantity: 1, glow: 1 },
      // The synthetic profile segments by character: each form is two words.
      formWords: {
        referenceWords: 4,
        comparedWords: 2,
        missingWords: 2,
        extraWords: 0,
        missingPlaceholders: 0,
      },
      formExactRate: 0.5,
    });
    // "test word a" matches "Test word A!" ignoring case and punctuation; "other" is missed.
    expect(tasks['draft.alternatives'].expectedAlternativesRecall).toBe(0.5);
    const sheet = readFileSync(data.comparison, 'utf8');
    expect(sheet).toContain('## A. Words and phrases');
    expect(sheet).toContain('✓');
    expect(sheet).toContain('(no form)');
    expect(sheet).toContain('## C. Free sentences');
  });

  it('refuses a live run on a set no reviewer has verified', async () => {
    const s = privateSetup({ AI_LIVE: '1' }, undefined, []);
    expect(await s.run(['eval', 'run', 'synthetic-text-drafting', '--courses', s.courses])).toBe(1);
    expect(s.last().errors[0].code).toBe('EVAL_SET_UNVERIFIED');
  });

  it('stops a live run before the call that would cross --max-run-usd, and reports its cost', async () => {
    const recordings = read(path.join(repoRoot, 'evals/text/zz-synthetic/recordings.json'));
    const provider = createFixtureTextProvider(recordings);
    const s = privateSetup({ AI_LIVE: '1' }, () => ({ fixture: provider }));
    const args = ['eval', 'run', 'synthetic-text-drafting', '--courses', s.courses];
    expect(await s.run([...args, '--max-run-usd', '0'])).toBe(2);
    expect(await s.run([...args, '--max-run-usd', '0.0025'])).toBe(0);
    const data = s.last().data;
    // 0.001 × 3 spent; the fourth call is refused before it is made.
    expect(data.runCostUsd).toBe(0.003);
    expect(data.maxRunUsd).toBe(0.0025);
    expect(provider.calls).toHaveLength(3);
    const results = read(data.report).reports[0].results;
    expect(results.filter((r: { error?: string }) => r.error === 'BUDGET_EXCEEDED')).toHaveLength(
      2,
    );
  });
});

// --- The blind text-to-speech check --------------------------------------------------------

const testSet: TtsTestSet = {
  languageCode: 'zz-synthetic',
  verifiedBy: ['fixture-reviewer'],
  items: [
    { itemId: 'w1', text: A, kind: 'word', group: 'g1' },
    { itemId: 'w2', text: 'בכ', kind: 'word', group: 'g1' },
    { itemId: 's1', text: `${A} ${A}`, kind: 'sentence' },
  ],
};

function clips(root: string) {
  const dir = path.join(root, 'clips');
  for (const c of ['cand-a', 'cand-b']) {
    mkdirSync(path.join(dir, c), { recursive: true });
    for (const i of ['w1', 'w2', 's1']) writeFileSync(path.join(dir, c, `${i}.wav`), `${c}-${i}`);
  }
  writeFileSync(path.join(dir, 'cand-a', 'w1.phonemes.wav'), 'cand-a-w1-ph');
  return dir;
}

describe('the blind text-to-speech check', () => {
  it('renames and shuffles clips, and keeps the key outside the rater folder', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'soro-blind-'));
    const out = path.join(root, 'rater');
    const r = prepareBlind({
      clipsDir: clips(root),
      testSet,
      outDir: out,
      keyFile: path.join(root, 'private/key.json'),
      now: NOW,
    });
    expect(r.clips).toBe(7);
    const files = readdirSync(path.join(out, 'clips'));
    expect(files).toHaveLength(7);
    for (const f of files) expect(f).toMatch(/^[0-9a-f]{8}\.wav$/);
    expect(readdirSync(out).sort()).toEqual(['clips', 'ratings.csv']);
    const key = JSON.parse(readFileSync(path.join(root, 'private/key.json'), 'utf8'));
    const entries = Object.values(key.clips) as { candidate: string; variant: string }[];
    expect(entries.filter((e) => e.variant === 'phonemes')).toHaveLength(1);
    // Nothing in the rater's sheet names a candidate.
    expect(readFileSync(path.join(out, 'ratings.csv'), 'utf8')).not.toMatch(/cand-/);
    expect(() =>
      prepareBlind({
        clipsDir: clips(root),
        testSet,
        outDir: out,
        keyFile: path.join(out, 'key.json'),
        now: NOW,
      }),
    ).toThrow(/outside/);
  });

  it('scores per candidate, and a minimal-pair error fails however natural the voice is', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'soro-blind-'));
    const out = path.join(root, 'rater');
    const keyFile = path.join(root, 'key.json');
    prepareBlind({ clipsDir: clips(root), testSet, outDir: out, keyFile, now: NOW });
    const key = JSON.parse(readFileSync(keyFile, 'utf8'));
    const rows = Object.entries(
      key.clips as Record<string, { candidate: string; itemId: string }>,
    ).map(([clipId, k]) => {
      const badPair = k.candidate === 'cand-b' && k.itemId === 'w2';
      return `${clipId},"x",${badPair ? 0 : 1},1,${k.candidate === 'cand-b' ? 5 : 4},5,rev-zz-01`;
    });
    const ratings = parseRatings(['clipId,text,tone,vowel,nat,clar,rater', ...rows].join('\n'));
    const bar = {
      status: 'fixed' as const,
      minToneAccuracy: 0.6,
      minVowelAccuracy: 0.9,
      minNaturalness: 3.5,
      minClarity: 4,
    };
    const scores = scoreBlind({ testSet, key, ratings, bar });
    const b = scores.find((s) => s.candidate === 'cand-b')!;
    expect(b).toMatchObject({
      toneAccuracy: 0.6667,
      meanNaturalness: 5,
      minimalPairFailures: ['w2'],
      passes: false,
    });
    expect(b.reasons).toContain('minimal pair wrong (hard gate)');
    expect(scores.find((s) => s.candidate === 'cand-a' && s.variant === 'text')!.passes).toBe(true);
    expect(() =>
      scoreBlind({ testSet, key, ratings, bar: { ...bar, status: 'proposed' } }),
    ).toThrow(/not fixed/);
  });

  it('refuses an incomplete rating row', () => {
    expect(() => parseRatings('h\nabc,"x",1,,3,4,r')).toThrow(/rating/);
  });

  it('soro eval score refuses while the bar is only proposed', async () => {
    const s = setup();
    const barFile = path.join(s.root, 'evals/tts/yo/bar.json');
    const bar = JSON.parse(readFileSync(barFile, 'utf8'));
    writeFileSync(barFile, JSON.stringify({ ...bar, status: 'proposed' }));
    const code = await s.run([
      'eval',
      'score',
      'tts-blind',
      '--language',
      'yo',
      '--key',
      'k.json',
      '--ratings',
      'r.csv',
    ]);
    expect(code).toBe(1);
    expect(s.last().errors[0].code).toBe('BAR_NOT_FIXED');
  });
});
