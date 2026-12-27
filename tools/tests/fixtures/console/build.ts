// The review console's end-to-end fixture set (spec 002 T030). Built into a temporary directory
// outside this repository on every run, because drafts and courses are private content and may
// not live in the public repository (paths.ts; SC-009). Everything is the zz-synthetic dev
// course (Principle I); no credential of any kind.
//
// Units and their states (seeded into the fake backend's `content_items`):
//   u1  text review: li.wA–li.wC and sentence s.p1 in review; li.wD changes requested; li.wE and
//       li.wF drafted; their clips stay approved from the fixture
//   u2  audio review: text approved; three takes of zz.aG (versions 2–4) in review, version 3 a
//       trimmed word clip whose master is in the clip cache; version 1 approved
//   u3  everything approved and voiced, released (pack-versions.json), spot-checked
// Problem reports: two open reports on l1.e03 (one typed answer), one on l4.e03.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCourseForSpotCheck, unitScope } from '../../../src/lib/spot-check.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const source = path.join(repoRoot, 'content/fixtures/zz-synthetic-dev');
export const COURSE_ID = 'zz-synthetic-dev';
export const LANGUAGE = 'zz-synthetic';

export type Row = {
  item_id: string;
  version: number;
  language_code: string;
  kind: string;
  content_type: string;
  text: string | null;
  media_path: string | null;
  approval_status: string;
  approval: Record<string, unknown>;
  provenance: Record<string, unknown>;
  withdrawn: boolean;
};

export type Report = {
  reportId: string;
  exerciseId: string;
  languageCode: string;
  courseId: string;
  lessonId: string;
  itemIds: string[];
  reason: string;
  typedAnswer: string | null;
  at: string;
  status: 'open' | 'resolved';
};

export type ConsoleFixtures = {
  base: string;
  courses: string;
  drafts: string;
  cache: string;
  rows: Row[];
  reports: Report[];
};

type Item = {
  itemId: string;
  version: number;
  languageCode: string;
  kind: string;
  contentType?: string;
  text?: string;
  mediaPath?: string;
  provenance: Record<string, unknown>;
  approval: Record<string, unknown> & { status: string };
  withdrawn: boolean;
};

const json = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as unknown;
const fp = (n: number) => n.toString(16).padStart(64, 'c');

const rowOf = (i: Item, status = i.approval.status): Row => ({
  item_id: i.itemId,
  version: i.version,
  language_code: i.languageCode,
  kind: i.kind,
  content_type: i.contentType ?? i.kind,
  text: i.text ?? null,
  media_path: i.mediaPath ?? null,
  approval_status: status,
  approval: { ...i.approval, status },
  provenance: i.provenance,
  withdrawn: i.withdrawn,
});

