// Drafted learning items and sentences by run (spec 002, added 2026-12-27; lib/draft-records.ts):
// the newest run of each record is the one reviewed; an older run whose records newer runs all
// drafted again is marked superseded, naming the run that replaced it; a unit's newest run with
// undecided items is reported so the console can ask before drafting it again.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  currentDraftRecords,
  readDraftRuns,
  supersedeDraftRuns,
  supersededItemIds,
  earlierDrafts,
  unreviewedDraft,
} from '../src/lib/draft-records.ts';
import type { Context } from '../src/lib/command.ts';
import { backendEnv } from './helpers/fake-backend.ts';

const li = (id: string, runId: string, unitId = 'u01') => ({
  learningItemId: id,
  kind: 'phrase',
  unitId,
  formItemIds: [`${runId}.${id}.form`],
  meaningItemId: `${runId}.${id}.meaning`,
});
const run = (
  runId: string,
  createdAt: string,
  ids: string[],
  extra: Record<string, unknown> = {},
) => ({
  runId,
  courseId: 'yo-from-en',
  task: 'draft.item',
  unitId: 'u01',
  createdAt,
  items: ids.flatMap((id) => [
    { itemId: `${runId}.${id}.form` },
    { itemId: `${runId}.${id}.meaning` },
  ]),
  learningItems: ids.map((id) => li(id, runId)),
  sentences: [],
  ...extra,
});

function runsDir(runs: Record<string, unknown>[]) {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'soro-drafts-')), 'yo-from-en');
  mkdirSync(dir, { recursive: true });
  for (const r of runs) writeFileSync(path.join(dir, `${String(r.runId)}.json`), JSON.stringify(r));
  return dir;
}
const AT = new Date('2026-12-27T21:00:00Z');

