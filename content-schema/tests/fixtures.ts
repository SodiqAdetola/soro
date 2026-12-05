// Minimal valid objects for schema tests. Each test clones one and breaks a single field.
// Target-language strings are made-up test values, never real course content.

export const clone = <T>(v: T): T => structuredClone(v);

export const validProfile = () => ({
  languageCode: 'xx-test',
  version: '1.0.0',
  script: 'Latn',
  direction: 'ltr',
  segmentation: 'space',
  dimensions: [
    {
      id: 'tone',
      labelKey: 'dimension.tone',
      kind: 'tone',
      marks: { combining: ['\u0301', '\u0300'], unmarkedValue: 'mid' },
      toneBearing: { vowels: ['a', 'e', 'i', 'o', 'u'], syllabicNasals: ['n', 'm'] },
    },
    {
      id: 'underdot',
      labelKey: 'dimension.underdot',
      kind: 'letter',
      marks: { combining: ['\u0323'], baseLetters: ['e', 'o', 's'] },
    },
  ],
  inputEquivalences: [{ typed: 'o', canonical: '\u1ECD', dimension: 'underdot' }],
  speech: { stripDimensions: ['tone'], maxWordEditRatio: 0.34, defaultAcceptThreshold: 0.6 },
  reviewBaseline: 'Standard Test',
  screenReaderLang: 'xx',
});

/** A base-language profile: no dimensions (decided 2026-11-28; contracts/language-bundle.md). */
export const validBaseProfile = () => ({
  languageCode: 'en',
  version: '1.0.0',
  script: 'Latn',
  direction: 'ltr',
  segmentation: 'space',
  dimensions: [],
  inputEquivalences: [],
  speech: { stripDimensions: [], maxWordEditRatio: 0.34, defaultAcceptThreshold: 0.6 },
  reviewBaseline: 'Standard Test English',
  screenReaderLang: 'en',
});

export const validCourseConfig = () => ({
  courseId: 'xx-from-en',
  language: { profile: validProfile(), speech: { source: 'none' } },
  baseLanguage: { profile: validBaseProfile() },
  outline: validOutline(),
});

/** The course outline in course-config.json (contracts/lesson-pack.md; amended 2026-11-29). */
export const validOutline = () => ({
  courseVersion: '1.0.0',
  sections: [
    {
      sectionId: 's1',
      order: 1,
      cefrLevel: 'A1',
      units: [
        {
          unitId: 'u1',
          order: 1,
          stage: 'recognition',
          canDo: { itemId: 'en.cando.u1', version: 1, text: 'test can-do one' },
          tipIds: [] as string[],
          lessons: ['l1', 'l2'],
        },
      ],
    },
  ],
});

/** Core-check validation results, as fixture items carry (T171). */
export const coreValidation = (itemId: string, version = 1) => ({
  runId: `run.${itemId}.${version}`,
  itemId,
  itemVersion: version,
  at: '2026-11-28T12:00:00Z',
  score: 1,
  verdict: 'approve',
  checks: [
    { checkId: 'nfc', adapter: 'core', adapterVersion: '1', verdict: 'pass', score: 1 },
    { checkId: 'schema', adapter: 'core', adapterVersion: '1', verdict: 'pass', score: 1 },
  ],
});

/** A human approval by the fixture reviewer under the language's v1 `shadow` policy. */
export const humanApproval = (
  itemId = 'xx.word.one',
  languageCode = 'xx-test',
  contentType = 'text',
  over: Record<string, unknown> = {},
) => ({
  status: 'approved',
  baseline: 'Standard Test',
  validation: coreValidation(itemId),
  approver: { kind: 'human', reviewerId: 'fixture-reviewer' },
  policy: { policyId: `${languageCode}.approval`, policyVersion: 1, contentType, mode: 'shadow' },
  approvedAt: '2026-11-28T12:00:00Z',
  ...over,
});

/** An automated approval under an `auto_with_audit` policy version. */
export const automatedApproval = (
  itemId = 'xx.word.one',
  languageCode = 'xx-test',
  version = 2,
) => ({
  status: 'approved',
  baseline: 'Standard Test',
  validation: coreValidation(itemId),
  approver: { kind: 'automated', policyId: `${languageCode}.approval`, policyVersion: version },
  policy: {
    policyId: `${languageCode}.approval`,
    policyVersion: version,
    contentType: 'text',
    mode: 'auto_with_audit',
  },
  approvedAt: '2026-12-05T12:00:00Z',
});

