// T129, T259: `soro draft` drafts learning items and sentences for a unit of an approved plan
// section through `ai/` with a recorded-fixture provider, validates them against content-schema,
// writes the run to the private drafts directory (T290) with provenance and submits with
// `content_submit_drafts` (contracts/tools-cli.md; contracts/ai-interface.md "Drafting tasks").
// No network: the backend is a fake fetch.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contentItemSchema,
  designHash,
  learningItemSchema,
  sentenceSchema,
} from '@soro/content-schema';
import type { TextRecording } from '@soro/ai';
import { main } from '../src/cli.ts';
import { baseTileId, draftCommand, describeProfile, nameTileId } from '../src/commands/draft.ts';
import {
  args,
  read,
  sentenceArgs,
  sentenceRecording,
  setup,
  wA,
  wD,
  wG,
  write,
  type Json,
} from './helpers/draft.ts';
import { tempRepo } from './helpers/ai.ts';

describe('soro draft --task draft.sentence', () => {
  it('drafts sentences with their tiles, writes the run with provenance, and submits the items', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run(sentenceArgs)).toBe(0);
    const run = s.runFile();
    expect(run).toMatchObject({
      runId: 'run1',
      courseId: 'zz-synthetic-dev',
      unitId: 'u2',
      task: 'draft.sentence',
      promptRef: { id: 'draft.sentence', version: '6' },
    });
    for (const item of run.items) {
      expect(contentItemSchema.safeParse(item).success).toBe(true);
      expect(item.approval.status).toBe('drafted');
      expect(item.provenance).toEqual({
        origin: 'aiDrafted',
        provider: 'fixture',
        model: 'fixture-1',
        promptId: 'draft.sentence',
        promptVersion: '6',
        createdAt: '2026-11-30T12:00:00Z',
      });
    }
    expect(run.sentences).toHaveLength(2);
    for (const x of run.sentences) expect(sentenceSchema.safeParse(x).success).toBe(true);
    const [one, two] = run.sentences;
    const text = (id: string) => run.items.find((i) => i.itemId === id)?.text;
    expect(text(one!.targetItemId)).toBe((wG + wA).normalize('NFC'));
    expect(one).toMatchObject({
      unitId: 'u2',
      learningItemIds: ['li.wG', 'li.wA'],
      targetTileItemIds: ['zz.wG', 'zz.wA'],
      // Existing tiles are reused: one tile item per distinct token in the course.
      baseTileItemIds: ['en.tile.test', 'en.tile.phrase', 'en.tile.GA'],
    });
    // A new token is minted once, with a stable ID; punctuation is not a tile.
    const again = baseTileId('en', 'again');
    expect(two!.baseTileItemIds).toEqual(['en.tile.test', 'en.tile.phrase', 'en.tile.GD', again]);
    expect(run.items.filter((i) => i.itemId === again)).toEqual([
      expect.objectContaining({ languageCode: 'en', text: 'again' }),
    ]);
    expect(run.notes).toEqual([{ itemId: one!.targetItemId, note: 'check marks' }]);
    // The plan's u2 item li.wN has no approved items yet: reported, not offered.
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'ITEM_NOT_APPROVED', learningItemId: 'li.wN' }),
    );

    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toBe('https://project.example/rest/v1/rpc/content_submit_drafts');
    const submitted = (s.calls[0]!.body as { items: Json[] }).items;
    expect(submitted.map((i) => i.itemId)).toEqual(run.items.map((i) => i.itemId));
    expect(submitted[0]).toMatchObject({ version: 1, kind: 'text', contentType: 'text' });

    // The cost of the call is logged on this machine.
    const log = readFileSync(path.join(s.root, 'cost.jsonl'), 'utf8').trim().split('\n');
    expect(JSON.parse(log[0]!)).toMatchObject({
      task: 'draft.sentence',
      costUsd: 0.002,
      actor: 'tools',
    });
  });

  it('builds the prompt from the plan unit, its recycled items and approved items only', async () => {
    const s = setup([sentenceRecording]);
    // wH is withdrawn: it is never offered.
    const itemsFile = path.join(s.courseDir, 'items.json');
    const items = read(itemsFile) as Json[];
    items.find((i) => i.itemId === 'zz.wH')!.withdrawn = true;
    write(itemsFile, items);
    // Version 5 also offers the other items the learner knows; version 6 does not.
    expect(await s.run([...sentenceArgs, '--prompt-version', '5'])).toBe(0);
    const prompt = s.provider.calls[0]!.prompt;
    expect(prompt).toContain('test can-do for u2');
    expect(prompt).toContain('test scenario: a made-up situation for u2');
    expect(prompt).toContain('test word G');
    const recycled = prompt.slice(
      prompt.indexOf('reuse in this unit'),
      prompt.indexOf('Other items'),
    );
    expect(recycled).toContain('li.wA');
    expect(recycled).toContain('li.wD');
    expect(prompt).toContain('test word B');
    expect(prompt).not.toContain('test word H');
    expect(prompt).not.toContain('test word N');
    expect(prompt).toContain('Dimension "quantity"');
    expect(prompt).not.toMatch(/\{\{/);
  });

  it('before version 6, fails when a recycled item is used in no sentence, and writes nothing', async () => {
    const s = setup([
      {
        task: 'draft.sentence',
        response: JSON.stringify({
          sentences: [
            { text: wG + wA, meaning: 'test phrase GA', learningItemIds: ['li.wG', 'li.wA'] },
          ],
        }),
      },
    ]);
    expect(await s.run([...sentenceArgs, '--prompt-version', '5'])).toBe(1);
    expect(s.result().errors).toEqual([
      expect.objectContaining({ code: 'RECYCLE_UNUSED', learningItemId: 'li.wD' }),
    ]);
    expect(existsSync(path.join(s.draftsDir, 'zz-synthetic-dev/run1.json'))).toBe(false);
    expect(s.calls).toHaveLength(0);
  });

  it('leaves out a sentence with a word that is no offered form', async () => {
    const s = setup([
      {
        task: 'draft.sentence',
        response: JSON.stringify({
          sentences: [
            { text: wG + wA, meaning: 'test phrase GA', learningItemIds: ['li.wG', 'li.wA'] },
            { text: wG + wD, meaning: 'test phrase GD', learningItemIds: ['li.wG', 'li.wD'] },
            { text: wG + 'שׁ', meaning: 'test unknown', learningItemIds: ['li.wG'] },
          ],
        }),
      },
    ]);
    expect(await s.run([...sentenceArgs, '--count', '3'])).toBe(0);
    expect(s.runFile().sentences).toHaveLength(2);
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'SENTENCE_UNTILED' }),
    );
  });

  it('refuses a recycled item that is not approved, before any provider call', async () => {
    const s = setup([sentenceRecording]);
    const itemsFile = path.join(s.courseDir, 'items.json');
    const items = read(itemsFile) as Json[];
    items.find((i) => i.itemId === 'en.wD')!.approval.status = 'in_review';
    write(itemsFile, items);
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0]).toMatchObject({
      code: 'ITEM_NOT_APPROVED',
      learningItemId: 'li.wD',
    });
    expect(s.provider.calls).toHaveLength(0);
  });

  it('refuses a version that drafted per exercise', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...sentenceArgs, '--prompt-version', '1'])).toBe(1);
    expect(s.result().errors[0].code).toBe('PROMPT_RETIRED');
    expect(s.provider.calls).toHaveLength(0);
  });
});

