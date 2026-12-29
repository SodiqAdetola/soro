// T258 (TDD): `soro content pull` (contracts/tools-cli.md): brings approved items from the backend
// into a course's items.json. Only approved, non-withdrawn items with a valid approval record are
// written; a course directory inside this public repository (except under content/fixtures/) is
// refused; running it twice changes nothing. The backend is a fake fetch: no network.
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main, type Io } from '../src/cli.ts';
import { contentPullCommand } from '../src/commands/content-pull.ts';
import type { FetchFn } from '../src/lib/backend.ts';
import { tempRepo } from './helpers/ai.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const COURSE = 'zz-synthetic-dev';
const backendEnv = {
  SORO_BACKEND_URL: 'https://project.example',
  SORO_BACKEND_PUBLISHABLE_KEY: 'sb_publishable_x',
  SORO_ADMIN_ACCESS_TOKEN: 'admin-token',
};

/** A content_items row as PostgREST returns it, from an item in the course files. */
const row = (i: Json, over: Json = {}) => ({
  item_id: i.itemId,
  version: i.version,
  language_code: i.languageCode,
  kind: i.kind,
  content_type: i.contentType ?? i.kind,
  text: i.text ?? null,
  media_path: i.mediaPath ?? null,
  sha256: i.sha256 ?? null,
  bytes: i.bytes ?? null,
  provenance: i.provenance,
  approval_status: i.approval.status,
  approval: i.approval,
  withdrawn: i.withdrawn,
  ...over,
});

function setup(where: 'fixtures' | 'courses' = 'fixtures') {
  const root = tempRepo();
  const fixtureDir = path.join(root, 'content/fixtures', COURSE);
  let courseDir = fixtureDir;
  if (where === 'courses') {
    courseDir = path.join(root, 'content/courses', COURSE);
    mkdirSync(path.dirname(courseDir), { recursive: true });
    cpSync(fixtureDir, courseDir, { recursive: true });
  }
  const itemsFile = path.join(courseDir, 'items.json');
  const items = () => JSON.parse(readFileSync(itemsFile, 'utf8')) as Json[];
  const original = items();
  const byId = new Map(original.map((i) => [i.itemId, i]));
  let rows: Json[] = [];
  const urls: string[] = [];
  const fetchFn: FetchFn = async (url) => {
    urls.push(url);
    return new Response(JSON.stringify(rows), { status: 200 });
  };
  const out: string[] = [];
  const io: Io = { out: (s) => out.push(s), err: () => {} };
  const ctx = { repoRoot: root, env: backendEnv, homeDir: root };
  const courseDirOut = courseDir;
  const run = (args: string[] = []) =>
    main(['content', 'pull', '--course', COURSE, ...args, '--json'], ctx, io, [
      contentPullCommand(fetchFn),
    ]);
  const result = () =>
    JSON.parse(out.at(-1)!) as { ok: boolean; data?: Json; errors: Json[]; warnings: Json[] };
  return {
    root,
    courseDir: courseDirOut,
    itemsFile,
    items,
    byId,
    urls,
    run,
    result,
    serve: (r: Json[]) => {
      rows = r;
    },
  };
}