describe('draft records', () => {
  it('the newest run of a learning item is current; superseded runs and synthesis runs are ignored', () => {
    const dir = runsDir([
      run('r2', '2026-12-27T20:01:38Z', ['li.a', 'li.b']),
      run('r1', '2026-12-27T19:59:58Z', ['li.a', 'li.b', 'li.c']),
      run('r3', '2026-12-27T20:30:00Z', ['li.a'], { supersededBy: 'r9' }),
      { runId: 'synth', createdAt: '2026-12-27T21:00:00Z', items: [{ itemId: 'x' }] },
    ]);
    expect(readDraftRuns(dir).map((r) => r.runId)).toEqual(['r1', 'r2', 'r3']);
    const current = currentDraftRecords(readDraftRuns(dir));
    expect(
      [...current.learningItems.values()].map((d) => [d.record.learningItemId, d.runId]).sort(),
    ).toEqual([
      ['li.a', 'r2'],
      ['li.b', 'r2'],
      ['li.c', 'r1'],
    ]);
  });

  it('marks a run superseded only when newer runs drafted all its records again', () => {
    const dir = runsDir([
      run('r1', '2026-12-27T19:59:58Z', ['li.a', 'li.b']),
      run('r2', '2026-12-27T20:01:38Z', ['li.a', 'li.b', 'li.c']),
      run('r3', '2026-12-27T20:03:24Z', ['li.a']),
      run('r4', '2026-12-27T20:04:45Z', ['li.a', 'li.b']),
      run('other', '2026-12-27T20:05:00Z', ['li.z'], { unitId: 'u02' }),
    ]);
    expect(supersedeDraftRuns(dir, AT)).toEqual([
      { runId: 'r1', supersededBy: 'r4' },
      { runId: 'r3', supersededBy: 'r4' },
    ]);
    const r1 = JSON.parse(readFileSync(path.join(dir, 'r1.json'), 'utf8'));
    expect(r1).toMatchObject({ supersededBy: 'r4', supersededAt: '2026-12-27T21:00:00.000Z' });
    // r2 keeps li.c, so it stays; running again changes nothing.
    expect(supersedeDraftRuns(dir, AT)).toEqual([]);
  });

  it('a run marked superseded replaces nothing: an older run restored over it stays current', () => {
    const dir = runsDir([
      run('approved', '2026-12-27T21:10:30Z', ['li.a', 'li.b']),
      run('mistake', '2026-12-28T00:06:11Z', ['li.a', 'li.b'], { supersededBy: 'approved' }),
      run('other', '2026-12-28T01:00:00Z', ['li.z'], { unitId: 'u02' }),
    ]);
    expect(supersedeDraftRuns(dir, AT)).toEqual([]);
    const current = currentDraftRecords(readDraftRuns(dir)).learningItems;
    expect(current.get('li.a')!.runId).toBe('approved');
  });

  it('a newer sentence run of the unit supersedes older ones, though sentence IDs differ by run', () => {
    const sentences = (runId: string, createdAt: string, unitId = 'u01') => ({
      ...run(runId, createdAt, []),
      task: 'draft.sentence',
      unitId,
      sentences: [{ sentenceId: `s.${unitId}.${runId}.1`, unitId }],
    });
    const dir = runsDir([
      run('items', '2026-12-27T19:00:00Z', ['li.a']),
      sentences('s1', '2026-12-27T20:00:00Z'),
      sentences('s2', '2026-12-27T21:00:00Z'),
      sentences('s3', '2026-12-27T22:00:00Z'),
      sentences('other', '2026-12-27T23:00:00Z', 'u02'),
    ]);
    expect(supersedeDraftRuns(dir, AT)).toEqual([
      { runId: 's1', supersededBy: 's3' },
      { runId: 's2', supersededBy: 's3' },
    ]);
    expect([...currentDraftRecords(readDraftRuns(dir)).sentences.keys()]).toEqual([
      's.u01.s3.1',
      's.u02.other.1',
    ]);
  });

  it('a run that adds supersedes nothing, is replaced with the rest, and takes the place of what it names', () => {
    const sentences = (runId: string, at: string, extra: Record<string, unknown> = {}) => ({
      ...run(runId, at, []),
      task: 'draft.sentence',
      items: [{ itemId: `${runId}.1`, text: `text ${runId}` }, { itemId: `${runId}.1.meaning` }],
      sentences: [
        {
          sentenceId: `s.${runId}`,
          unitId: 'u01',
          targetItemId: `${runId}.1`,
          meaningItemId: `${runId}.1.meaning`,
        },
      ],
      ...extra,
    });
    const first = sentences('s1', '2026-12-27T20:00:00Z');
    const second = sentences('s2', '2026-12-27T21:00:00Z', { adds: true });
    const third = sentences('s3', '2026-12-27T22:00:00Z', {
      adds: true,
      replacesSentenceIds: ['s.s2'],
    });
    const dir = runsDir([first, second, third]);
    expect(supersedeDraftRuns(dir, AT)).toEqual([]);
    expect([...currentDraftRecords(readDraftRuns(dir)).sentences.keys()]).toEqual(['s.s1', 's.s3']);
    expect([...supersededItemIds(dir)]).toEqual(['s2.1', 's2.1.meaning']);
    const all = runsDir([first, second, third, sentences('s4', '2026-12-27T23:00:00Z')]);
    expect(supersedeDraftRuns(all, AT).map((m) => [m.runId, m.supersededBy])).toEqual([
      ['s1', 's4'],
      ['s2', 's4'],
      ['s3', 's4'],
    ]);
  });

  it('reports the unit’s newest current run with items not decided yet', async () => {
    const dir = runsDir([
      run('r1', '2026-12-27T19:59:58Z', ['li.a']),
      run('r2', '2026-12-27T20:04:45Z', ['li.a', 'li.b']),
    ]);
    const statuses: Record<string, string> = {
      'r2.li.a.form': 'approved',
      'r2.li.a.meaning': 'in_review',
      'r2.li.b.form': 'changes_requested',
      // r2.li.b.meaning: never submitted, so undecided
    };
    const fetchFn = (async (url: string) => {
      const ids = /=in\.\(([^)]*)\)/.exec(decodeURIComponent(url))![1]!.split(',');
      const rows = ids
        .filter((id) => statuses[id])
        .map((id) => ({ item_id: id, version: 1, approval_status: statuses[id] }));
      return new Response(JSON.stringify(rows), { status: 200 });
    }) as never;
    const ctx: Context = { repoRoot: '/repo', env: { ...backendEnv }, homeDir: '/home' };
    const r = await unreviewedDraft(fetchFn, ctx, dir, 'u01', 'draft.item');
    expect(r).toEqual({
      ok: true,
      draft: { runId: 'r2', createdAt: '2026-12-27T20:04:45Z', undecided: 2 },
    });
    expect(await unreviewedDraft(fetchFn, ctx, dir, 'u02', 'draft.item')).toEqual({ ok: true });
  });

  it('reports the newest current run with approved items: drafting a finished step again', async () => {
    const dir = runsDir([
      run('r1', '2026-12-27T19:59:58Z', ['li.a'], { supersededBy: 'r2' }),
      run('r2', '2026-12-27T20:04:45Z', ['li.a', 'li.b']),
    ]);
    const approved = new Set([
      'r2.li.a.form',
      'r2.li.a.meaning',
      'r2.li.b.form',
      'r2.li.b.meaning',
    ]);
    const fetchFn = (async (url: string) => {
      const ids = /=in\.\(([^)]*)\)/.exec(decodeURIComponent(url))![1]!.split(',');
      const rows = ids
        .filter((id) => approved.has(id))
        .map((id) => ({ item_id: id, version: 1, approval_status: 'approved' }));
      return new Response(JSON.stringify(rows), { status: 200 });
    }) as never;
    const ctx: Context = { repoRoot: '/repo', env: { ...backendEnv }, homeDir: '/home' };
    expect(await earlierDrafts(fetchFn, ctx, dir, 'u01', 'draft.item')).toEqual({
      ok: true,
      approved: { runId: 'r2', createdAt: '2026-12-27T20:04:45Z', approved: 4 },
    });
    expect(await unreviewedDraft(fetchFn, ctx, dir, 'u01', 'draft.item')).toEqual({ ok: true });
    expect(await earlierDrafts(fetchFn, ctx, dir, 'u01', 'draft.sentence')).toEqual({ ok: true });
  });
});