describe('soro draft: the approved design (DESIGN_NOT_APPROVED)', () => {
  it('refuses a unit whose plan section was edited since approval, before any provider call', async () => {
    const s = setup([sentenceRecording]);
    const plan = read(s.planFile);
    plan.sections[0].units[1].scenario = 'Edited, not approved.';
    write(s.planFile, plan);
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('DESIGN_NOT_APPROVED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('refuses a unit whose spine section is not approved as it stands', async () => {
    const s = setup([sentenceRecording]);
    const spine = read(s.spineFile);
    spine.sections[0].units[0].canDo = 'Edited spine unit.';
    write(s.spineFile, spine);
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('DESIGN_NOT_APPROVED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('needs a plan', async () => {
    const s = setup([sentenceRecording]);
    writeFileSync(s.planFile, '');
    const { rmSync } = await import('node:fs');
    rmSync(s.planFile);
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('PLAN_NOT_FOUND');
  });
});

describe('soro draft --task draft.item', () => {
  const itemRecording = (items: Json[]): TextRecording => ({
    task: 'draft.item',
    response: JSON.stringify({ items }),
    costUsd: 0.001,
  });

  it("drafts the plan's target items in its order, keeping a fixed form as given", async () => {
    const s = setup([
      itemRecording([
        { learningItemId: 'li.wN', form: 'פפ', meaning: 'test word N' },
        {
          learningItemId: 'li.wG',
          form: wG,
          meaning: 'test word G',
          acceptedMeanings: ['test word gee', 'Test word G.'],
          notes: 'check the marks',
        },
      ]),
    ]);
    expect(await s.run(args('draft.item', '--unit', 'u2', '--local-only'))).toBe(0);
    const run = s.runFile();
    expect(run.promptRef).toEqual({ id: 'draft.item', version: '1' });
    expect(run.learningItems.map((l) => l.learningItemId)).toEqual(['li.wG', 'li.wN']);
    for (const li of run.learningItems) expect(learningItemSchema.safeParse(li).success).toBe(true);
    const [g, n] = run.learningItems;
    const item = (id: string) => run.items.find((i) => i.itemId === id)!;
    expect(g).toMatchObject({ kind: 'word', unitId: 'u2', prerequisites: [] });
    expect(item(g!.formItemIds[0]!).text).toBe(wG);
    expect(item(g!.meaningItemId).text).toBe('test word G');
    // An accepted meaning equal to the main one (apart from case and punctuation) is dropped.
    expect(g!.acceptedMeaningItemIds!.map((id) => item(id).text)).toEqual(['test word gee']);
    // The fixed form is the plan's, authored by the design's approver, not the model's.
    const form = item(n!.formItemIds[0]!);
    expect(form.text).toBe('כָכ'.normalize('NFC'));
    expect(form.provenance).toMatchObject({ origin: 'humanAuthored', author: 'rev-zz-01' });
    expect(item(g!.formItemIds[0]!).provenance).toMatchObject({
      origin: 'aiDrafted',
      promptId: 'draft.item',
    });
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'FIXED_FORM_KEPT', learningItemId: 'li.wN' }),
    );
    expect(run.notes).toEqual([{ learningItemId: 'li.wG', note: 'check the marks' }]);
    for (const i of run.items) expect(contentItemSchema.safeParse(i).success).toBe(true);
    // The prompt carries the plan's items and fixed form.
    const prompt = s.provider.calls[0]!.prompt;
    expect(prompt).toContain('"fixedForm"');
    expect(prompt).toContain('test word N');
  });

  it('refuses output that adds or drops a target item', async () => {
    for (const items of [
      [{ learningItemId: 'li.wG', form: wG, meaning: 'test word G' }],
      [
        { learningItemId: 'li.wG', form: wG, meaning: 'test word G' },
        { learningItemId: 'li.wN', meaning: 'test word N' },
        { learningItemId: 'li.wX', form: wG, meaning: 'test word X' },
      ],
    ]) {
      const s = setup([itemRecording(items)]);
      expect(await s.run(args('draft.item', '--unit', 'u2'))).toBe(1);
      expect(s.result().errors[0].code).toBe('DRAFT_ITEMS_MISMATCH');
      expect(s.calls).toHaveLength(0);
    }
  });

  it('needs a form for an item that is not a grammar point', async () => {
    const s = setup([
      itemRecording([
        { learningItemId: 'li.wG', meaning: 'test word G' },
        { learningItemId: 'li.wN', meaning: 'test word N' },
      ]),
    ]);
    expect(await s.run(args('draft.item', '--unit', 'u2'))).toBe(1);
    expect(s.result().errors[0]).toMatchObject({
      code: 'DRAFT_FORM_MISSING',
      learningItemId: 'li.wG',
    });
  });
});

