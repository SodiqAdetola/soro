// `soro status --course <id> [--unit <id>]` (spec 002 T059; contracts/tools-cli-additions.md;
// data-model.md `CourseStatus`; research D11). Per unit: how many learning items, sentences and
// clips are in each review state, whether its spot check covers what it has now, its released
// pack version, and whether it is ready for a prod build. Read-only: the course from the private
// repository, item states from `content_items` (RLS applies, so a reviewer sees their languages).
//
// Counting (data-model.md "CourseStatus"):
// - a learning item or sentence is counted once, under its least advanced part, in the order
//   changes requested, drafted, in review (auto_checked or in_review), approved; a part with no
//   record yet counts as drafted;
// - an approved one is `voiced` when every clip of its target text is approved; a language with no
//   text-to-speech voice has no clips, so its approved content is voiced as it stands;
// - `released`: voiced, in a unit that has a released pack (pack-versions.json);
// - clips: the clip each target text stands on (clip-takes.ts), by its own state (approved, then released).
// `sectionLevel` is the section's CEFR level: course.json's for a generated unit, the spine
// section's for a plan unit not generated yet (absent when the spine cannot be read).
// `sentencePlan` (2026-12-28), for a unit in the plan: how many sentences it should have, and how
// many are enough, by the plan's sentence rules.
// Added 2026-12-29:
// - `heldBack`: items, sentences and clips with a part a system fault holds back (`soro faults
//   list`). They are in no other count, since nobody is to review, correct or draft them again.
// - `redrafts`: learning items approved in the course that have a newer draft in review.
// - `texts`: the unit's goal and scenario, for a unit in the plan.
// - `lessons`: `none` until `soro course generate` makes them, `outOfDate` once it would make
//   others from what is approved now; `lessonsBlocked` says why none can be made.
// `ready` is what `pack build --env prod` asks of the unit: everything voiced, a spot check that
// covers its current scope (lib/spot-check.ts, the build's own rule) and, for a designed course,
// its section's design approved.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  coursePlanSchema,
  enoughSentences,
  isSectionApproved,
  planUnitsInOrder,
  sentenceRulesFor,
  spineSchema,
  spotCheckCoverage,
  wasSectionApproved,
  type CefrLevel,
  type CoursePlan,
  type SpotCheck,
} from '@soro/content-schema';
import { get, getAll, type FetchFn } from '../lib/backend.ts';
import { failed, UsageError, type Command, type Outcome } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import { currentDraftRecords, readDraftRuns, redraftsOf, UNDECIDED } from '../lib/draft-records.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import { languageHasVoices } from '../lib/voices.ts';
import { standingClips } from '../lib/clip-takes.ts';
import { readCourseForSpotCheck, unitScope } from '../lib/spot-check.ts';
import { unitsWithTexts, unitTextIds } from '../lib/unit-texts.ts';
import { generateCourse, loadGenerationInput } from './course-generate.ts';
import { readTemplates } from './templates.ts';

type Raw = Record<string, unknown>;
type Row = {
  item_id: string;
  version: number;
  approval_status: string;
  kind: string;
  withdrawn?: boolean;
  provenance: { sourceItemId?: string; sourceItemVersion?: number } | null;
};

export type StateCounts = {
  drafted: number;
  inReview: number;
  changesRequested: number;
  approved: number;
  voiced: number;
  released: number;
};

type Bucket = keyof StateCounts;
const ORDER: Bucket[] = [
  'changesRequested',
  'drafted',
  'inReview',
  'approved',
  'voiced',
  'released',
];

const bucketOf = (status: string | undefined): Bucket =>
  status === 'changes_requested'
    ? 'changesRequested'
    : status === 'auto_checked' || status === 'in_review'
      ? 'inReview'
      : status === 'approved'
        ? 'approved'
        : 'drafted';

const zero = (): StateCounts => ({
  drafted: 0,
  inReview: 0,
  changesRequested: 0,
  approved: 0,
  voiced: 0,
  released: 0,
});

const least = (bs: Bucket[]): Bucket =>
  bs.reduce((a, b) => (ORDER.indexOf(b) < ORDER.indexOf(a) ? b : a), 'released' as Bucket);

