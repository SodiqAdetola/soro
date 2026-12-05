// T180: retrieval context for `soro draft --task draft.sentence` (research A19; FR-068). From
// prompt version 3, example sentences from corpora cleared for `draftingContext` are given to the
// model as unchecked style context, and their IDs recorded in provenance (`retrievedExampleIds`).
// An uncleared, share-alike or non-commercial resource is never read. Tested against a
// zz-synthetic corpus fixture; no network.
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentItemSchema, type Resource } from '@soro/content-schema';
import { draftingResources } from '../src/lib/retrieval.ts';
import {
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

const fixtureCorpora = path.join(import.meta.dirname, 'fixtures/corpora');
const CORPUS = 'zz-synthetic-corpus';

/** A private corpora directory holding the fixture corpus, and a copy of it under each other ID. */
function corpora(...alsoAs: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-corpora-'));
  cpSync(fixtureCorpora, dir, { recursive: true });
  for (const id of alsoAs) {
    cpSync(
      path.join(dir, 'zz-synthetic', `${CORPUS}.json`),
      path.join(dir, 'zz-synthetic', `${id}.json`),
    );
  }
  return dir;
}

const resource = (id: string, over: Json = {}): Json => ({
  id,
  kind: 'corpus',
  name: `Test corpus ${id}`,
  source: 'made-up test data',
  licence: { id: 'fixture', commercialUse: 'yes', shareAlike: 'no', attribution: 'no' },
  audit: { status: 'cleared', auditedAt: '2026-12-04T00:00:00Z', auditor: 'fixture', notes: '' },
  allowedUses: ['draftingContext'],
  ...over,
});

function withResources(root: string, resources: Json[]) {
  write(path.join(root, 'content/languages/zz-synthetic/resources.json'), { resources });
}

const examplesIn = (prompt: string) =>
  prompt.slice(prompt.indexOf('reference corpus'), prompt.indexOf('Write '));

describe('soro draft: retrieval context (T180)', () => {
  it('gives the best-matching cleared examples as unchecked context and records their IDs', async () => {
    const s = setup([sentenceRecording]);
    expect(await s.run([...sentenceArgs, '--corpora', corpora(), '--local-only'])).toBe(0);
    const prompt = s.provider.calls[0]!.prompt;
    const examples = examplesIn(prompt);
    // e1 uses three of the offered items, e2 two, e4 one; e3 and e5 use none of them.
    const ids = [`${CORPUS}:e1`, `${CORPUS}:e2`, `${CORPUS}:e4`];
    expect(ids.map((id) => examples.indexOf(id))).toEqual(
      [...ids.map((id) => examples.indexOf(id))].sort((a, b) => a - b),
    );
    for (const id of ids) expect(examples).toContain(id);
    expect(examples).toContain(wG + wA + wD);
    expect(examples).not.toContain(`${CORPUS}:e3`);
    expect(examples).not.toContain(`${CORPUS}:e5`);
    // Context only: the prompt never says the examples are correct.
    expect(examples).toMatch(/have not been checked and may contain mistakes/);
    expect(prompt).not.toMatch(/\{\{/);

    const run = s.runFile();
    expect(run.promptRef).toEqual({ id: 'draft.sentence', version: '3' });
    for (const item of run.items) {
      expect(item.provenance).toMatchObject({ origin: 'aiDrafted', retrievedExampleIds: ids });
      expect(contentItemSchema.safeParse(item).success).toBe(true);
    }
  });

  it('never reads an uncleared resource, even with its corpus file present', async () => {
    const s = setup([sentenceRecording]);
    withResources(s.root, [
      resource(CORPUS, {
        audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
        allowedUses: [],
      }),
    ]);
    expect(await s.run([...sentenceArgs, '--corpora', corpora(), '--local-only'])).toBe(0);
    expect(examplesIn(s.provider.calls[0]!.prompt)).toContain('(none)');
    for (const item of s.runFile().items) {
      expect(item.provenance).not.toHaveProperty('retrievedExampleIds');
    }
  });

  it('never reads a share-alike or lookup-only resource', async () => {
    const s = setup([sentenceRecording]);
    withResources(s.root, [
      // The bundle's validators name this one, so it stays, uncleared.
      resource(CORPUS, {
        audit: { status: 'pending', auditedAt: null, auditor: null, notes: '' },
        allowedUses: [],
      }),
      resource('sa-corpus', {
        licence: {
          id: 'CC-BY-SA-4.0',
          commercialUse: 'yes',
          shareAlike: 'yes',
          attribution: 'yes',
        },
        allowedUses: ['lookup'],
      }),
      resource('lookup-corpus', { allowedUses: ['lookup', 'validation'] }),
    ]);
    const dir = corpora('sa-corpus', 'lookup-corpus');
    expect(await s.run([...sentenceArgs, '--corpora', dir, '--local-only'])).toBe(0);
    const examples = examplesIn(s.provider.calls[0]!.prompt);
    expect(examples).toContain('(none)');
    expect(examples).not.toContain('sa-corpus');
    expect(examples).not.toContain('lookup-corpus');
  });

  it('the filter itself refuses share-alike and non-commercial terms, whatever the uses say', () => {
    const rs = [
      resource('ok'),
      resource('sa', {
        licence: { id: 'x', commercialUse: 'yes', shareAlike: 'yes', attribution: 'no' },
      }),
      resource('nc', {
        licence: { id: 'x', commercialUse: 'no', shareAlike: 'no', attribution: 'no' },
      }),
      resource('excluded', {
        audit: { status: 'excluded', auditedAt: null, auditor: null, notes: '' },
      }),
      resource('validation', { allowedUses: ['validation'] }),
    ] as Resource[];
    expect(draftingResources(rs).map((r) => r.id)).toEqual(['ok']);
  });

  it('a missing corpus file is a warning, and drafting goes on without examples', async () => {
    const s = setup([sentenceRecording]);
    const dir = corpora();
    rmSync(path.join(dir, 'zz-synthetic', `${CORPUS}.json`));
    expect(await s.run([...sentenceArgs, '--corpora', dir, '--local-only'])).toBe(0);
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'CORPUS_NOT_FOUND' }),
    );
    expect(examplesIn(s.provider.calls[0]!.prompt)).toContain('(none)');
  });

  it('uses SORO_CORPORA_ROOT when --corpora is not given', async () => {
    const s = setup([sentenceRecording]);
    s.ctx.env = { ...s.ctx.env, SORO_CORPORA_ROOT: corpora() } as typeof s.ctx.env;
    expect(await s.run([...sentenceArgs, '--local-only'])).toBe(0);
    expect(examplesIn(s.provider.calls[0]!.prompt)).toContain(`${CORPUS}:e1`);
  });

  it('version 2 has no retrieval', async () => {
    const s = setup([sentenceRecording]);
    const code = await s.run([
      ...sentenceArgs,
      '--prompt-version',
      '2',
      '--corpora',
      corpora(),
      '--local-only',
    ]);
    expect(code).toBe(0);
    expect(s.provider.calls[0]!.prompt).not.toContain(CORPUS);
    for (const item of s.runFile().items) {
      expect(item.provenance).not.toHaveProperty('retrievedExampleIds');
    }
  });

  it('the fixture corpus is made-up text in the synthetic script', () => {
    const corpus = read(path.join(fixtureCorpora, 'zz-synthetic', `${CORPUS}.json`));
    expect(corpus.examples.length).toBeGreaterThan(0);
    for (const e of corpus.examples) expect(e.text).toMatch(/^[\p{Script=Hebrew}]+$/u);
  });
});
