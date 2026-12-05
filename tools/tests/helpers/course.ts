// Writes a small valid course to a temporary directory for pack-build tests. Each test changes
// one thing. Target-language strings are made-up test words, never real course content.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readCourseForSpotCheck, unitScope } from '../../src/lib/spot-check.ts';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

/** A short placeholder clip (the dev fixture's, an English voice; content/fixtures/README.md). */
export const TEST_CLIP = readFileSync(
  path.resolve(import.meta.dirname, '../../../content/fixtures/yo-from-en-dev/media/clipA.m4a'),
);

/** A 1x1 lossless WebP. */
export const TINY_WEBP = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64');

/** A human approval under the language's v1 `shadow` policy, with core-check results (T171). */
export const approval = (itemId: string, languageCode: string, contentType = 'text'): Json => ({
  status: 'approved',
  baseline: 'Standard Yoruba',
  validation: {
    runId: `test.${itemId}.v1`,
    itemId,
    itemVersion: 1,
    at: '2026-11-28T12:00:00Z',
    score: 1,
    verdict: 'approve',
    checks: ['nfc', 'schema', 'marks', 'lexicon'].map((checkId) => ({
      checkId,
      adapter: 'core',
      adapterVersion: '1',
      verdict: 'pass',
      score: 1,
    })),
  },
  approver: { kind: 'human', reviewerId: 'test-reviewer' },
  policy: { policyId: `${languageCode}.approval`, policyVersion: 1, contentType, mode: 'shadow' },
  approvedAt: '2026-11-28T12:00:00Z',
});
const provenance = {
  origin: 'humanAuthored',
  author: 'test-author',
  createdAt: '2026-11-28T12:00:00Z',
};

/** Audio is always AI-synthesised from its text item (T233; no recordings). */
export const synthesizedProvenance = (sourceItemId: string, text: string): Json => ({
  origin: 'aiSynthesized',
  provider: 'fixture',
  model: 'fixture-tts',
  voiceId: 'fixture-voice',
  voiceName: 'Fixture Voice',
  voiceLocale: 'und',
  settings: {},
  speechInput: { kind: 'text' },
  sourceItemId,
  sourceItemVersion: 1,
  fingerprint: sha256(`fixture-tts\u0000${text}`),
  createdAt: '2026-11-28T12:00:00Z',
});

export const textItem = (itemId: string, text: string, languageCode = 'yo'): Json => ({
  itemId,
  version: 1,
  languageCode,
  kind: 'text',
  text,
  provenance,
  approval: approval(itemId, languageCode),
  withdrawn: false,
});

export const exercise = (exerciseId: string, over: Json = {}): Json => ({
  exerciseId,
  type: 'chooseTranslation',
  direction: 'targetToBase',
  modality: 'readWrite',
  promptItemIds: ['yo.w1'],
  optionItemIds: ['en.w1', 'en.w2'],
  accepted: [{ text: 'test word one', itemId: 'en.w1' }],
  dependsOnItemIds: ['yo.w1', 'en.w1', 'en.w2'],
  practises: ['li.w1'],
  ...over,
});

export type CourseFiles = {
  course: Json;
  lessons: Json[];
  exercises: Json[];
  items: Json[];
  learningItems: Json[];
  tips: Json[];
  /** `sentences.json`; null leaves the file out (a build without it fails, T263). */
  sentences?: Json[] | null;
  media: Record<string, Uint8Array>;
  /** False: write the items as they are, without adding clips (tests of missing audio). */
  clips?: boolean;
  /** False: write no spot checks. By default every unit has one, so a prod build passes (T278). */
  spotChecks?: boolean;
};

/** Adds a clip for `textItemId` (an approved `audio` item with the same text) and links it. */
export function addClip(c: CourseFiles, textItemId: string, clipId = `${textItemId}.clip`): void {
  const item = c.items.find((i) => i.itemId === textItemId)!;
  const mediaPath = `media/${clipId}.m4a`;
  c.media[mediaPath] = TEST_CLIP;
  item.audioItemId = clipId;
  if (c.items.some((i) => i.itemId === clipId)) return;
  c.items.push({
    itemId: clipId,
    version: 1,
    languageCode: item.languageCode,
    kind: 'audio',
    text: item.text,
    mediaPath,
    sha256: sha256(TEST_CLIP),
    bytes: TEST_CLIP.length,
    provenance: synthesizedProvenance(textItemId, String(item.text)),
    approval: approval(clipId, item.languageCode, 'audio'),
    withdrawn: false,
  });
}