const readList = (dir: string, f: string): Raw[] =>
  existsSync(path.join(dir, f))
    ? (JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Raw[])
    : [];

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** The latest row of each item, or the clip each text stands on (clip-takes.ts), read in chunks so
 * the URLs stay short. */
async function latest(
  fetchFn: FetchFn,
  ctx: Parameters<Command['run']>[1],
  list: string[],
  clips: boolean,
): Promise<{ ok: true; rows: Map<string, Row> } | { ok: false; outcome: Outcome }> {
  const rows = new Map<string, Row>();
  const unique = [...new Set(list)];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100).join(',');
    const filter = clips
      ? `&kind=eq.audio&provenance->>sourceItemId=in.(${chunk})`
      : `&item_id=in.(${chunk})`;
    const r = await get(
      fetchFn,
      ctx,
      `/rest/v1/content_items?select=item_id,version,approval_status,kind,provenance,withdrawn${filter}&order=item_id,version.desc`,
    );
    if (!r.ok) return r;
    if (clips) {
      for (const [key, row] of standingClips(r.data as Row[])) rows.set(key, row);
      continue;
    }
    for (const row of r.data as Row[]) {
      const prev = rows.get(row.item_id);
      if (!prev || row.version > prev.version) rows.set(row.item_id, row);
    }
  }
  return { ok: true, rows };
}

