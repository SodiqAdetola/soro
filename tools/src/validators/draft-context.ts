// What a drafted item is for, so `soro check` can judge it (added 2026-12-29): the plan's fixed
// form of a learning item, a sentence's taught words and forms of respect, and a clip's file. It is
// read from the drafts and courses folders; without them those checks are not made (and a clip,
// whose file cannot then be read, is not checked at all).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  coursePlanSchema,
  planUnitsInOrder,
  type ContentItem,
  type LanguageProfile,
  type LearningItem,
  type Sentence,
} from '@soro/content-schema';
import { loadBundle } from '../lib/bundle.ts';
import type { Context, Values } from '../lib/command.ts';
import { currentDraftRecords, readDraftRuns } from '../lib/draft-records.ts';
import { contentRoot, coursesRoot, draftsRoot, findCourseDir } from '../lib/paths.ts';
import { planFormCheck, respectFormsCheck, sentenceChecks } from './core.ts';
import type { CheckResult } from './interface.ts';

const list = <T>(file: string): T[] =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T[]) : [];

export type DraftContext = {
  /** False when no drafts folder is known: a clip's file cannot be looked for. */
  readsMedia: boolean;
  media: (mediaPath: string) => Uint8Array | undefined;
  /** The quality checks of a text item that depend on what it was drafted for. */
  checks: (item: ContentItem) => CheckResult[];
};

/** `approved` gives the approved text of an item, before what a run file says. */
export function draftContext(
  values: Values,
  ctx: Context,
  profile: LanguageProfile,
  approved: (itemId: string) => string | undefined,
): DraftContext {
  const drafts = draftsRoot(values, ctx);
  if (!drafts.ok || !existsSync(drafts.dir)) {
    return { readsMedia: false, media: () => undefined, checks: () => [] };
  }
  const root = contentRoot(values, ctx);
  const courseIds = readdirSync(drafts.dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const forms = new Map<string, string | undefined>();
  const sentences = new Map<string, (text: string) => CheckResult[]>();
  for (const id of courseIds) {
    const courseDir = findCourseDir(root, id, coursesRoot(values, ctx));
    if (!courseDir) continue;
    const course = JSON.parse(readFileSync(path.join(courseDir, 'course.json'), 'utf8')) as {
      targetLanguage: string;
      baseLanguage: string;
    };
    if (course.targetLanguage !== profile.languageCode) continue;
    const planFile = path.join(courseDir, 'plan.json');
    const plan = existsSync(planFile)
      ? coursePlanSchema.safeParse(JSON.parse(readFileSync(planFile, 'utf8')))
      : undefined;
    const base = loadBundle(root, course.baseLanguage);
    if (!plan?.success || !base.ok || !base.value.profile) continue;
    const units = planUnitsInOrder(plan.data);
    const fixed = new Map(
      units.flatMap((u) => u.targetItems.map((t) => [t.learningItemId, t.form] as const)),
    );
    const runs = readDraftRuns(path.join(drafts.dir, id));
    const current = currentDraftRecords(runs);
    const items = new Map(
      list<ContentItem>(path.join(courseDir, 'items.json')).map((i) => [i.itemId, i.text]),
    );
    const text = (itemId: string) =>
      approved(itemId) ??
      [...runs]
        .reverse()
        .find((r) => r.texts.has(itemId))
        ?.texts.get(itemId) ??
      items.get(itemId);
    // Drafted again or not, an item's drafted and approved forms are both taught.
    const learningItems = new Map<string, LearningItem>(
      list<LearningItem>(path.join(courseDir, 'learning-items.json')).map((l) => [
        l.learningItemId,
        l,
      ]),
    );
    for (const { record } of current.learningItems.values()) {
      const has = learningItems.get(record.learningItemId);
      learningItems.set(record.learningItemId, {
        ...record,
        formItemIds: [...new Set([...record.formItemIds, ...(has?.formItemIds ?? [])])],
      });
      const [form] = record.formItemIds;
      if (form) forms.set(form, fixed.get(record.learningItemId));
    }
    const baseProfile = base.value.profile;
    const all = [...learningItems.values()];
    const unitOrder = units.map((u) => u.unitId);
    for (const { record } of current.sentences.values()) {
      sentences.set(record.targetItemId, (own) => [
        // Its tiles are content pull's and `soro doctor`'s to check: a reviewer's own correction
        // leaves them behind, which is no fault of the corrected text.
        ...sentenceChecks(record as Sentence, {
          text: (i) => (i === record.targetItemId ? own : text(i)),
          learningItems: all,
          unitOrder,
          target: profile,
          base: baseProfile,
        }).filter((c) => c.checkId === 'sentence-words'),
        respectFormsCheck(own, profile),
      ]);
    }
  }
  return {
    readsMedia: true,
    media: (mediaPath) => {
      for (const id of courseIds) {
        const dir = path.join(drafts.dir, id);
        const file = path.resolve(dir, mediaPath);
        if (file.startsWith(dir + path.sep) && existsSync(file)) return readFileSync(file);
      }
      return undefined;
    },
    checks: (item) => {
      if (item.kind !== 'text' || !item.text) return [];
      const fixed = forms.get(item.itemId);
      return [
        ...(fixed !== undefined ? [planFormCheck(item.text, fixed)] : []),
        ...(sentences.get(item.itemId)?.(item.text) ?? []),
      ];
    },
  };
}