describe('soro content pull (T258)', () => {
  it('writes a newer approved version, with its approval record, and asks only for approved items', async () => {
    const s = setup();
    const wB = s.byId.get('zz.wB')!;
    s.serve([row({ ...wB, version: 2 })]);
    expect(await s.run()).toBe(0);
    expect(s.urls[0]).toContain('/rest/v1/content_items?');
    expect(s.urls[0]).toContain('approval_status=eq.approved');
    expect(s.urls[0]).toContain('withdrawn=is.false');
    const written = s.items().find((i) => i.itemId === 'zz.wB')!;
    expect(written.version).toBe(2);
    expect(written.approval).toEqual(wB.approval);
    expect(s.result().data).toMatchObject({ added: 0, updated: 1, unchanged: 0 });
  });

  it('adds a new approved item', async () => {
    const s = setup();
    const wB = s.byId.get('zz.wB')!;
    s.serve([
      row({
        ...wB,
        itemId: 'zz.wNew',
        approval: { ...wB.approval, validation: { ...wB.approval.validation, itemId: 'zz.wNew' } },
      }),
    ]);
    expect(await s.run()).toBe(0);
    expect(s.items().some((i) => i.itemId === 'zz.wNew')).toBe(true);
    expect(s.result().data).toMatchObject({ added: 1 });
  });

  it('never writes an unapproved, withdrawn or invalidly approved item', async () => {
    const s = setup();
    const before = readFileSync(s.itemsFile, 'utf8');
    const wB = s.byId.get('zz.wB')!;
    s.serve([
      row({ ...wB, version: 3 }, { approval_status: 'in_review' }),
      row({ ...wB, version: 4 }, { withdrawn: true }),
      row({
        ...wB,
        version: 5,
        approval: { ...wB.approval, policy: { ...wB.approval.policy, policyVersion: 99 } },
      }),
    ]);
    expect(await s.run()).toBe(0);
    expect(readFileSync(s.itemsFile, 'utf8')).toBe(before);
    expect(
      s
        .result()
        .warnings.map((w) => w.code)
        .sort(),
    ).toEqual(['APPROVAL_INVALID', 'ITEM_NOT_APPROVED', 'ITEM_WITHDRAWN']);
  });

  it('is idempotent', async () => {
    const s = setup();
    s.serve([row({ ...s.byId.get('zz.wB')!, version: 2 })]);
    await s.run();
    const once = readFileSync(s.itemsFile, 'utf8');
    expect(await s.run()).toBe(0);
    expect(readFileSync(s.itemsFile, 'utf8')).toBe(once);
    expect(s.result().data).toMatchObject({ added: 0, updated: 0, unchanged: 1 });
  });

  it('keeps a newer local version, and items the backend does not list', async () => {
    const s = setup();
    const before = s.items();
    const wB = s.byId.get('zz.wB')!;
    const local = before.map((i) => (i.itemId === 'zz.wB' ? { ...i, version: 7 } : i));
    writeFileSync(s.itemsFile, JSON.stringify(local, null, 2) + '\n');
    s.serve([row({ ...wB, version: 2 })]);
    await s.run();
    expect(s.items().find((i) => i.itemId === 'zz.wB')!.version).toBe(7);
    expect(s.items()).toHaveLength(before.length);
  });

  it('refuses a course directory inside this public repository, outside content/fixtures/', async () => {
    const s = setup('courses');
    s.serve([row({ ...s.byId.get('zz.wB')!, version: 2 })]);
    const code = await main(
      [
        'content',
        'pull',
        '--course',
        COURSE,
        '--courses',
        path.join(s.root, 'content/courses'),
        '--json',
      ],
      { repoRoot: s.root, env: backendEnv, homeDir: s.root },
      { out: () => {}, err: () => {} },
      [contentPullCommand(async () => new Response('[]'))],
    );
    expect(code).toBe(1);
    expect(s.items().find((i) => i.itemId === 'zz.wB')!.version).toBe(1);
  });
});

