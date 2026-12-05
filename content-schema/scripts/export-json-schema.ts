// T019: exports the content schemas as JSON Schema to content-schema/dist/schemas/*.json, for
// editors and non-TypeScript tooling. Refinements (cross-field rules such as NFC or "approved
// needs a reviewer") cannot be expressed in JSON Schema; the zod schemas remain the authority.
//
// Usage: pnpm --filter @soro/content-schema build:schemas
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  aiRoutingSchema,
  approvalPolicySchema,
  policyChangelogSchema,
  resourcesFileSchema,
  speechConfigSchema,
  validatorsFileSchema,
} from '../src/bundle.ts';
import { courseSchema, lessonSchema, sectionSchema, unitSchema } from '../src/course.ts';
import { exerciseSchema } from '../src/exercise.ts';
import { contentItemSchema } from '../src/item.ts';
import { learningItemSchema } from '../src/learning-item.ts';
import {
  courseConfigSchema,
  courseOutlineSchema,
  packLessonSchema,
  packManifestSchema,
} from '../src/pack.ts';
import { regionalAgePolicySchema } from '../src/policy.ts';
import { languageProfileSchema } from '../src/profile.ts';
import { sentenceSchema, sentencesFileSchema } from '../src/sentence.ts';
import { templatesFileSchema } from '../src/template.ts';
import { tipSchema } from '../src/tip.ts';

export const SCHEMAS: Record<string, z.ZodType> = {
  'language-profile': languageProfileSchema,
  course: courseSchema,
  section: sectionSchema,
  unit: unitSchema,
  lesson: lessonSchema,
  exercise: exerciseSchema,
  'learning-item': learningItemSchema,
  sentence: sentenceSchema,
  sentences: sentencesFileSchema,
  templates: templatesFileSchema,
  tip: tipSchema,
  'content-item': contentItemSchema,
  'pack-manifest': packManifestSchema,
  'pack-lesson': packLessonSchema,
  'course-config': courseConfigSchema,
  'course-outline': courseOutlineSchema,
  'regional-age-policy': regionalAgePolicySchema,
  'approval-policy': approvalPolicySchema,
  'policy-changelog': policyChangelogSchema,
  validators: validatorsFileSchema,
  resources: resourcesFileSchema,
  speech: speechConfigSchema,
  'ai-routing': aiRoutingSchema,
};

export function exportJsonSchemas(outDir: string): string[] {
  mkdirSync(outDir, { recursive: true });
  return Object.entries(SCHEMAS).map(([name, schema]) => {
    const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
    const file = path.join(outDir, `${name}.json`);
    writeFileSync(file, JSON.stringify({ title: name, ...json }, null, 2) + '\n');
    return file;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/schemas');
  for (const f of exportJsonSchemas(out)) console.log(path.relative(process.cwd(), f));
}
