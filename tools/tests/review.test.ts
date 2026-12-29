// T131: `soro review queue|assign|decide` call the backend review functions with the policy in
// force from the bundle, and show the validation result next to the item (contracts/tools-cli.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../src/cli.ts';
import { reviewCommands } from '../src/commands/review.ts';
import { repoRoot, tempContentRoot, writeBundle } from './helpers/bundle.ts';
import { backendEnv, captureIo, fakeBackend, type Call } from './helpers/fake-backend.ts';

const validation = {
  runId: 'run-1',
  itemId: 'i.1',
  itemVersion: 1,
  at: '2026-11-30T12:00:00Z',
  score: 0.8,
  verdict: 'review',
  checks: [
    {
      checkId: 'marks',
      adapter: 'core',
      adapterVersion: '1',
      verdict: 'flag',
      score: 0.6,
      details: [{ wordIndex: 1, message: 'missing mark' }],
    },
  ],
};
const row = (over: Record<string, unknown> = {}) => ({
  item_id: 'i.1',
  version: 1,
  language_code: 'zz-rev',
  kind: 'text',
  content_type: 'text',
  text: 'abc',
  media_path: null,
  approval_status: 'in_review',
  approval: { status: 'in_review', baseline: 'b', validation },
  ...over,
});

function setup(handler?: (c: Call) => { status?: number; body: unknown }) {
  const root = tempContentRoot();
  writeBundle(root, 'zz-rev', {});
  const b = fakeBackend(
    handler ?? ((c) => (c.method === 'GET' ? { body: [row()] } : { body: null })),
  );
  const cap = captureIo();
  const ctx = { repoRoot, env: backendEnv, homeDir: '/home' };
  return { ...b, ...cap, root, ctx };
}