export function statusCommand(fetchFn: FetchFn): Command {
  return {
    name: 'status',
    summary:
      'Per unit: items, sentences and clips by review state, spot-check coverage, released pack version and whether it is ready for a prod build.',
    usage:
      'soro status --course <id> [--unit <id>] [--spine <file>] [--courses <dir>] [--drafts <dir>] [--content <dir>]',
    options: {
      course: { type: 'string' },
      unit: { type: 'string' },
      spine: { type: 'string' },
      courses: { type: 'string' },
      drafts: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx): Promise<Outcome> {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      const root = contentRoot(values, ctx);
      const dir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!dir) return failed('COURSE_NOT_FOUND', values.course);
      const course = JSON.parse(readFileSync(path.join(dir, 'course.json'), 'utf8')) as {
        courseId: string;
        targetLanguage: string;
        baseLanguage: string;
        sections: {
          sectionId: string;
          cefrLevel?: CefrLevel;
          designHash?: string;
          units: { unitId: string; canDoItemId?: string }[];
        }[];
      };
      const hasAudio = languageHasVoices(root, course.targetLanguage);
      // The course's records, then the drafted ones not in it yet (the newest run of each,
      // superseded runs left out), so a drafted unit's content is counted while in review.
      const courseLearning = readList(dir, 'learning-items.json');
      const courseSentences = readList(dir, 'sentences.json');
      const drafts = draftsRoot(values, ctx);
      const runsDir = drafts.ok ? path.join(drafts.dir, course.courseId) : undefined;
      const runs = runsDir ? readDraftRuns(runsDir) : [];
      const current = currentDraftRecords(runs);
      const redrafts = [...redraftsOf(courseLearning as never, runs).values()].map(
        (r) => r as unknown as Raw,
      );
      const madeTexts = runsDir ? unitsWithTexts(runsDir) : new Map<string, string[]>();
      const known = (list: Raw[], key: string) => new Set(list.map((o) => String(o[key])));
      const learning = [
        ...courseLearning,
        ...[...current.learningItems.values()]
          .map((d) => d.record as unknown as Raw)
          .filter((r) => !known(courseLearning, 'learningItemId').has(String(r.learningItemId))),
      ];
      const sentences = [
        ...courseSentences,
        ...[...current.sentences.values()]
          .map((d) => d.record as unknown as Raw)
          .filter((r) => !known(courseSentences, 'sentenceId').has(String(r.sentenceId))),
      ];
      const localItems = new Map(readList(dir, 'items.json').map((i) => [String(i.itemId), i]));
      const plan = existsSync(path.join(dir, 'plan.json'))
        ? (JSON.parse(readFileSync(path.join(dir, 'plan.json'), 'utf8')) as {
            sections: { sectionId: string; approvals?: unknown[] }[];
          })
        : undefined;
      const packs = existsSync(path.join(dir, 'pack-versions.json'))
        ? ((
            JSON.parse(readFileSync(path.join(dir, 'pack-versions.json'), 'utf8')) as {
              packs: Record<string, { version: number }>;
            }
          ).packs ?? {})
        : {};
      const spot = readCourseForSpotCheck(dir);

      const partsOf = (o: Raw, kind: 'learningItem' | 's') =>
        kind === 'learningItem'
          ? {
              text: [
                ...ids(o.formItemIds),
                String(o.meaningItemId),
                ...ids(o.acceptedMeaningItemIds),
              ],
              target: ids(o.formItemIds),
            }
          : {
              text: [
                String(o.targetItemId),
                String(o.meaningItemId),
                ...ids(o.acceptedTargetItemIds),
                ...ids(o.acceptedMeaningItemIds),
                ...ids(o.targetTileItemIds),
                ...ids(o.baseTileItemIds),
              ],
              target: [
                String(o.targetItemId),
                ...ids(o.acceptedTargetItemIds),
                ...ids(o.targetTileItemIds),
              ],
            };

      const wanted = (u: string) => values.unit === undefined || values.unit === u;
      // The plan's units in plan order (FR-012: a unit of an approved plan section can be drafted
      // before it is generated): a unit already in course.json keeps its course entry; one not
      // generated yet is listed from the plan, its section approved only as it stands with its
      // spine section (as `soro draft` checks). Course units not in the plan follow.
      const generated = course.sections.flatMap((s) =>
        s.units.map((u) => ({ ...u, section: s, planned: undefined })),
      );
      const plannedUnits = plannedFrom(dir, values, ctx);
      const byId = new Map(generated.map((u) => [u.unitId, u]));
      const units = plannedUnits
        ? [
            ...plannedUnits.map((p) => byId.get(p.unitId) ?? { ...p.unit, planned: p }),
            ...generated.filter((u) => !plannedUnits.some((p) => p.unitId === u.unitId)),
          ]
        : generated;
      const owners = [
        ...learning.map((o) => ({ o, kind: 'learningItem' as const })),
        ...sentences.map((o) => ({ o, kind: 's' as const })),
      ].filter(({ o }) => wanted(String(o.unitId)));
      const goalIds = (u: string) => Object.values(unitTextIds(course.baseLanguage, u));
      const textIds = [
        ...owners.flatMap(({ o, kind }) => partsOf(o, kind).text),
        ...redrafts
          .filter((o) => wanted(String(o.unitId)))
          .flatMap((o) => partsOf(o, 'learningItem').text),
        ...units
          .filter((u) => wanted(u.unitId) && madeTexts.has(u.unitId))
          .flatMap((u) => goalIds(u.unitId)),
      ];
      const targetIds = owners.flatMap(({ o, kind }) => partsOf(o, kind).target);
      const text = await latest(fetchFn, ctx, textIds, false);
      if (!text.ok) return text.outcome;
      const clips = hasAudio
        ? await latest(fetchFn, ctx, targetIds, true)
        : { ok: true as const, rows: new Map<string, Row>() };
      if (!clips.ok) return clips.outcome;
      const faulty = await openFaults(fetchFn, ctx, [course.targetLanguage, course.baseLanguage]);
      const isHeld = (row: Row | undefined) =>
        !!row && UNDECIDED.has(row.approval_status) && faulty.has(`${row.item_id}@${row.version}`);
      const lessonsOf = lessonStates(dir, root, values, ctx);

      const out = units
        .filter((u) => wanted(u.unitId))
        .map((u) => {
          const unitPacks = Object.entries(packs).filter(
            ([id]) => id.split('.').at(-2) === u.unitId,
          );
          const packVersion = unitPacks.length
            ? Math.max(...unitPacks.map(([, p]) => p.version))
            : undefined;
          const sentencePlan = plannedUnits?.find((p) => p.unitId === u.unitId)?.sentencePlan;
          const counts = { items: zero(), sentences: zero(), clips: zero() };
          const heldBack = { items: 0, sentences: 0, clips: 0 };
          let allVoiced = true;
          const clipSeen = new Set<string>();
          for (const { o, kind } of owners.filter(({ o }) => String(o.unitId) === u.unitId)) {
            const p = partsOf(o, kind);
            if (p.text.some((id) => isHeld(text.rows.get(id)))) {
              heldBack[kind === 'learningItem' ? 'items' : 'sentences']++;
              allVoiced = false;
              continue;
            }
            let b = least(p.text.map((id) => bucketOf(text.rows.get(id)?.approval_status)));
            if (b === 'approved') {
              const voiced = p.target.every(
                (id) => clips.rows.get(id)?.approval_status === 'approved',
              );
              if (!hasAudio || voiced) b = packVersion !== undefined ? 'released' : 'voiced';
            }
            if (b !== 'voiced' && b !== 'released') allVoiced = false;
            counts[kind === 'learningItem' ? 'items' : 'sentences'][b]++;
            for (const id of p.target) {
              const c = clips.rows.get(id);
              if (!c || clipSeen.has(c.item_id)) continue;
              clipSeen.add(c.item_id);
              if (isHeld(c)) {
                heldBack.clips++;
                continue;
              }
              let cb = bucketOf(c.approval_status);
              if (cb === 'approved' && packVersion !== undefined) cb = 'released';
              counts.clips[cb]++;
            }
          }
          const checks = (spot.checks as SpotCheck[]).filter((c) => c.unitId === u.unitId);
          const last = checks.sort((a, b) => a.at.localeCompare(b.at)).at(-1);
          const covers =
            spotCheckCoverage(unitScope(spot, u.unitId), spot.checks as SpotCheck[]).status ===
            'covered';
          const status = (id: string) => text.rows.get(id)?.approval_status;
          const more = {
            ...(heldBack.items + heldBack.sentences + heldBack.clips ? { heldBack } : {}),
            ...(plannedUnits?.some((p) => p.unitId === u.unitId)
              ? { texts: textsState(goalIds(u.unitId).map(status)) }
              : {}),
            redrafts: redrafts.filter(
              (o) =>
                String(o.unitId) === u.unitId &&
                partsOf(o, 'learningItem').text.some((id) =>
                  ['auto_checked', 'in_review'].includes(status(id) ?? ''),
                ),
            ).length,
            lessons: lessonsOf(u.unitId, !u.planned),
          };
          if (u.planned) {
            return {
              unitId: u.unitId,
              title: u.planned.title,
              sectionId: u.planned.sectionId,
              ...(u.planned.level ? { sectionLevel: u.planned.level } : {}),
              sectionApproved: u.planned.approved,
              generated: false,
              ...more,
              counts,
              ...(sentencePlan ? { sentencePlan } : {}),
              spotCheck: { ...(last ? { at: last.at } : {}), coversCurrentScope: covers },
              released: packVersion !== undefined ? { packVersion } : {},
              ready: false,
            };
          }
          const ps = plan?.sections.find((s) => s.sectionId === u.section.sectionId);
          const sectionApproved = !plan
            ? true
            : !!ps &&
              typeof u.section.designHash === 'string' &&
              wasSectionApproved(
                ps as Parameters<typeof wasSectionApproved>[0],
                u.section.designHash,
              );
          const canDo = u.canDoItemId ? localItems.get(u.canDoItemId)?.text : undefined;
          return {
            unitId: u.unitId,
            title: typeof canDo === 'string' ? canDo : u.unitId,
            sectionId: u.section.sectionId,
            ...(u.section.cefrLevel ? { sectionLevel: u.section.cefrLevel } : {}),
            sectionApproved,
            generated: true,
            ...more,
            counts,
            ...(sentencePlan ? { sentencePlan } : {}),
            spotCheck: { ...(last ? { at: last.at } : {}), coversCurrentScope: covers },
            released: packVersion !== undefined ? { packVersion } : {},
            ready: allVoiced && covers && sectionApproved,
          };
        });
      return {
        ok: true,
        data: {
          courseId: course.courseId,
          languageCode: course.targetLanguage,
          units: out,
          ...(plannedUnits && !readTemplates(root)?.templates.length
            ? { lessonsBlocked: 'templates' }
            : {}),
        },
        errors: [],
        warnings: [],
      };
    },
  };
}

