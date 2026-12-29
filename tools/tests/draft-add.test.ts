// Adding to a unit's sentences up to the plan's target (2026-12-28), on a made-up language: batches,
// what each batch is told, near-duplicates, levels of respect, a batch that fails, and the dry
// run's coverage report. The people, times of day, registers and replies are data written here, so
// a pass shows that no language is built into the code (constitution Principle I).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { designHash } from '@soro/content-schema';
import type { TextRecording } from '@soro/ai';
import { courseGenerateCommand } from '../src/commands/course-generate.ts';
import { SENTENCE_BATCH } from '../src/commands/draft.ts';
import { repoRoot } from './helpers/bundle.ts';
import { args, read, setup, wA, wD, wG, write, type Json } from './helpers/draft.ts';

const nfc = (s: string) => s.normalize('NFC');
const NAME = nfc('דן');
const add = args('draft.sentence', '--unit', 'u2');

type S = { text: string; meaning?: string; reply?: { text: string; meaning: string } };
const recording = (sentences: S[], costUsd = 0.01): TextRecording => ({
  task: 'draft.sentence',
  costUsd,
  response: JSON.stringify({
    sentences: sentences.map((s) => ({ meaning: 'test', learningItemIds: ['li.wG'], ...s })),
  }),
});
/** The course with the made-up language's conversation data, one character and a small target. */
function course(recordings: TextRecording[], rules: Json = { target: 4 }) {
  const s = setup(recordings);
  const profileFile = path.join(s.root, 'content/languages/zz-synthetic/profile.json');
  write(profileFile, {
    ...read(profileFile),
    conversation: {
      people: [
        { id: 'keeper', description: 'the lamp keeper, addressed with D', forms: [nfc(wD)] },
      ],
      timesOfDay: [{ id: 'dusk', description: 'the hour of A', forms: [nfc(wA)] }],
      registers: [
        { id: 'formal', description: 'to the lamp keeper', forms: [nfc(wD)], byName: false },
        { id: 'plain', description: 'to a friend', forms: [nfc(wA)] },
      ],
      replyRegisters: [{ description: 'the keeper answers plainly', to: 'formal', with: 'plain' }],
      replies: [{ description: 'A is answered with D', to: [nfc(wA)], with: [nfc(wD)] }],
    },
  });
  const plan = read(s.planFile) as Json;
  const names: Json = { names: [NAME] };
  plan.personalNames = {
    ...names,
    approvals: [
      {
        contentHash: designHash(names),
        approvedBy: 'rev-zz-01',
        approvedAt: '2026-12-26T00:00:00Z',
      },
    ],
  };
  plan.sentenceRules = rules;
  write(s.planFile, plan);
  return s;
}
const codes = (s: ReturnType<typeof setup>) =>
  s.result().warnings.map((w: { code: string }) => w.code);
const texts = (s: ReturnType<typeof setup>) => {
  const run = s.runFile();
  return run.sentences.map((x) => run.items.find((i) => i.itemId === x.targetItemId)!.text);
};