// T297 (TDD): approved drafted records come into the course files (FR-090). `soro draft` writes
// each run's learning items, sentences and alternatives to `<drafts>/<courseId>/<runId>.json`; a
// record is brought in only when every content item it references is approved, not withdrawn and
// validly approved, a learning item is one of its plan unit's target items, and a sentence passes
// the core checks against the course. Local records are never replaced or dropped.
describe('content pull: drafted records (T297)', () => {
  /** A backend row for a new approved item, its approval record copied from `like`. */
  const approved = (
    s: ReturnType<typeof setup>,
    itemId: string,
    text: string,
    like: string,
    over: Json = {},
  ) => {
    const base = s.byId.get(like)!;
    return row({
      ...base,
      itemId,
      text,
      audioItemId: undefined,
      approval: { ...base.approval, validation: { ...base.approval.validation, itemId } },
      ...over,
    });
  };
  const textOf = (s: ReturnType<typeof setup>, id: string) => s.byId.get(id)!.text as string;
  const readJson = (s: ReturnType<typeof setup>, f: string) =>
    JSON.parse(readFileSync(path.join(s.courseDir, f), 'utf8')) as Json[];

  /** A plan (the parts the pull reads), drafted items served as approved, and one run file. */
  function drafted(run: Json, serveOver: (s: ReturnType<typeof setup>) => Json[] = () => []) {
    const s = setup();
    writeFileSync(
      path.join(s.courseDir, 'plan.json'),
      JSON.stringify({
        courseId: COURSE,
        sections: [
          {
            sectionId: 'a1',
            order: 1,
            units: [
              { unitId: 'u1', order: 1, targetItems: [] },
              { unitId: 'u2', order: 2, targetItems: [] },
            ],
          },
          {
            sectionId: 'a1b',
            order: 2,
            units: [{ unitId: 'u3', order: 1, targetItems: [{ learningItemId: 'li.wI' }] }],
          },
        ],
      }),
    );
    const iText = '\u05E4\u05E4';
    s.serve([
      approved(s, 'zz.wI', iText, 'zz.wB'),
      approved(s, 'en.wI', 'test word I', 'en.wB'),
      approved(s, 'zz.p6', iText + textOf(s, 'zz.wA'), 'zz.wB'),
      approved(s, 'en.p6', 'test phrase IA', 'en.wB'),
      approved(s, 'en.tile.IA', 'IA', 'en.wB'),
      approved(s, 'en.p6b', 'test phrase I A', 'en.wB'),
      ...serveOver(s),
    ]);
    const drafts = mkdtempSync(path.join(tmpdir(), 'soro-drafts-'));
    mkdirSync(path.join(drafts, COURSE));
    writeFileSync(path.join(drafts, COURSE, 'run1.json'), JSON.stringify(run));
    return { s, drafts };
  }
  const liI = {
    learningItemId: 'li.wI',
    kind: 'phrase',
    unitId: 'u3',
    formItemIds: ['zz.wI'],
    meaningItemId: 'en.wI',
    prerequisites: [],
  };
  const sP6 = {
    sentenceId: 's.p6',
    unitId: 'u3',
    targetItemId: 'zz.p6',
    meaningItemId: 'en.p6',
    acceptedTargetItemIds: [],
    acceptedMeaningItemIds: [],
    learningItemIds: ['li.wI', 'li.wA'],
    targetTileItemIds: ['zz.wI', 'zz.wA'],
    baseTileItemIds: ['en.tile.test', 'en.tile.phrase', 'en.tile.IA'],
  };
  const runOf = (over: Json) => ({
    runId: 'run1',
    courseId: COURSE,
    task: 'draft.item',
    unitId: 'u3',
    promptRef: { id: 'draft.item', version: '1' },
    createdAt: '2026-12-05T10:00:00Z',
    items: [],
    learningItems: [],
    sentences: [],
    alternatives: [],
    notes: [],
    ...over,
  });

  it('brings in a learning item and a sentence whose items are all approved', async () => {
    const { s, drafts } = drafted(runOf({ learningItems: [liI], sentences: [sP6] }));
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readJson(s, 'learning-items.json').find((l) => l.learningItemId === 'li.wI')).toEqual(
      liI,
    );
    expect(readJson(s, 'sentences.json').find((x) => x.sentenceId === 's.p6')).toEqual(sP6);
    expect(s.result().data).toMatchObject({
      records: { learningItems: 1, sentences: 1, alternatives: 0 },
    });
  });

  it('leaves out and reports a record with an item that is not approved', async () => {
    const { s, drafts } = drafted(
      runOf({ learningItems: [{ ...liI, meaningItemId: 'en.wMissing' }] }),
    );
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readJson(s, 'learning-items.json').some((l) => l.learningItemId === 'li.wI')).toBe(
      false,
    );
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({
        code: 'RECORD_NOT_READY',
        learningItemId: 'li.wI',
        itemId: 'en.wMissing',
      }),
    );
  });

  it("refuses a learning item that is not one of its plan unit's target items", async () => {
    const { s, drafts } = drafted(runOf({ learningItems: [{ ...liI, unitId: 'u2' }] }));
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readJson(s, 'learning-items.json').some((l) => l.learningItemId === 'li.wI')).toBe(
      false,
    );
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'RECORD_NOT_IN_PLAN', learningItemId: 'li.wI' }),
    );
  });

  it('leaves out a sentence that fails the core checks against the course', async () => {
    const bad = { ...sP6, learningItemIds: ['li.wI'] }; // A's word is not covered
    const { s, drafts } = drafted(runOf({ learningItems: [liI], sentences: [bad] }));
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readJson(s, 'sentences.json').some((x) => x.sentenceId === 's.p6')).toBe(false);
    expect(s.result().warnings).toContainEqual(
      expect.objectContaining({ code: 'SENTENCE_CHECK_FAILED', sentenceId: 's.p6' }),
    );
  });

  it('adds accepted answers to the right list by direction', async () => {
    const { s, drafts } = drafted(
      runOf({
        learningItems: [liI],
        sentences: [sP6],
        alternatives: [
          { sentenceId: 's.p6', direction: 'targetToBase', itemIds: ['en.p6b'] },
          { learningItemId: 'li.wA', direction: 'targetToBase', itemIds: ['en.wI'] },
        ],
      }),
    );
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(
      readJson(s, 'sentences.json').find((x) => x.sentenceId === 's.p6')!.acceptedMeaningItemIds,
    ).toEqual(['en.p6b']);
    expect(
      readJson(s, 'learning-items.json').find((l) => l.learningItemId === 'li.wA')!
        .acceptedMeaningItemIds,
    ).toEqual(['en.wI']);
  });

  it('is idempotent, never replaces or drops a local record, and writes a file only when it changes', async () => {
    const local = { ...liI, formItemIds: ['zz.wA'] };
    const { s, drafts } = drafted(runOf({ learningItems: [liI], sentences: [sP6] }));
    const lif = path.join(s.courseDir, 'learning-items.json');
    writeFileSync(
      lif,
      JSON.stringify([...readJson(s, 'learning-items.json'), local], null, 2) + '\n',
    );
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readJson(s, 'learning-items.json').find((l) => l.learningItemId === 'li.wI')).toEqual(
      local,
    );
    const before = readFileSync(lif, 'utf8');
    const sentences = readFileSync(path.join(s.courseDir, 'sentences.json'), 'utf8');
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readFileSync(lif, 'utf8')).toBe(before);
    expect(readFileSync(path.join(s.courseDir, 'sentences.json'), 'utf8')).toBe(sentences);
    expect(readJson(s, 'learning-items.json').some((l) => l.learningItemId === 'li.wA')).toBe(true);
  });

  // Spec 002 (added 2026-12-27): a unit drafted again after its first draft was approved leaves
  // two approved runs of the same records. Only the newer one's content items and records come in.
  it("never writes a superseded run's content items, even approved ones, nor its records", async () => {
    const newer = runOf({
      runId: 'run2',
      createdAt: '2026-12-05T11:00:00Z',
      items: [{ itemId: 'zz.wI' }, { itemId: 'en.wI' }],
      learningItems: [liI],
    });
    const { s, drafts } = drafted(
      runOf({
        supersededBy: 'run2',
        items: [{ itemId: 'zz.old.wI' }, { itemId: 'en.old.wI' }],
        learningItems: [{ ...liI, formItemIds: ['zz.old.wI'], meaningItemId: 'en.old.wI' }],
      }),
      (s) => [
        approved(s, 'zz.old.wI', '\u05E4\u05E4', 'zz.wB'),
        approved(s, 'en.old.wI', 'test word I', 'en.wB'),
      ],
    );
    writeFileSync(path.join(drafts, COURSE, 'run2.json'), JSON.stringify(newer));
    expect(await s.run(['--drafts', drafts])).toBe(0);
    const ids = s.items().map((i) => i.itemId);
    expect(ids).toContain('zz.wI');
    expect(ids).not.toContain('zz.old.wI');
    expect(ids).not.toContain('en.old.wI');
    expect(ids.filter((id) => id === 'zz.wI')).toHaveLength(1);
    const lis = readJson(s, 'learning-items.json').filter((l) => l.learningItemId === 'li.wI');
    expect(lis).toEqual([liI]);
    expect(s.result().data).toMatchObject({ superseded: 2, records: { learningItems: 1 } });
    // Running it again changes nothing.
    const before = readFileSync(s.itemsFile, 'utf8');
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(readFileSync(s.itemsFile, 'utf8')).toBe(before);
  });

  // 2026-12-29: a redraft of approved words replaces them only once all of it is approved.
  describe('redrafts of approved items', () => {
    const newLi = { ...liI, formItemIds: ['zz.new.wI'], meaningItemId: 'en.new.wI' };
    const newRows = (s: ReturnType<typeof setup>) => [
      approved(s, 'zz.new.wI', '\u05E4\u05E5', 'zz.wB'),
      approved(s, 'en.new.wI', 'test word I2', 'en.wB'),
    ];
    const first = runOf({
      supersededBy: 'run2',
      items: [{ itemId: 'zz.wI' }, { itemId: 'en.wI' }],
      learningItems: [liI],
    });
    const second = runOf({
      runId: 'run2',
      createdAt: '2026-12-05T11:00:00Z',
      items: [{ itemId: 'zz.new.wI' }, { itemId: 'en.new.wI' }],
      learningItems: [newLi],
    });
    const li = (s: ReturnType<typeof setup>) =>
      readJson(s, 'learning-items.json').filter((l) => l.learningItemId === 'li.wI');

    it('the approved words come in, and stay, while the redraft waits for review', async () => {
      const { s, drafts } = drafted(first, (s) => [newRows(s)[0]!]);
      writeFileSync(path.join(drafts, COURSE, 'run2.json'), JSON.stringify(second));
      for (let i = 0; i < 2; i++) {
        expect(await s.run(['--drafts', drafts])).toBe(0);
        expect(li(s)).toEqual([liI]);
        expect(s.items().map((x) => x.itemId)).toEqual(expect.arrayContaining(['zz.wI', 'en.wI']));
        expect(s.result().warnings).toContainEqual(
          expect.objectContaining({ code: 'RECORD_NOT_READY', itemId: 'en.new.wI' }),
        );
      }
    });

    it('once all of it is approved the redraft takes their place, once', async () => {
      const { s, drafts } = drafted(first);
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(li(s)).toEqual([liI]);
      writeFileSync(path.join(drafts, COURSE, 'run2.json'), JSON.stringify(second));
      s.serve([
        approved(s, 'zz.wI', '\u05E4\u05E4', 'zz.wB'),
        approved(s, 'en.wI', 'test word I', 'en.wB'),
        ...newRows(s),
      ]);
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(li(s)).toEqual([newLi]);
      expect(s.result().data).toMatchObject({ records: { learningItems: 1, replaced: 1 } });
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(li(s)).toEqual([newLi]);
      expect(s.result().data).toMatchObject({ records: { learningItems: 0, replaced: 0 } });
    });

    it('a mistaken redraft, marked replaced by the approved run, changes nothing', async () => {
      const { s, drafts } = drafted({ ...first, supersededBy: undefined }, newRows);
      writeFileSync(
        path.join(drafts, COURSE, 'run2.json'),
        JSON.stringify({ ...second, supersededBy: 'run1' }),
      );
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(li(s)).toEqual([liI]);
      expect(s.items().map((x) => x.itemId)).not.toContain('zz.new.wI');
    });

    it('replaced sentences leave only once every sentence that replaces them is approved', async () => {
      const sNew = { ...sP6, sentenceId: 's.new', targetItemId: 'zz.p6n', meaningItemId: 'en.p6n' };
      const old = runOf({ supersededBy: 'run2', learningItems: [liI], sentences: [sP6] });
      const { s, drafts } = drafted({ ...old, supersededBy: undefined });
      expect(await s.run(['--drafts', drafts])).toBe(0);
      const inCourse = () =>
        readJson(s, 'sentences.json')
          .map((x) => x.sentenceId as string)
          .filter((x) => x === 's.p6' || x === 's.new');
      expect(inCourse()).toEqual(['s.p6']);
      writeFileSync(path.join(drafts, COURSE, 'run1.json'), JSON.stringify(old));
      writeFileSync(
        path.join(drafts, COURSE, 'run2.json'),
        JSON.stringify(
          runOf({ runId: 'run2', createdAt: '2026-12-05T11:00:00Z', sentences: [sNew] }),
        ),
      );
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(inCourse()).toEqual(['s.p6']);
      s.serve([
        approved(s, 'zz.p6n', '\u05E4\u05E4' + textOf(s, 'zz.wA'), 'zz.wB'),
        approved(s, 'en.p6n', 'test phrase IA', 'en.wB'),
      ]);
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(inCourse()).toEqual(['s.new']);
    });
  });

  // 2026-12-29: approved clips reach the course with their files, linked from their text.
  describe('approved clips', () => {
    const wav = Buffer.from('RIFF-a-clip');
    const clipRow = (s: ReturnType<typeof setup>, over: Json = {}) => {
      const like = [...s.byId.values()].find((i) => i.kind === 'audio')!;
      const itemId = (over.itemId as string | undefined) ?? 'zz.wI.audio';
      return row({
        ...like,
        itemId,
        version: 1,
        text: '\u05E4\u05E4',
        mediaPath: `media/${itemId}.v1.wav`,
        sha256: createHash('sha256').update(wav).digest('hex'),
        bytes: wav.length,
        provenance: { ...like.provenance, sourceItemId: 'zz.wI', sourceItemVersion: 1 },
        approval: {
          ...like.approval,
          validation: { ...like.approval.validation, itemId, itemVersion: 1 },
        },
        ...over,
      });
    };
    const withClip = (over: Json = {}, file: Buffer | null = wav) => {
      const d = drafted(runOf({ learningItems: [liI] }), (s) => [clipRow(s, over)]);
      mkdirSync(path.join(d.drafts, COURSE, 'media'), { recursive: true });
      if (file) writeFileSync(path.join(d.drafts, COURSE, 'media/zz.wI.audio.v1.wav'), file);
      return d;
    };
    const textItem = (s: ReturnType<typeof setup>) => s.items().find((i) => i.itemId === 'zz.wI')!;

    it('come in with their file, and the text says which clip speaks it', async () => {
      const { s, drafts } = withClip();
      expect(await s.run(['--drafts', drafts])).toBe(0);
      const clip = s.items().find((i) => i.itemId === 'zz.wI.audio')!;
      expect(clip).toMatchObject({ bytes: wav.length, mediaPath: 'media/zz.wI.audio.v1.wav' });
      expect(readFileSync(path.join(s.courseDir, clip.mediaPath))).toEqual(wav);
      expect(textItem(s).audioItemId).toBe('zz.wI.audio');
      expect(s.result().data).toMatchObject({ clips: { added: 1, linked: 1 } });
      const before = readFileSync(s.itemsFile, 'utf8');
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(readFileSync(s.itemsFile, 'utf8')).toBe(before);
    });

    it.each([
      ['is missing', null, 'MEDIA_NOT_FOUND'],
      ['is not the approved one', Buffer.from('another'), 'MEDIA_HASH_MISMATCH'],
    ])('stay out, and say so, when the file %s', async (_, file, code) => {
      const { s, drafts } = withClip({}, file);
      expect(await s.run(['--drafts', drafts])).toBe(0);
      expect(s.items().some((i) => i.itemId === 'zz.wI.audio')).toBe(false);
      expect(textItem(s).audioItemId).toBeUndefined();
      expect(s.result().warnings).toContainEqual(
        expect.objectContaining({ code, itemId: 'zz.wI.audio' }),
      );
    });

    it('a clip of other words, or of a text not in the course, is left out', async () => {
      for (const over of [{ text: 'other' }, { sourceless: true }]) {
        const { s, drafts } = withClip(over.text ? { text: over.text } : {});
        if (!over.text) {
          const r = clipRow(s);
          s.serve([{ ...r, provenance: { ...r.provenance, sourceItemId: 'zz.gone' } }]);
        }
        expect(await s.run(['--drafts', drafts])).toBe(0);
        expect(s.items().some((i) => i.itemId === 'zz.wI.audio')).toBe(false);
        expect(existsSync(path.join(s.courseDir, 'media/zz.wI.audio.v1.wav'))).toBe(false);
      }
    });
  });

  it('starts from an empty items.json when the course has none yet', async () => {
    const { s, drafts } = drafted(runOf({ learningItems: [liI] }));
    const kept = s.items().length;
    rmSync(s.itemsFile);
    expect(await s.run(['--drafts', drafts])).toBe(0);
    expect(s.items().length).toBeGreaterThan(0);
    expect(s.items().length).toBeLessThan(kept + 10);
    expect(readJson(s, 'learning-items.json').some((l) => l.learningItemId === 'li.wI')).toBe(true);
  });
});