describe('soro draft --task draft.alternatives', () => {
  const altRecording = (alternatives: string[]): TextRecording => ({
    task: 'draft.alternatives',
    response: JSON.stringify({ alternatives }),
  });

  it('drafts accepted answers for a sentence in one direction', async () => {
    const s = setup([altRecording(['test phrase A B', 'Test phrase AB.'])]);
    const code = await s.run(
      args(
        'draft.alternatives',
        '--sentence',
        's.p1',
        '--direction',
        'targetToBase',
        '--local-only',
      ),
    );
    expect(code).toBe(0);
    const run = s.runFile();
    expect(run).toMatchObject({ unitId: 'u1', sentenceId: 's.p1', direction: 'targetToBase' });
    // The answer itself, apart from case and punctuation, is not an alternative.
    expect(run.items.map((i) => [i.languageCode, i.text])).toEqual([['en', 'test phrase A B']]);
    expect(run.alternatives).toEqual([
      { sentenceId: 's.p1', direction: 'targetToBase', itemIds: [run.items[0]!.itemId] },
    ]);
    const prompt = s.provider.calls[0]!.prompt;
    expect(prompt).toContain('test phrase AB');
    expect(prompt).not.toMatch(/\{\{/);
  });

  it('drafts other forms for a learning item, to the target language', async () => {
    const s = setup([altRecording(['כָבּ'])]);
    const code = await s.run(
      args(
        'draft.alternatives',
        '--learning-item',
        'li.wA',
        '--direction',
        'baseToTarget',
        '--local-only',
      ),
    );
    expect(code).toBe(0);
    const run = s.runFile();
    expect(run.items[0]).toMatchObject({ languageCode: 'zz-synthetic' });
    expect(run.alternatives[0]).toMatchObject({
      learningItemId: 'li.wA',
      direction: 'baseToTarget',
    });
  });

  it('needs a source and a direction', async () => {
    const s = setup([altRecording([])]);
    expect(await s.run(args('draft.alternatives', '--direction', 'targetToBase'))).toBe(2);
    expect(await s.run(args('draft.alternatives', '--sentence', 's.p1'))).toBe(2);
    expect(
      await s.run(args('draft.alternatives', '--sentence', 'nope', '--direction', 'targetToBase')),
    ).toBe(1);
  });
});

describe('soro draft: failing closed', () => {
  it('--local-only writes the run without submitting it', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...sentenceArgs, '--local-only'])).toBe(0);
    expect(s.calls).toHaveLength(0);
    expect(s.result().data.submitted).toBe(0);
  });

  it('fails closed when no provider is routed for the language (R-12 not chosen yet)', async () => {
    const s = setup([sentenceRecording], { route: false });
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('UNSUPPORTED_LANGUAGE');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('fails closed with BUDGET_EXCEEDED when the task has no budget', async () => {
    const s = setup([sentenceRecording], { budget: false });
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('BUDGET_EXCEEDED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('refuses output that never matches the schema, after two retries, and writes nothing', async () => {
    const s = setup([{ task: 'draft.sentence', response: '{"sentences": []}' }]);
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('SCHEMA_INVALID');
    expect(s.provider.calls).toHaveLength(3);
    expect(s.calls).toHaveLength(0);
  });

  it('refuses a prompt version that is not locked', async () => {
    const s = setup([sentenceRecording]);
    const lockFile = path.join(s.root, 'ai/prompts/versions.lock.json');
    const lock = read(lockFile);
    delete lock.versions['draft.sentence/2'];
    writeFileSync(lockFile, JSON.stringify(lock));
    expect(await s.run([...sentenceArgs, '--prompt-version', '2'])).toBe(1);
    expect(s.provider.calls).toHaveLength(0);
  });

  it('refuses bad usage, and the retired distractors task', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run(args('draft.sentence'))).toBe(2);
    expect(await s.run(args('nope', '--unit', 'u1'))).toBe(2);
    expect(await s.run(args('draft.distractors', '--unit', 'u1'))).toBe(2);
    expect(
      await s.run(['draft', '--course', 'nope', '--unit', 'u1', '--task', 'draft.sentence']),
    ).toBe(1);
    expect(await s.run(args('draft.sentence', '--unit', 'nope'))).toBe(1);
    expect(s.result().errors[0].code).toBe('UNIT_NOT_FOUND');
  });
});

