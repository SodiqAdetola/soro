// `soro unit texts --course <id> --unit <id>` (added 2026-12-29): makes the unit's goal and scenario
// content items from its approved plan section and submits them for review (lib/unit-texts.ts). No
// AI. Texts already waiting or approved are left as they are; `toReview` lists those not approved.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  coursePlanSchema,
  isSectionApproved,
  planUnitsInOrder,
  spineSchema,
  type ContentItem,
} from '@soro/content-schema';
import type { FetchFn } from '../lib/backend.ts';
import { bundleInvalid, loadBundle } from '../lib/bundle.ts';
import { failed, UsageError, type Command } from '../lib/command.ts';
import { spineFile } from '../lib/content-roots.ts';
import { latestItems, UNDECIDED } from '../lib/draft-records.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import { submitDraftFile } from '../lib/submit-draft.ts';
import { UNIT_TEXTS_TASK, unitTextIds } from '../lib/unit-texts.ts';

export function unitTextsCommand(fetchFn: FetchFn, now: () => Date = () => new Date()): Command {
  return {
    name: 'unit texts',
    summary:
      'Make a unit’s goal and scenario items from its approved plan and submit them for review. No AI.',
    usage:
      'soro unit texts --course <id> --unit <id> [--spine <file>] [--drafts <dir>] [--courses <dir>] [--content <dir>]',
    options: {
      course: { type: 'string' },
      unit: { type: 'string' },
      spine: { type: 'string' },
      drafts: { type: 'string' },
      courses: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      if (typeof values.course !== 'string') throw new UsageError('--course is required');
      if (typeof values.unit !== 'string') throw new UsageError('--unit is required');
      const root = contentRoot(values, ctx);
      const courseDir = findCourseDir(root, values.course, coursesRoot(values, ctx));
      if (!courseDir) return failed('COURSE_NOT_FOUND', values.course);
      const drafts = draftsRoot(values, ctx);
      if (!drafts.ok) return failed(drafts.code, drafts.message);
      const nothing = { ok: true, data: { submitted: 0, toReview: [] }, errors: [], warnings: [] };
      const planFile = path.join(courseDir, 'plan.json');
      // A hand-made course has its own.
      if (!existsSync(planFile)) return nothing;
      const plan = coursePlanSchema.safeParse(JSON.parse(readFileSync(planFile, 'utf8')));
      if (!plan.success) return failed('PLAN_SCHEMA', plan.error.issues[0]?.message ?? 'invalid');
      const unit = planUnitsInOrder(plan.data).find((u) => u.unitId === values.unit);
      if (!unit) return failed('UNIT_NOT_FOUND', values.unit);
      const found = spineFile(values, ctx, courseDir);
      if (!found.ok) return failed(found.code, found.message);
      const spine = spineSchema.safeParse(JSON.parse(readFileSync(found.file, 'utf8')));
      if (!spine.success) return failed('SPINE_SCHEMA', 'spine.json');
      const section = plan.data.sections.find((s) => s.sectionId === unit.sectionId)!;
      const spineSection = spine.data.sections.find(
        (s) => s.spineSectionId === section.spineSectionId,
      );
      if (
        !spineSection ||
        !isSectionApproved(spineSection) ||
        !isSectionApproved(section, spineSection)
      ) {
        return failed('DESIGN_NOT_APPROVED', section.sectionId);
      }
      const { baseLanguage } = JSON.parse(
        readFileSync(path.join(courseDir, 'course.json'), 'utf8'),
      ) as { baseLanguage: string };
      const base = loadBundle(root, baseLanguage, { requireProfile: true });
      if (!base.ok) return bundleInvalid(base);

      const id = unitTextIds(baseLanguage, unit.unitId);
      const latest = await latestItems(fetchFn, ctx, [id.goal, id.scenario]);
      if (!latest.ok) return latest.outcome;
      const statuses = [id.goal, id.scenario].map((i) => latest.items.get(i)?.status);
      const waiting = [id.goal, id.scenario].filter((_, i) => statuses[i] !== 'approved');
      const toReview = (ids: string[], submitted: number) => ({
        ok: true,
        data: { submitted, toReview: ids },
        errors: [],
        warnings: [],
      });
      if (statuses.every((s) => s === 'approved')) return nothing;
      if (statuses.every((s) => s === 'approved' || s === 'in_review')) return toReview(waiting, 0);

      const createdAt = now().toISOString();
      const item = (itemId: string, text: string) =>
        ({
          itemId,
          version: 1,
          languageCode: baseLanguage,
          kind: 'text',
          text: text.normalize('NFC'),
          provenance: {
            origin: 'humanAuthored',
            // Who approved the plan's words.
            author: section.approvals.at(-1)!.approvedBy,
            createdAt,
          },
          approval: { status: 'drafted', baseline: base.value.profile!.reviewBaseline },
          withdrawn: false,
        }) as ContentItem;
      const runId = `texts.${unit.unitId}`;
      const dir = path.join(drafts.dir, values.course);
      mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${runId}.json`);
      if (statuses.some((s) => !s || !UNDECIDED.has(s)) || !existsSync(file)) {
        writeFileSync(
          file,
          JSON.stringify(
            {
              runId,
              courseId: values.course,
              task: UNIT_TEXTS_TASK,
              unitId: unit.unitId,
              createdAt,
              items: [item(id.goal, unit.canDo), item(id.scenario, unit.scenario)],
            },
            null,
            2,
          ) + '\n',
        );
      }
      const r = await submitDraftFile(fetchFn, ctx, file);
      if (!r.ok) return r.outcome;
      return { ...toReview(waiting, r.value.submitted), warnings: r.warnings };
    },
  };
}
