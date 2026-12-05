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
import { repoRoot } from './helpers/bundle.ts';
import { captureIo } from './helpers/fake-backend.ts';

const A = 'בָּכ';
const profile = JSON.parse(
  readFileSync(path.join(repoRoot, 'content/languages/zz-synthetic/profile.json'), 'utf8'),
);
const NOW = new Date('2026-11-30T12:00:00Z');
/** The synthetic profile segments by character; the unit tests use words. */
const spaced = { ...profile, segmentation: 'space' };

function setup(env: Record<string, string> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-eval-'));
  for (const d of ['ai/config', 'ai/prompts', 'content/languages', 'evals/text', 'evals/tts']) {
    cpSync(path.join(repoRoot, d), path.join(root, d), { recursive: true });
  }
  const ctx = {
    repoRoot: root,
    env: { SORO_COST_LOG: path.join(root, 'cost.jsonl'), ...env },
    homeDir: root,
  };
  const deps: EvalDeps = { liveProviders: () => ({}), now: () => NOW };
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
      wrongWordsByDimension: { quantity: 0, glow: 0 },
      exact: true,
    });
    const m = markErrors(`${A} בָכ`, `${A} ${A}`, profile);
    expect(m.wrongWordsByDimension).toEqual({ quantity: 0, glow: 1 });
    expect(m.exact).toBe(false);
  });

  it('a different number of words is wrong in every dimension', () => {
    expect(markErrors(A, `${A} ${A}`, spaced).wrongWordsByDimension).toEqual({
      quantity: 2,
      glow: 2,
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

  it('a suite with no candidates or an empty set does not run', async () => {
    const s = setup({ AI_LIVE: '1' });
    expect(await s.run(['eval', 'run', 'yoruba-text-drafting'])).toBe(1);
    expect(s.last().errors[0].code).toBe('NO_CANDIDATES');
    expect(await s.run(['eval', 'run', 'no-such-suite'])).toBe(1);
    expect(s.last().errors[0].code).toBe('SUITE_NOT_FOUND');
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