describe('soro review assign', () => {
  it('calls content_assign_review with the items and the reviewer', async () => {
    const s = setup(() => ({ body: 2 }));
    const code = await main(
      ['review', 'assign', '--items', 'i.1, i.2', '--reviewer', 'rev-zz-01', '--json'],
      s.ctx,
      s.io,
      reviewCommands(s.fetchFn),
    );
    expect(code).toBe(0);
    expect(s.calls[0]).toEqual({
      url: 'https://project.example/rest/v1/rpc/content_assign_review',
      method: 'POST',
      body: { item_ids: ['i.1', 'i.2'], reviewer: 'rev-zz-01' },
    });
    expect(s.last().data).toEqual({ assigned: 2 });
  });

  it('refuses a reviewer that is not a pseudonymous ID', async () => {
    const s = setup();
    expect(
      await main(
        ['review', 'assign', '--items', 'i.1', '--reviewer', 'Jane Doe', '--json'],
        s.ctx,
        s.io,
        reviewCommands(s.fetchFn),
      ),
    ).toBe(2);
    expect(s.calls).toHaveLength(0);
  });

  it("reports the backend's refusal", async () => {
    const s = setup(() => ({ status: 400, body: { message: 'FORBIDDEN' } }));
    expect(
      await main(
        ['review', 'assign', '--items', 'i.1', '--reviewer', 'rev-zz-01', '--json'],
        s.ctx,
        s.io,
        reviewCommands(s.fetchFn),
      ),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('FORBIDDEN');
  });
});

describe('soro review queue', () => {
  it('shows each item in review with its validation result', async () => {
    const s = setup();
    expect(await main(['review', 'queue', '--json'], s.ctx, s.io, reviewCommands(s.fetchFn))).toBe(
      0,
    );
    expect(s.calls[0]!.url).toContain('/rest/v1/content_items?');
    expect(s.calls[0]!.url).toContain('approval_status=eq.in_review');
    expect(s.last().data[0]).toEqual({
      itemId: 'i.1',
      version: 1,
      languageCode: 'zz-rev',
      contentType: 'text',
      text: 'abc',
      status: 'in_review',
      validation: {
        score: 0.8,
        verdict: 'review',
        checks: [
          {
            checkId: 'marks',
            verdict: 'flag',
            score: 0.6,
            details: [{ wordIndex: 1, message: 'missing mark' }],
          },
        ],
      },
    });
  });
});

describe('an item held back by a system fault', () => {
  it('is never in the queue, and the queue says why', async () => {
    const faulty = {
      ...validation,
      checks: [{ ...validation.checks[0]!, checkId: 'schema', verdict: 'fail', score: 0 }],
    };
    const s = setup(() => ({
      body: [
        row(),
        row({
          item_id: 'i.2',
          approval: { status: 'in_review', baseline: 'b', validation: faulty },
        }),
      ],
    }));
    await main(['review', 'queue', '--json'], s.ctx, s.io, reviewCommands(s.fetchFn));
    expect(s.last().data.map((x: { itemId: string }) => x.itemId)).toEqual(['i.1']);
    expect(s.last().warnings).toMatchObject([{ code: 'SYSTEM_FAULT', itemId: 'i.2' }]);
  });
});

describe('soro review decide', () => {
  const decide = (s: ReturnType<typeof setup>, extra: string[]) =>
    main(
      ['review', 'decide', '--item', 'i.1', ...extra, '--content', s.root, '--json'],
      s.ctx,
      s.io,
      reviewCommands(s.fetchFn),
    );

  it('approves with the policy in force from the bundle, and shows the evidence', async () => {
    const s = setup();
    expect(await decide(s, ['--approve', '--note', 'fine'])).toBe(0);
    const rpc = s.calls.find((c) => c.method === 'POST')!;
    expect(rpc.url).toBe('https://project.example/rest/v1/rpc/content_review_decision');
    expect(rpc.body).toEqual({
      item_id: 'i.1',
      version: 1,
      decision: 'approve',
      note: 'fine',
      policy: { policyId: 'zz-rev.approval', policyVersion: 1, mode: 'shadow' },
    });
    expect(s.last().data.item.validation.verdict).toBe('review');
  });

  it('requests changes, which needs a note', async () => {
    const s = setup();
    expect(await decide(s, ['--request-changes'])).toBe(2);
    expect(await decide(s, ['--request-changes', '--note', 'tone on word 2'])).toBe(0);
    expect(s.calls.find((c) => c.method === 'POST')!.body).toMatchObject({
      decision: 'requestChanges',
      note: 'tone on word 2',
    });
  });

  it('needs exactly one decision', async () => {
    const s = setup();
    expect(await decide(s, [])).toBe(2);
    expect(await decide(s, ['--approve', '--request-changes', '--note', 'x'])).toBe(2);
  });

  it('refuses an item whose content type the policy does not declare (no inheritance)', async () => {
    const s = setup((c) =>
      c.method === 'GET' ? { body: [row({ content_type: 'text.word' })] } : { body: null },
    );
    expect(await decide(s, ['--approve'])).toBe(1);
    expect(s.last().errors[0].code).toBe('CONTENT_TYPE_UNDECLARED');
    expect(s.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('reports an unknown item', async () => {
    const s = setup(() => ({ body: [] }));
    expect(await decide(s, ['--approve'])).toBe(1);
    expect(s.last().errors[0].code).toBe('NOT_FOUND');
  });

  it('uses the given version', async () => {
    const s = setup();
    await decide(s, ['--approve', '--version', '1']);
    expect(s.calls[0]!.url).toContain('&version=eq.1');
  });
});

// T257 (TDD): review by sentence and learning item, in two passes (FR-090; contracts/tools-cli.md).
describe('review by sentence and learning item, text then audio (T257)', () => {
  const sentence = {
    sentenceId: 's1',
    unitId: 'u1',
    targetItemId: 't.s1',
    meaningItemId: 'm.s1',
    learningItemIds: ['li.a'],
    targetTileItemIds: ['t.a', 't.b'],
    baseTileItemIds: ['b.x', 'b.y'],
  };
  const learningItem = {
    learningItemId: 'li.a',
    kind: 'word',
    unitId: 'u1',
    formItemIds: ['t.a'],
    meaningItemId: 'm.a',
  };
  const TEXT_PARTS = ['b.x', 'b.y', 'm.s1', 't.a', 't.b', 't.s1'];

  function course(root: string) {
    const courses = path.join(root, 'private-courses');
    const dir = path.join(courses, 'c1');
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'course.json'),
      JSON.stringify({ courseId: 'c1', targetLanguage: 'zz-rev', baseLanguage: 'zz-rev' }),
    );
    writeFileSync(path.join(dir, 'sentences.json'), JSON.stringify([sentence]));
    writeFileSync(path.join(dir, 'learning-items.json'), JSON.stringify([learningItem]));
    return courses;
  }

  /** A backend whose items have the given statuses (default in review) and clips for some parts. */
  function backend(status: Record<string, string> = {}, clips: string[] = [], failOn?: string) {
    const rowFor = (id: string, kind = 'text', over: Record<string, unknown> = {}) =>
      row({
        item_id: id,
        kind,
        content_type: kind,
        approval_status: status[id] ?? 'in_review',
        ...over,
      });
    return (c: Call) => {
      if (c.method === 'GET') {
        const ids = /=in\.\(([^)]*)\)/.exec(decodeURIComponent(c.url))![1]!.split(',');
        if (c.url.includes('sourceItemId')) {
          return {
            body: clips
              .filter((id) => ids.includes(id))
              .map((id) => rowFor(`${id}.audio`, 'audio', { provenance: { sourceItemId: id } })),
          };
        }
        return { body: ids.map((id) => rowFor(id)) };
      }
      const body = c.body as { item_id: string };
      return body.item_id === failOn
        ? { status: 400, body: { message: 'CONFLICT' } }
        : { body: null };
    };
  }

  const run = async (s: ReturnType<typeof setup>, courses: string, args: string[]) =>
    main(
      [...args, '--course', 'c1', '--courses', courses, '--content', s.root, '--json'],
      s.ctx,
      s.io,
      reviewCommands(s.fetchFn),
    );
  const decisions = (s: ReturnType<typeof setup>) =>
    s.calls.filter((c) => c.method === 'POST').map((c) => (c.body as { item_id: string }).item_id);

  it('queue --by sentence --pass text shows every text part together, with its validation', async () => {
    const s = setup(backend());
    expect(
      await run(s, course(s.root), ['review', 'queue', '--by', 'sentence', '--pass', 'text']),
    ).toBe(0);
    const [unit] = s.last().data;
    expect(unit).toMatchObject({ sentenceId: 's1' });
    expect(unit.parts.map((p: { itemId: string }) => p.itemId).sort()).toEqual(TEXT_PARTS);
    expect(unit.parts.find((p: { role: string }) => p.role === 'target')).toMatchObject({
      itemId: 't.s1',
      status: 'in_review',
      validation: { score: 0.8 },
    });
  });

  it('queue --pass audio shows clips only once every text part is approved', async () => {
    const approved = Object.fromEntries(TEXT_PARTS.map((id) => [id, 'approved']));
    const notYet = setup(backend({}, ['t.s1', 't.a']));
    await run(notYet, course(notYet.root), [
      'review',
      'queue',
      '--by',
      'sentence',
      '--pass',
      'audio',
    ]);
    expect(notYet.last().data).toEqual([]);
    const ready = setup(backend(approved, ['t.s1', 't.a']));
    await run(ready, course(ready.root), [
      'review',
      'queue',
      '--by',
      'sentence',
      '--pass',
      'audio',
    ]);
    const [unit] = ready.last().data;
    expect(unit.parts.map((p: { itemId: string; text: string }) => [p.itemId, p.text])).toEqual([
      ['t.s1.audio', 'abc'],
      ['t.a.audio', 'abc'],
    ]);
  });

  it('decide --sentence --pass text records one decision per part in review, except those named', async () => {
    const s = setup(backend({ 'b.x': 'approved' }));
    const code = await run(s, course(s.root), [
      'review',
      'decide',
      '--sentence',
      's1',
      '--pass',
      'text',
      '--approve',
      '--except',
      't.b',
    ]);
    expect(code).toBe(0);
    expect(decisions(s).sort()).toEqual(['b.y', 'm.s1', 't.a', 't.s1']);
    expect(s.calls.find((c) => c.method === 'POST')!.url).toContain(
      '/rest/v1/rpc/content_review_decision',
    );
    expect(s.last().data).toMatchObject({ undecided: ['t.b'] });
  });

  it('a part that fails leaves the rest undone, and says so', async () => {
    const s = setup(backend({}, [], 'm.s1'));
    expect(
      await run(s, course(s.root), [
        'review',
        'decide',
        '--sentence',
        's1',
        '--pass',
        'text',
        '--approve',
      ]),
    ).toBe(1);
    const out = s.last();
    expect(out.errors[0]).toMatchObject({ code: 'CONFLICT', itemId: 'm.s1' });
    expect([...out.data.decided, 'm.s1', ...out.data.undone].sort()).toEqual(TEXT_PARTS);
    expect(decisions(s)).toEqual([...out.data.decided, 'm.s1']);
  });

  it('decide --pass audio is refused until every text part is approved', async () => {
    const s = setup(backend({ 't.s1': 'approved' }, ['t.s1']));
    expect(
      await run(s, course(s.root), [
        'review',
        'decide',
        '--sentence',
        's1',
        '--pass',
        'audio',
        '--approve',
      ]),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('TEXT_NOT_APPROVED');
    expect(decisions(s)).toEqual([]);
  });

  it('decide --learning-item covers its forms and meanings, and its clips in the audio pass', async () => {
    const text = setup(backend());
    await run(text, course(text.root), [
      'review',
      'decide',
      '--learning-item',
      'li.a',
      '--pass',
      'text',
      '--approve',
    ]);
    expect(decisions(text).sort()).toEqual(['m.a', 't.a']);
    const audio = setup(backend({ 't.a': 'approved', 'm.a': 'approved' }, ['t.a']));
    await run(audio, course(audio.root), [
      'review',
      'decide',
      '--learning-item',
      'li.a',
      '--pass',
      'audio',
      '--approve',
    ]);
    expect(decisions(audio)).toEqual(['t.a.audio']);
  });

  /** Draft runs beside the courses root (where `soro draft` writes them), as lib/draft-records.ts
   * reads them: learning item li.d drafted twice, then once more in a run marked superseded. */
  function drafts(courses: string, runs: Record<string, unknown>[]) {
    const dir = path.join(path.dirname(courses), 'drafts', 'c1');
    mkdirSync(dir, { recursive: true });
    for (const r of runs)
      writeFileSync(path.join(dir, `${String(r.runId)}.json`), JSON.stringify(r));
  }
  const draftedLi = (runId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
    runId,
    task: 'draft.item',
    unitId: 'u2',
    createdAt,
    items: [{ itemId: `${runId}.d.form` }, { itemId: `${runId}.d.meaning` }],
    learningItems: [
      {
        learningItemId: 'li.d',
        kind: 'word',
        unitId: 'u2',
        formItemIds: [`${runId}.d.form`],
        meaningItemId: `${runId}.d.meaning`,
      },
    ],
    sentences: [],
    ...extra,
  });

  it('queue --by sentence groups a drafted learning item by its newest run, never a superseded one', async () => {
    const s = setup(backend());
    const courses = course(s.root);
    drafts(courses, [
      draftedLi('r1', '2026-12-27T19:59:58Z'),
      draftedLi('r2', '2026-12-27T20:04:45Z'),
      draftedLi('r3', '2026-12-27T20:10:00Z', { supersededBy: 'r9' }),
    ]);
    expect(await run(s, courses, ['review', 'queue', '--by', 'sentence', '--pass', 'text'])).toBe(
      0,
    );
    const drafted = (
      s.last().data as { learningItemId?: string; unitId: string; parts: { itemId: string }[] }[]
    ).filter((u) => u.learningItemId === 'li.d');
    expect(drafted).toHaveLength(1);
    expect(drafted[0]!.unitId).toBe('u2');
    expect(drafted[0]!.parts.map((p) => p.itemId).sort()).toEqual(['r2.d.form', 'r2.d.meaning']);
    // Course records keep their unit.
    const li = (s.last().data as { learningItemId?: string; unitId: string }[]).find(
      (u) => u.learningItemId === 'li.a',
    );
    expect(li?.unitId).toBe('u1');
  });

  it('decide --learning-item decides a drafted learning item’s newest run', async () => {
    const s = setup(backend());
    const courses = course(s.root);
    drafts(courses, [
      draftedLi('r1', '2026-12-27T19:59:58Z'),
      draftedLi('r2', '2026-12-27T20:04:45Z'),
    ]);
    expect(
      await run(s, courses, [
        'review',
        'decide',
        '--learning-item',
        'li.d',
        '--pass',
        'text',
        '--approve',
      ]),
    ).toBe(0);
    expect(decisions(s).sort()).toEqual(['r2.d.form', 'r2.d.meaning']);
  });

  // 2026-12-29: a redraft of approved words is reviewed while the course keeps the approved ones.
  it('a redraft of a learning item in the course is what the text pass decides', async () => {
    const s = setup(backend());
    const courses = course(s.root);
    drafts(courses, [
      { ...draftedLi('r1', '2026-12-27T10:00:00Z'), learningItems: [learningItem] },
      {
        ...draftedLi('r2', '2026-12-27T20:04:45Z'),
        learningItems: [
          { ...learningItem, formItemIds: ['r2.d.form'], meaningItemId: 'r2.d.meaning' },
        ],
      },
    ]);
    const args = ['review', 'decide', '--learning-item', 'li.a', '--pass', 'text', '--approve'];
    await run(s, courses, args);
    expect(decisions(s).sort()).toEqual(['r2.d.form', 'r2.d.meaning']);
  });

  it('a course record wins over a draft of the same learning item', async () => {
    const s = setup(backend());
    const courses = course(s.root);
    drafts(courses, [
      {
        ...draftedLi('r2', '2026-12-27T20:04:45Z'),
        learningItems: [
          { ...learningItem, formItemIds: ['r2.a.form'], meaningItemId: 'r2.a.meaning' },
        ],
      },
    ]);
    await run(s, courses, [
      'review',
      'decide',
      '--learning-item',
      'li.a',
      '--pass',
      'text',
      '--approve',
    ]);
    expect(decisions(s).sort()).toEqual(['m.a', 't.a']);
  });

  it('an unknown sentence is an error', async () => {
    const s = setup(backend());
    expect(
      await run(s, course(s.root), [
        'review',
        'decide',
        '--sentence',
        'nope',
        '--pass',
        'text',
        '--approve',
      ]),
    ).toBe(1);
    expect(s.last().errors[0].code).toBe('SENTENCE_NOT_FOUND');
  });
});