describe('soro draft --task draft.sentence: adding up to the target', () => {
  it('asks for what is missing, tells the model what is there and still needed, and replaces nothing', async () => {
    // u2 has two sentences (G A and G D); the target is 4.
    const s = course([recording([{ text: wG + wG }, { text: wG + NAME }])]);
    expect(await s.run(add)).toBe(0);
    expect(s.runFile()).toMatchObject({ adds: true, promptRef: { version: '7' } });
    expect(texts(s)).toEqual([nfc(wG + wG), nfc(wG + NAME)]);
    const prompt = s.provider.calls[0]!.prompt;
    expect(prompt).toContain('Write 2 new short');
    expect(prompt).toContain(JSON.stringify([nfc(wG + wD), nfc(wG + wA)].sort()));
    expect(prompt).toContain('the lamp keeper, addressed with D');
    expect(prompt).toContain('A is answered with D');
    expect(prompt).toContain('the keeper answers plainly (formal, answered plain)');
    expect(prompt).toContain('li.wG: at least 1 more sentence(s)');
    // Only the unit's own and recycled items: other known items are not offered.
    expect(prompt).not.toContain('li.wB');
  });

  it('leaves out near-duplicates and lines that mix levels of respect; keeps an exchange as two lines', async () => {
    const s = course(
      [
        recording([
          { text: `${wG}${wA}!` }, // the unit has it, apart from punctuation
          { text: wG + NAME },
          { text: nfc(`${wG}, ${NAME}.`) }, // the same again
          { text: wA + wD }, // plain and formal in one line
          {
            text: wA,
            meaning: 'Dusk.',
            reply: { text: wD, meaning: 'Night.' },
          },
          { text: wG + wD, reply: { text: wG + wD, meaning: 'test' } }, // the keeper answers formally
          { text: wG + wD + NAME }, // the keeper called by name
        ]),
      ],
      { target: 6 },
    );
    expect(await s.run(add)).toBe(0);
    expect(texts(s)).toEqual([nfc(wG + NAME), nfc(`${wA}\n${wD}`)]);
    expect(codes(s).filter((c) => c === 'SENTENCE_DUPLICATE')).toHaveLength(2);
    expect(codes(s)).toContain('SENTENCE_REGISTER_MIXED');
    expect(codes(s)).toContain('SENTENCE_REPLY_REGISTER');
    expect(codes(s)).toContain('SENTENCE_NAME_NOT_RESPECTFUL');
    const run = s.runFile();
    const exchange = run.sentences[1]!;
    expect(run.items.find((i) => i.itemId === exchange.meaningItemId)!.text).toBe('Dusk.\nNight.');
    expect(exchange.learningItemIds).toEqual(['li.wA', 'li.wD']);
    // Fewer than the target: said, not hidden.
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'UNIT_TOO_THIN', unitId: 'u2' }),
    );
  });

  it('drafts in batches, each told what the last one added, and never more than asked', async () => {
    // Item G only, so no line mixes registers.
    const lines = (from: number, n: number): S[] =>
      Array.from({ length: n }, (_, k) => ({ text: wG.repeat(from + k) }));
    const s = course([recording(lines(1, 5)), recording(lines(6, 5)), recording(lines(11, 9))], {
      target: 17,
    });
    expect(await s.run([...add, '--estimate'])).toBe(0);
    expect(s.result().data).toMatchObject({
      calls: 3,
      produces: { count: 15 },
      adds: { have: 2, target: 17, sentBack: 0 },
    });
    expect(s.provider.calls).toHaveLength(0);
    expect(await s.run(add)).toBe(0);
    expect(s.provider.calls).toHaveLength(3);
    expect(s.provider.calls[0]!.prompt).toContain('Write 5 new short');
    expect(s.provider.calls[1]!.prompt).toContain('Write 5 new short');
    expect(s.provider.calls[2]!.prompt).toContain(nfc(wG.repeat(10)));
    expect(s.runFile().sentences).toHaveLength(15);
    expect(s.result().data.costUsd).toBeCloseTo(0.03, 6);
    expect(SENTENCE_BATCH).toBe(5);
  });

  it('keeps what earlier batches drafted when a later one fails', async () => {
    const lines: S[] = Array.from({ length: 8 }, (_, k) => ({ text: wG.repeat(k + 1) }));
    const s = course(
      [recording(lines), { task: 'draft.sentence', response: 'not JSON', costUsd: 0.01 }],
      { target: 17 },
    );
    expect(await s.run(add)).toBe(0);
    expect(s.runFile().sentences).toHaveLength(8);
    expect(s.result().warnings).toContainEqual(expect.objectContaining({ code: 'BATCH_FAILED' }));
    // Every call paid for is counted: one, then three attempts.
    expect(s.result().data.costUsd).toBeCloseTo(0.04, 6);
  });

  /** An answer of `n` sentences cut off inside the next one, as at the model's output limit. */
  const cut = (n: number, from = 1): TextRecording => ({
    ...recording(
      Array.from({ length: n }, (_, k) => ({ text: wG.repeat(from + k) })),
      0.27,
    ),
    response:
      JSON.stringify({
        sentences: Array.from({ length: n }, (_, k) => ({
          text: wG.repeat(from + k),
          meaning: 'test',
          learningItemIds: ['li.wG'],
        })),
      }).slice(0, -2) +
      (n ? ',' : '') +
      '{"text":"' +
      wG,
    truncated: true,
  });

  it('an answer cut off keeps its complete sentences, and the next batch drafts the rest', async () => {
    const s = course([cut(3), recording([{ text: wG.repeat(4) }], 0.01)], { target: 9 });
    expect(await s.run(add)).toBe(0);
    expect(s.provider.calls).toHaveLength(2);
    expect(s.runFile().sentences).toHaveLength(4);
    expect(codes(s)).toContain('OUTPUT_TRUNCATED');
    expect(s.result().data.costUsd).toBeCloseTo(0.28, 6);
  });

  it('an answer cut off before any sentence is asked for once, says so, and is kept', async () => {
    // 2026-12-28: this was asked, and charged, three times, and every answer was thrown away.
    const s = course([cut(0)], { target: 9 });
    expect(await s.run(add)).toBe(1);
    expect(s.provider.calls).toHaveLength(1);
    expect(s.result().errors[0]).toMatchObject({ code: 'OUTPUT_TRUNCATED' });
    expect(s.result().errors[0].message).toContain('output limit');
    const kept = readdirSync(path.join(s.root, 'ai-answers'));
    expect(kept).toHaveLength(1);
    expect(read(path.join(s.root, 'ai-answers', kept[0]!))).toMatchObject({
      task: 'draft.sentence',
      truncated: true,
      costUsd: 0.27,
      text: cut(0).response,
    });
  });

  it('says why when no drafted sentence can be kept', async () => {
    const s = course([recording([{ text: 'zzz' }])], { target: 3 });
    expect(await s.run(add)).toBe(1);
    expect(s.result().errors[0]).toMatchObject({ code: 'NO_SENTENCES' });
    expect(s.result().errors[0].message).toContain('uses a word that is not a form');
  });

  it('refuses a unit that has its target, before any provider call, unless told how many', async () => {
    const s = course([recording([{ text: wG + wG }])], { target: 2 });
    expect(await s.run(add)).toBe(1);
    expect(s.result().errors[0].code).toBe('SENTENCE_TARGET_MET');
    expect(s.provider.calls).toHaveLength(0);
    expect(await s.run([...add, '--count', '1'])).toBe(0);
    expect(s.runFile().sentences).toHaveLength(1);
  });

  it('uses the shared default when the plan names no target', async () => {
    const s = course([], {});
    expect(await s.run([...add, '--estimate'])).toBe(0);
    expect(s.result().data).toMatchObject({ produces: { count: 22 }, adds: { target: 24 } });
  });
});