/** The unit's goal and scenario together: their least advanced state; `none` until made. */
function textsState(statuses: (string | undefined)[]) {
  if (statuses.every((s) => s === 'approved')) return 'approved';
  if (statuses.some((s) => s === undefined)) return 'none';
  if (statuses.some((s) => s === 'changes_requested')) return 'changesRequested';
  return statuses.some((s) => s === 'drafted') ? 'drafted' : 'inReview';
}

/** The item versions a system fault holds back. A database from before 0016_system_faults.sql has
 * no such table: nothing is held back there, and `soro doctor` says it is behind. */
async function openFaults(
  fetchFn: FetchFn,
  ctx: Parameters<Command['run']>[1],
  languages: string[],
): Promise<Set<string>> {
  const r = await getAll(
    fetchFn,
    ctx,
    `/rest/v1/content_item_faults?select=item_id,version&resolved_at=is.null&language_code=in.(${languages.map(encodeURIComponent).join(',')})&order=id`,
  );
  return new Set(
    r.ok
      ? (r.data as { item_id: string; version: number }[]).map((x) => `${x.item_id}@${x.version}`)
      : [],
  );
}

/** Whether each unit's lessons are made and still what would be made from the approved content. A
 * course without a plan is hand-made: its lessons are its own. */
function lessonStates(
  dir: string,
  root: string,
  values: Parameters<Command['run']>[0],
  ctx: Parameters<Command['run']>[1],
): (unitId: string, generated: boolean) => 'none' | 'made' | 'outOfDate' {
  let fresh: ReturnType<typeof generateCourse> | undefined;
  let input: ReturnType<typeof loadGenerationInput> | undefined;
  return (unitId, generated) => {
    if (!generated) return 'none';
    if (!existsSync(path.join(dir, 'plan.json'))) return 'made';
    if (!input) {
      const spine = spineFile(values, ctx, dir);
      input = spine.ok
        ? loadGenerationInput(dir, root, spine.file)
        : failed(spine.code, spine.message);
      if (!('ok' in input)) fresh = generateCourse(input);
    }
    if (!fresh || 'ok' in input || fresh.errors.some((e) => e.unitId === unitId))
      return 'outOfDate';
    const of = (files: { lessons: Raw[]; exercises: unknown[] }) => {
      const lessons = files.lessons.filter((l) => l.unitId === unitId);
      const used = new Set(lessons.flatMap((l) => ids(l.exerciseIds)));
      return JSON.stringify([
        lessons,
        (files.exercises as Raw[]).filter((e) => used.has(String(e.exerciseId))),
      ]);
    };
    return of(fresh) === of(input) ? 'made' : 'outOfDate';
  };
}