/** Every target-language text item gets its clip, as the pack builder requires (FR-082; T236),
 * except a sentence with a blank, which is not spoken. Items that share a text share one clip. */
function withClips(c: CourseFiles): void {
  if (c.clips === false) return;
  const byText = new Map<string, string>();
  for (const i of [...c.items]) {
    if (i.kind !== 'text' || i.languageCode !== c.course.targetLanguage) continue;
    if (i.audioItemId !== undefined || String(i.text).includes('___')) continue;
    const key = String(i.text).normalize('NFC');
    addClip(c, i.itemId, byText.get(key));
    byText.set(key, i.audioItemId);
  }
}

/** Exercise IDs of a pool lesson. */
export const poolIds = (lessonId: string, n: number) =>
  Array.from({ length: n }, (_, i) => `${lessonId}.p${i + 1}`);

export function defaultCourse(n = 10): CourseFiles {
  const ids = Array.from({ length: n }, (_, i) => `ex${i + 1}`);
  return {
    course: {
      courseId: 'yo-from-en-test',
      targetLanguage: 'yo',
      baseLanguage: 'en',
      version: '1.0.0',
      // The fixture spine (content/fixtures/spine/spine.json), passed by the tests as --spine.
      spineId: 'fixture-spine',
      sections: [
        {
          sectionId: 's1',
          order: 1,
          cefrLevel: 'A1',
          // The section review node (FR-103), after the section's last unit.
          reviewLessonId: 'sr1',
          units: [
            {
              unitId: 'u1',
              order: 1,
              stage: 'recognition',
              canDoItemId: 'en.cando.u1',
              scenarioItemId: 'en.scenario.u1',
              spineUnitId: 'fx.u1',
              keyPhraseIds: ['li.w1'],
              // The review node is last (FR-093).
              lessons: ['l1', 'r1'],
              reviewLessonId: 'r1',
            },
          ],
        },
      ],
    },
    lessons: [
      { lessonId: 'l1', unitId: 'u1', order: 1, exerciseIds: ids },
      // Pools: the unit's review node presents 10; the section review node the spine's 20.
      {
        lessonId: 'r1',
        kind: 'review',
        unitId: 'u1',
        order: 2,
        exerciseIds: poolIds('r1', 10),
        presentCount: 10,
      },
      {
        lessonId: 'sr1',
        kind: 'sectionReview',
        sectionId: 's1',
        order: 1,
        exerciseIds: poolIds('sr1', 20),
        presentCount: 20,
      },
    ],
    // The first exercise introduces li.w1; the rest practise it (teach before test, FR-071).
    exercises: [
      ...ids.map((id, i) => exercise(id, i === 0 ? { introduces: ['li.w1'] } : {})),
      ...[...poolIds('r1', 10), ...poolIds('sr1', 20)].map((id) => exercise(id)),
    ],
    items: [
      textItem('yo.w1', 'b\u00E0\u1E63\u1ECD\u0301'),
      textItem('en.w1', 'test word one', 'en'),
      textItem('en.w2', 'test word two', 'en'),
      textItem('en.unused', 'not in any exercise', 'en'),
      textItem('en.cando.u1', 'test can-do statement', 'en'),
      textItem('en.scenario.u1', 'test scenario', 'en'),
    ],
    learningItems: [
      {
        learningItemId: 'li.w1',
        // A phrase: a course starts with useful phrases (FR-089), and needs no sentence.
        kind: 'phrase',
        unitId: 'u1',
        formItemIds: ['yo.w1'],
        meaningItemId: 'en.w1',
      },
    ],
    tips: [],
    sentences: [],
    media: {},
  };
}

/** Adds an image item backed by `bytes` (default: a tiny WebP). */
export function addImage(c: CourseFiles, itemId: string, bytes: Uint8Array = TINY_WEBP): void {
  const mediaPath = `media/${itemId}.webp`;
  c.media[mediaPath] = bytes;
  c.items.push({
    itemId,
    version: 1,
    languageCode: 'yo',
    kind: 'image',
    mediaPath,
    sha256: sha256(bytes),
    bytes: bytes.length,
    provenance,
    approval: approval(itemId, 'yo', 'image'),
    withdrawn: false,
  });
}