describe('soro course generate --check: sentence coverage', () => {
  const check = (s: ReturnType<typeof setup>, extra: Json = {}) =>
    courseGenerateCommand.run({ course: 'zz-synthetic-dev', check: true, ...extra }, s.ctx);

  it('reports each item’s coverage and flags a unit that is too thin, writing nothing', async () => {
    const s = course([], { target: 10, minPerItem: 2 });
    const before = readFileSync(path.join(s.courseDir, 'course.json'), 'utf8');
    const r = await check(s, { unit: 'u2' });
    const [u2] = (r.data as { coverage: Json[] }).coverage;
    expect(u2).toMatchObject({ unitId: 'u2', sentences: 2, target: 10 });
    expect(u2!.items).toEqual([
      { learningItemId: 'li.wG', sentences: 2, min: 2 },
      { learningItemId: 'li.wN', sentences: 0, min: 2 },
      { learningItemId: 'li.wA', sentences: 1, min: 1 },
      { learningItemId: 'li.wD', sentences: 1, min: 1 },
    ]);
    const thin = r.warnings.find((w) => w.code === 'UNIT_TOO_THIN')!;
    expect(thin).toMatchObject({ unitId: 'u2' });
    expect(thin.message).toContain('2 of about 10 sentences');
    expect(thin.message).toContain('li.wN in 0 of at least 2 sentences');
    expect(readFileSync(path.join(s.courseDir, 'course.json'), 'utf8')).toBe(before);
  });
});

describe('no language is built in', () => {
  it('no source or prompt file holds a word of any bundle’s conversation data or names', () => {
    const files = [
      'engine/src/generate/coverage.ts',
      'tools/src/lib/sentence-coverage.ts',
      'tools/src/lib/draft-records.ts',
      'tools/src/commands/draft.ts',
      'tools/src/commands/course-generate.ts',
      'content-schema/src/plan.ts',
      'ai/prompts/draft.sentence/7.md',
    ].map((f) => nfc(readFileSync(path.join(repoRoot, f), 'utf8')).toLowerCase());
    const dir = path.join(repoRoot, 'content/languages');
    let words = 0;
    for (const code of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      const p = read(path.join(dir, code.name, 'profile.json')) as Json;
      const c = p.conversation ?? {};
      const forms: string[] = [
        ...[...(c.people ?? []), ...(c.timesOfDay ?? []), ...(c.registers ?? [])].flatMap(
          (g: Json) => g.forms,
        ),
        ...(p.properNames ?? []).map((n: Json) => n.display),
      ];
      for (const w of forms.map((f) => nfc(f).toLowerCase())) {
        words++;
        const re = new RegExp(`(?<![\\p{L}\\p{M}])${w}(?![\\p{L}\\p{M}])`, 'u');
        expect(
          files.filter((f) => re.test(f)),
          w,
        ).toEqual([]);
      }
    }
    expect(words).toBeGreaterThan(10);
  });
});