describe('describeProfile', () => {
  it('describes every dimension from data', () => {
    const p = read(path.join(tempRepo(), 'content/languages/zz-synthetic/profile.json'));
    const text = describeProfile(p);
    expect(text).toContain('Dimension "glow"');
    expect(text).toContain('U+05BC');
  });
});

// T290: drafts are private (contracts/tools-cli.md "Private content").
describe('soro draft: the private drafts directory (T290)', () => {
  it('refuses a directory inside this repository, before any provider call', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...sentenceArgs, '--drafts', path.join(s.root, 'content/drafts')])).toBe(1);
    expect(s.result().errors[0].code).toBe('PUBLIC_REPOSITORY');
    expect(s.provider.calls).toHaveLength(0);
    expect(existsSync(path.join(s.root, 'content/drafts'))).toBe(false);
  });

  it('needs a drafts root when nothing names one', async () => {
    const s = setup([sentenceRecording]);
    const { SORO_DRAFTS_ROOT: _d, ...env } = s.ctx.env;
    const code = await main([...sentenceArgs, '--json'], { ...s.ctx, env }, s.io, [
      draftCommand(s.deps),
    ]);
    expect(code).toBe(1);
    expect(JSON.parse(s.out.at(-1)!).errors[0].code).toBe('DRAFTS_ROOT_REQUIRED');
    expect(s.provider.calls).toHaveLength(0);
  });

  it('writes beside the courses root by default', async () => {
    const s = setup([sentenceRecording]);
    const courses = path.join(
      mkdtempSync(path.join(tmpdir(), 'soro-private-')),
      'content',
      'courses',
    );
    const { SORO_DRAFTS_ROOT: _d, ...env } = s.ctx.env;
    await main(
      [...sentenceArgs, '--courses', courses, '--local-only', '--json'],
      { ...s.ctx, env },
      s.io,
      [draftCommand(s.deps)],
    );
    expect(existsSync(path.join(courses, '..', 'drafts', 'zz-synthetic-dev', 'run1.json'))).toBe(
      true,
    );
  });
});