export function writeCourse(
  c: CourseFiles,
  root = mkdtempSync(path.join(tmpdir(), 'soro-course-')),
): string {
  withClips(c);
  const dir = path.join(root, c.course.courseId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'course.json'), JSON.stringify(c.course, null, 2));
  writeFileSync(path.join(dir, 'lessons.json'), JSON.stringify(c.lessons, null, 2));
  writeFileSync(path.join(dir, 'exercises.json'), JSON.stringify(c.exercises, null, 2));
  writeFileSync(path.join(dir, 'items.json'), JSON.stringify(c.items, null, 2));
  writeFileSync(path.join(dir, 'learning-items.json'), JSON.stringify(c.learningItems, null, 2));
  writeFileSync(path.join(dir, 'tips.json'), JSON.stringify(c.tips, null, 2));
  if (c.sentences !== null) {
    writeFileSync(path.join(dir, 'sentences.json'), JSON.stringify(c.sentences ?? [], null, 2));
  }
  for (const [rel, bytes] of Object.entries(c.media)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), bytes);
  }
  if (c.spotChecks !== false) {
    const read = readCourseForSpotCheck(dir);
    const checks = read.unitIds.map((unitId) => {
      const s = unitScope(read, unitId);
      return {
        unitId,
        reviewerId: 'rev-xx-99',
        at: '2026-12-05T00:00:00Z',
        learningItemIds: s.learningItemIds,
        sentenceIds: s.sentenceIds,
        audioItemIds: s.audioItemIds,
        result: 'passed',
        sameAsApprover: false,
      };
    });
    writeFileSync(path.join(dir, 'spot-checks.json'), JSON.stringify(checks, null, 2));
  }
  return dir;
}

/** Adds a Tip to unit u1, with its title, an explanation and a target-language example. */
export function addTip(
  c: CourseFiles,
  over: Json = {},
  explanation = 'test tip explanation',
): void {
  c.items.push(
    textItem('en.tip.title', 'test tip title', 'en'),
    textItem('en.tip.body', explanation, 'en'),
  );
  c.tips.push({
    tipId: 'tip1',
    unitId: 'u1',
    showAtUnitStart: true,
    titleItemId: 'en.tip.title',
    blocks: [
      { kind: 'explanation', itemId: 'en.tip.body' },
      { kind: 'example', itemId: 'yo.w1' },
    ],
    ...over,
  });
  c.course.sections[0].units[0].tipIds = ['tip1'];
}

/** Adds unit u2 (spine unit fx.u2) with one 10-exercise lesson l2. Its first exercise introduces
 * li.w2, a phrase; `earlier` of the others also practise li.w1 from u1, which u2 recycles and
 * uses in its sentence st2 (planned recycling, FR-104). */
export function addRecyclingUnit(c: CourseFiles, earlier: number): void {
  c.course.sections[0].units.push({
    unitId: 'u2',
    order: 2,
    stage: 'mixed',
    canDoItemId: 'en.cando.u1',
    scenarioItemId: 'en.scenario.u1',
    spineUnitId: 'fx.u2',
    recycledItemIds: ['li.w1'],
    keyPhraseIds: ['li.w2'],
    lessons: ['l2', 'r2'],
    reviewLessonId: 'r2',
  });
  c.learningItems.push({
    learningItemId: 'li.w2',
    kind: 'phrase',
    unitId: 'u2',
    formItemIds: ['yo.w1'],
    meaningItemId: 'en.w2',
  });
  const ids = Array.from({ length: 10 }, (_, i) => `u2ex${i + 1}`);
  c.lessons.push({ lessonId: 'l2', unitId: 'u2', order: 1, exerciseIds: ids });
  // u2's review node, and the section review node now covers li.w2 too.
  const review = poolIds('r2', 10);
  c.lessons.push({
    lessonId: 'r2',
    kind: 'review',
    unitId: 'u2',
    order: 2,
    exerciseIds: review,
    presentCount: 10,
  });
  for (const id of review) c.exercises.push(exercise(id, { practises: ['li.w2'] }));
  c.exercises.find((e) => e.exerciseId === 'sr1.p1')!.practises = ['li.w2'];
  ids.forEach((id, i) =>
    c.exercises.push(
      exercise(id, {
        practises: i >= 10 - earlier ? ['li.w2', 'li.w1'] : ['li.w2'],
        ...(i === 0 ? { introduces: ['li.w2'] } : {}),
      }),
    ),
  );
  (c.sentences ??= []).push({
    sentenceId: 'st2',
    unitId: 'u2',
    targetItemId: 'yo.w1',
    meaningItemId: 'en.w2',
    learningItemIds: ['li.w2', 'li.w1'],
    targetTileItemIds: ['yo.w1'],
    baseTileItemIds: ['en.w2'],
  });
}