export function buildConsoleFixtures(
  base = mkdtempSync(path.join(tmpdir(), 'soro-console-e2e-')),
): ConsoleFixtures {
  const courses = path.join(base, 'courses');
  const drafts = path.join(base, 'drafts');
  const cache = path.join(base, 'cache');
  cpSync(source, path.join(courses, COURSE_ID), { recursive: true });
  cpSync(path.join(repoRoot, 'content/fixtures/spine'), path.join(base, 'spine'), {
    recursive: true,
  });
  mkdirSync(path.join(drafts, COURSE_ID, 'media'), { recursive: true });
  mkdirSync(cache, { recursive: true });

  // u3 is spot-checked, covering its whole current scope.
  const courseDir = path.join(courses, COURSE_ID);
  const scope = unitScope(readCourseForSpotCheck(courseDir), 'u3');
  const checks = readCourseForSpotCheck(courseDir).checks.filter((c) => c.unitId !== 'u3');
  writeFileSync(
    path.join(courseDir, 'spot-checks.json'),
    JSON.stringify(
      [
        ...checks,
        {
          unitId: 'u3',
          reviewerId: 'rev-zz-01',
          at: '2026-12-21T12:00:00Z',
          learningItemIds: scope.learningItemIds,
          sentenceIds: scope.sentenceIds,
          audioItemIds: scope.audioItemIds,
          result: 'passed',
          sameAsApprover: false,
        },
      ],
      null,
      2,
    ),
  );

  const items = json(path.join(source, 'items.json')) as Item[];
  const learning = json(path.join(source, 'learning-items.json')) as {
    learningItemId: string;
    formItemIds: string[];
    meaningItemId: string;
  }[];
  const partsOf = (ids: string[]) =>
    learning
      .filter((l) => ids.includes(l.learningItemId))
      .flatMap((l) => [...l.formItemIds, l.meaningItemId]);
  const status = new Map<string, string>();
  for (const id of partsOf(['li.wA', 'li.wB', 'li.wC'])) status.set(id, 'in_review');
  for (const id of ['zz.p1', 'en.p1']) status.set(id, 'in_review');
  for (const id of partsOf(['li.wD'])) status.set(id, 'changes_requested');
  for (const id of partsOf(['li.wE', 'li.wF'])) status.set(id, 'drafted');
  const rows = items.map((i) => rowOf(i, status.get(i.itemId) ?? i.approval.status));

  // u2: three takes of zz.aG, versions 2–4, version 3 trimmed from a master in the cache.
  const clip = items.find((i) => i.itemId === 'zz.aG')!;
  const takes: Item[] = [2, 3, 4].map((version, t) => ({
    ...clip,
    version,
    mediaPath: `media/zz.aG.v${version}.m4a`,
    provenance: {
      ...clip.provenance,
      take: { index: t + 1, of: 3 },
      fingerprint: fp(version),
      ...(version === 3
        ? {
            trim: {
              method: 'carrierPause',
              sourceSeconds: 2.4,
              pauseStartSec: 0.9,
              pauseEndSec: 1.2,
              cutSec: 1.05,
              fadeMs: 10,
            },
          }
        : {}),
    },
    approval: { ...clip.approval, status: 'in_review' },
  }));
  const clipBytes = readFileSync(path.join(source, clip.mediaPath!));
  for (const t of takes) {
    writeFileSync(path.join(drafts, COURSE_ID, t.mediaPath!), clipBytes);
    rows.push(rowOf(t));
  }
  writeFileSync(
    path.join(drafts, COURSE_ID, 'e2e-takes.json'),
    JSON.stringify(
      {
        runId: 'e2e-takes',
        courseId: COURSE_ID,
        task: 'tts',
        createdAt: '2026-12-20T12:00:00Z',
        items: takes,
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(cache, `${fp(3)}.m4a`), clipBytes);
  writeFileSync(
    path.join(cache, `${fp(3)}.json`),
    JSON.stringify({ fingerprint: fp(3), mimeType: 'audio/m4a' }),
  );

  const reports: Report[] = [
    {
      reportId: '3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f',
      exerciseId: 'l1.e03',
      languageCode: LANGUAGE,
      courseId: COURSE_ID,
      lessonId: 'l1',
      itemIds: ['en.wA', 'zz.wA'],
      reason: 'correctRejected',
      typedAnswer: 'בכ',
      at: '2026-12-20',
      status: 'open',
    },
    {
      reportId: '9b1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6',
      exerciseId: 'l1.e03',
      languageCode: LANGUAGE,
      courseId: COURSE_ID,
      lessonId: 'l1',
      itemIds: ['en.wA', 'zz.wA'],
      reason: 'other',
      typedAnswer: null,
      at: '2026-12-21',
      status: 'open',
    },
    {
      reportId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d',
      exerciseId: 'l4.e03',
      languageCode: LANGUAGE,
      courseId: COURSE_ID,
      lessonId: 'l4',
      itemIds: ['en.wG', 'zz.wG'],
      reason: 'audioWrong',
      typedAnswer: null,
      at: '2026-12-22',
      status: 'open',
    },
  ];
  return { base, courses, drafts, cache, rows, reports };
}