export const validItem = (over: Record<string, unknown> = {}) => ({
  itemId: 'xx.word.one',
  version: 1,
  languageCode: 'xx-test',
  kind: 'text',
  text: 'b\u1ECD\u0301',
  provenance: {
    origin: 'humanAuthored',
    author: 'fixture-author',
    createdAt: '2026-11-28T12:00:00Z',
  },
  approval: humanApproval(),
  withdrawn: false,
  ...over,
});

export const validExercise = (over: Record<string, unknown> = {}) => ({
  exerciseId: 'ex-1',
  type: 'typeTranslation',
  direction: 'baseToTarget',
  modality: 'readWrite',
  promptItemIds: ['en.one'],
  optionItemIds: [],
  accepted: [{ text: 'b\u1ECD\u0301', itemId: 'xx.word.one' }],
  dependsOnItemIds: ['en.one', 'xx.word.one'],
  ...over,
});

export const exerciseIds = (n: number) => Array.from({ length: n }, (_, i) => `ex-${i + 1}`);

export const validLesson = (over: Record<string, unknown> = {}) => ({
  lessonId: 'l1',
  unitId: 'u1',
  order: 1,
  exerciseIds: exerciseIds(12),
  ...over,
});

export const validUnit = (over: Record<string, unknown> = {}) => ({
  unitId: 'u1',
  order: 1,
  stage: 'recognition',
  canDoItemId: 'en.cando.u1',
  scenarioItemId: 'en.scenario.u1',
  spineUnitId: 'fx.u1',
  keyPhraseIds: ['li.one'],
  lessons: ['l1', 'l2', 'r1'],
  reviewLessonId: 'r1',
  ...over,
});

export const validSection = (over: Record<string, unknown> = {}) => ({
  sectionId: 's1',
  order: 1,
  cefrLevel: 'A1',
  reviewLessonId: 'sr1',
  units: [validUnit()],
  ...over,
});

export const validCourse = () => ({
  courseId: 'xx-from-en',
  targetLanguage: 'xx-test',
  baseLanguage: 'en',
  version: '1.0.0',
  spineId: 'fixture-spine',
  sections: [validSection()],
});

export const validLearningItem = (over: Record<string, unknown> = {}) => ({
  learningItemId: 'li.one',
  kind: 'word',
  unitId: 'u1',
  formItemIds: ['xx.word.one'],
  meaningItemId: 'en.one',
  prerequisites: [],
  ...over,
});

export const validTip = (over: Record<string, unknown> = {}) => ({
  tipId: 'tip.one',
  unitId: 'u1',
  showAtUnitStart: true,
  titleItemId: 'en.tip.title',
  blocks: [
    { kind: 'explanation', itemId: 'en.tip.body' },
    { kind: 'example', itemId: 'xx.word.one', audioItemId: 'xx.audio.one' },
  ],
  ...over,
});

export const sha = (c: string) => c.repeat(64);

export const validManifest = () => ({
  packFormat: 1,
  packId: 'xx-from-en.u1.l1',
  packVersion: 1,
  courseId: 'xx-from-en',
  lessonId: 'l1',
  profile: { languageCode: 'xx-test', version: '1.0.0' },
  builtAt: '2026-11-28T12:00:00Z',
  releaseKeyId: 'rel-test',
  totalBytes: 150,
  files: [
    { path: 'lesson.json', sha256: sha('a'), bytes: 100 },
    { path: 'media/x.webp', sha256: sha('b'), bytes: 50 },
  ],
  items: [
    {
      itemId: 'xx.word.one',
      version: 1,
      status: 'approved',
      origin: 'humanAuthored',
      policy: { policyId: 'xx-test.approval', policyVersion: 1 },
    },
  ],
});

/** Collects the issue messages from a failed safeParse, for readable assertions. */
export function messages(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  return result.success ? [] : (result.error?.issues.map((i) => i.message) ?? []);
}