describe('soro draft --task draft.sentence: approved personal names (2026-12-26)', () => {
  // A character's name in its plain display form (the zz-synthetic profile's properNames;
  // decided 2026-12-27).
  const NAME = 'דן'.normalize('NFC');
  const OTHER = 'מִי'.normalize('NFC');
  const withNames = (s: ReturnType<typeof setup>, edit?: (pn: Json) => void) => {
    const planFile = path.join(s.courseDir, 'plan.json');
    const plan = read(planFile) as Json;
    const pn: Json = { names: [NAME], note: 'test names' };
    pn.approvals = [
      {
        contentHash: designHash(pn),
        approvedBy: 'rev-test-01',
        approvedAt: '2026-12-26T00:00:00Z',
      },
    ];
    edit?.(pn);
    plan.personalNames = pn;
    write(planFile, plan);
  };
  const recording: TextRecording = {
    task: 'draft.sentence',
    response: JSON.stringify({
      sentences: [
        { text: wG + wA, meaning: 'test phrase GA', learningItemIds: ['li.wG', 'li.wA'] },
        { text: wD + NAME, meaning: 'test phrase D, Dan', learningItemIds: ['li.wD'] },
        { text: wG + OTHER, meaning: 'test phrase G, Mi', learningItemIds: ['li.wG'] },
      ],
    }),
  };

  it('offers the approved names, tiles a sentence that uses one, and leaves out any other name', async () => {
    const s = setup([recording]);
    withNames(s);
    expect(await s.run([...sentenceArgs, '--count', '3'])).toBe(0);
    expect(s.provider.calls[0]!.prompt).toContain(NAME);
    const run = s.runFile();
    expect(run.sentences).toHaveLength(2);
    const nameId = nameTileId('zz-synthetic', NAME);
    const named = run.sentences[1]!;
    expect(named.targetTileItemIds.at(-1)).toBe(nameId);
    // A name is a tile, not a learning item.
    expect(named.learningItemIds).toEqual(['li.wD']);
    expect(run.items.find((i: Json) => i.itemId === nameId)).toMatchObject({
      text: NAME,
      languageCode: 'zz-synthetic',
      approval: { status: 'drafted' },
    });
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'SENTENCE_UNTILED' }),
    );
  });

  it('offers no names when the plan has none, or before prompt version 4', async () => {
    // The sentence with the name is left out, so the recycled item it used goes unused.
    const none = setup([recording]);
    expect(await none.run([...sentenceArgs, '--prompt-version', '5'])).toBe(1);
    expect(none.provider.calls[0]!.prompt).toContain('(none)');
    expect(none.result().errors).toEqual([
      expect.objectContaining({ code: 'RECYCLE_UNUSED', learningItemId: 'li.wD' }),
    ]);
    const v3 = setup([recording]);
    withNames(v3);
    expect(await v3.run([...sentenceArgs, '--prompt-version', '3'])).toBe(1);
    expect(v3.provider.calls[0]!.prompt).not.toContain(NAME);
    expect(v3.result().errors[0].code).toBe('RECYCLE_UNUSED');
  });

  it('refuses a name that is not one of the language’s characters, before any provider call', async () => {
    const s = setup([recording]);
    withNames(s, (pn) => {
      pn.names = [NAME, OTHER];
      pn.approvals = [{ ...pn.approvals[0], contentHash: designHash({ ...pn, approvals: [] }) }];
    });
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0]).toMatchObject({ code: 'NAME_NOT_A_CHARACTER' });
    expect(s.result().errors[0].message).toContain(OTHER);
    expect(s.provider.calls).toHaveLength(0);
  });

  it('offers the names in their plain form from prompt version 5', async () => {
    const s = setup([recording]);
    withNames(s);
    expect(await s.run(sentenceArgs)).toBe(0);
    expect(s.provider.calls[0]!.prompt).toContain('in plain\nletters with no tone marks');
    expect(s.provider.calls[0]!.prompt).not.toContain('דָן'.normalize('NFC'));
  });

  it('refuses an edited list that is no longer approved, before any provider call', async () => {
    const s = setup([recording]);
    withNames(s, (pn) => pn.names.push(OTHER));
    expect(await s.run(sentenceArgs)).toBe(1);
    expect(s.result().errors[0].code).toBe('NAMES_NOT_APPROVED');
    expect(s.provider.calls).toHaveLength(0);
  });
});