type Planned = {
  unitId: string;
  /** The unit's can-do, from the plan. */
  title: string;
  sectionId: string;
  /** Approved as it stands with its spine section (the check `soro draft` makes). */
  approved: boolean;
  /** The spine section's CEFR level. */
  level?: CefrLevel;
  /** The sentences the plan wants for the unit, and how many are enough. */
  sentencePlan: { target: number; enough: number };
};

/** The course plan's units in plan order, or undefined with no (valid) plan.json. */
function plannedFrom(
  dir: string,
  values: Parameters<Command['run']>[0],
  ctx: Parameters<Command['run']>[1],
): (Planned & { unit: { unitId: string } })[] | undefined {
  const file = path.join(dir, 'plan.json');
  if (!existsSync(file)) return undefined;
  const plan = coursePlanSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!plan.success) return undefined;
  const found = spineFile(values, ctx, dir);
  const spine = found.ok
    ? spineSchema.safeParse(JSON.parse(readFileSync(found.file, 'utf8')))
    : undefined;
  const spineSectionOf = (section: CoursePlan['sections'][number]) =>
    spine?.success
      ? spine.data.sections.find((s) => s.spineSectionId === section.spineSectionId)
      : undefined;
  const approved = (section: CoursePlan['sections'][number]) => {
    const spineSection = spineSectionOf(section);
    return (
      !!spineSection && isSectionApproved(spineSection) && isSectionApproved(section, spineSection)
    );
  };
  return planUnitsInOrder(plan.data).map((u) => {
    const section = plan.data.sections.find((s) => s.sectionId === u.sectionId)!;
    const { target } = sentenceRulesFor(plan.data, u);
    return {
      unitId: u.unitId,
      unit: { unitId: u.unitId },
      title: u.canDo,
      sectionId: u.sectionId,
      approved: approved(section),
      level: spineSectionOf(section)?.cefrLevel,
      sentencePlan: { target, enough: enoughSentences(target) },
    };
  });
}
