// T126: prompt templates are well formed, and a version that has been used is immutable
// (contracts/ai-interface.md "Prompts"; ai/prompts/README.md).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AI_OUTPUT_SCHEMAS } from '@soro/content-schema';
import { parsePrompt, PromptError, renderPrompt } from '../src/prompts.ts';
import { RETIRED_TASKS, TASKS } from '../src/tasks.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../prompts');
const lock = JSON.parse(readFileSync(path.join(dir, 'versions.lock.json'), 'utf8')) as {
  versions: Record<string, string>;
};
const files = readdirSync(dir)
  .filter((d) => statSync(path.join(dir, d)).isDirectory())
  .flatMap((task) =>
    readdirSync(path.join(dir, task)).map((f) => ({
      task,
      version: path.basename(f, '.md'),
      file: path.join(dir, task, f),
    })),
  );
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('prompt versions are immutable once used', () => {
  it('every locked version still exists, unchanged', () => {
    for (const [key, hash] of Object.entries(lock.versions)) {
      const file = path.join(dir, `${key}.md`);
      expect(existsSync(file), `${key} was deleted; add a new version instead`).toBe(true);
      expect(sha256(file), `${key} was edited; add a new version instead`).toBe(hash);
    }
  });

  it('every prompt file is locked', () => {
    for (const p of files) {
      expect(lock.versions[`${p.task}/${p.version}`], `${p.task}/${p.version}`).toBeDefined();
    }
  });
});

describe.each(files)('$task/$version', ({ task, version, file }) => {
  const parsed = parsePrompt(readFileSync(file, 'utf8'));

  it('declares its task, version, output schema, languages and changelog', () => {
    expect(parsed.frontmatter.task).toBe(task);
    expect(parsed.frontmatter.version).toBe(version);
    expect(version).toMatch(/^[1-9]\d*$/);
    // A retired task's locked versions stay (T259: draft.distractors), but it is no longer callable.
    expect(Object.hasOwn(TASKS, task) || RETIRED_TASKS.includes(task), `unknown task ${task}`).toBe(
      true,
    );
    expect(Object.keys(AI_OUTPUT_SCHEMAS)).toContain(parsed.frontmatter.outputSchema);
    expect(parsed.frontmatter.languageCodes.length).toBeGreaterThan(0);
    expect(parsed.frontmatter.changelog.length).toBeGreaterThan(0);
    expect(parsed.body.length).toBeGreaterThan(0);
  });
});

describe('drafting by item and sentence (T259)', () => {
  const latest = (task: string) =>
    Math.max(...files.filter((f) => f.task === task).map((f) => Number(f.version)));
  const frontmatter = (task: string, version: number) =>
    parsePrompt(readFileSync(path.join(dir, task, `${version}.md`), 'utf8')).frontmatter;

  it('draft.item has a first version, and sentence and alternatives a second', () => {
    expect(frontmatter('draft.item', 1).outputSchema).toBe('draftItemOutput');
    expect(latest('draft.sentence')).toBeGreaterThanOrEqual(2);
    expect(frontmatter('draft.sentence', 2).outputSchema).toBe('draftSentenceOutputV2');
    expect(latest('draft.alternatives')).toBeGreaterThanOrEqual(2);
  });

  it("draft.sentence 2 is given the scenario and the unit's recycled items", () => {
    const body = parsePrompt(readFileSync(path.join(dir, 'draft.sentence', '2.md'), 'utf8')).body;
    expect(body).toContain('{{scenario}}');
    expect(body).toContain('{{recycledItems}}');
  });

  it('draft.alternatives 3 accepts untaught words and contractions; what learners see stays taught-only (2026-12-26)', () => {
    const body = (task: string, v: number) =>
      parsePrompt(readFileSync(path.join(dir, task, `${v}.md`), 'utf8')).body;
    const alt = body('draft.alternatives', 3);
    expect(frontmatter('draft.alternatives', 3).outputSchema).toBe('draftAlternativesOutput');
    expect(alt).toContain('never shown to learners');
    expect(alt).toContain('words the course has not taught');
    expect(alt).toContain('contractions');
    expect(alt).not.toContain('may use only the items the learner knows');
    // Shown to learners: still only the items offered.
    expect(body('draft.sentence', latest('draft.sentence'))).toContain(
      'Use only the learning items and recycled items listed above',
    );
  });

  it('draft.distractors keeps its locked prompt file but is retired', () => {
    expect(lock.versions['draft.distractors/1']).toBeDefined();
    expect(Object.hasOwn(TASKS, 'draft.distractors')).toBe(false);
    expect(RETIRED_TASKS).toContain('draft.distractors');
  });
});

describe('prompt parsing and rendering', () => {
  it('fills placeholders, and refuses a missing input', () => {
    expect(renderPrompt('A {{x}} and {{ y }}', { x: 'b', y: [1] })).toBe('A b and [1]');
    expect(() => renderPrompt('{{x}}', {})).toThrow(PromptError);
  });

  it('refuses a prompt without complete frontmatter', () => {
    expect(() => parsePrompt('no frontmatter')).toThrow(PromptError);
    expect(() => parsePrompt('---\ntask: a\n---\nbody')).toThrow(/missing version/);
  });
});
