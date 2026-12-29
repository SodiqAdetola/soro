// `soro templates list|approve` (added 2026-12-29; 001 FR-092): the exercise templates lessons are
// generated from, and the maintainer's approval of each version. Only approved versions are used,
// so with none approved no unit's lessons can be made. Approving writes
// content/templates/templates.json, which is committed like any other change.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  isTemplateApproved,
  TEMPLATE_EXERCISE_TYPES,
  TEMPLATE_IDS,
  templatesFileSchema,
  type TemplateId,
  type TemplatesFile,
} from '@soro/content-schema';
import { TEMPLATE_CODE_VERSIONS } from '@soro/engine';
import { failed, UsageError, type Command } from '../lib/command.ts';
import { contentRoot } from '../lib/paths.ts';

export const templatesFile = (root: string) => path.join(root, 'templates', 'templates.json');

export function readTemplates(root: string): TemplatesFile | undefined {
  const f = templatesFile(root);
  if (!existsSync(f)) return { templates: [] };
  const r = templatesFileSchema.safeParse(JSON.parse(readFileSync(f, 'utf8')));
  return r.success ? r.data : undefined;
}

/** The templates of this version of Soro the maintainer has not approved. */
export const unapprovedTemplates = (file: TemplatesFile): TemplateId[] =>
  TEMPLATE_IDS.filter((t) => !isTemplateApproved(file, t, TEMPLATE_CODE_VERSIONS[t]));

const listCommand: Command = {
  name: 'templates list',
  summary: 'List the exercise templates and which versions the maintainer has approved.',
  usage: 'soro templates list [--content <dir>]',
  options: { content: { type: 'string' } },
  async run(values, ctx) {
    const file = readTemplates(contentRoot(values, ctx));
    if (!file) return failed('TEMPLATES_INVALID', 'templates.json');
    return {
      ok: true,
      data: TEMPLATE_IDS.map((templateId) => ({
        templateId,
        version: TEMPLATE_CODE_VERSIONS[templateId],
        exerciseType: TEMPLATE_EXERCISE_TYPES[templateId],
        approved: isTemplateApproved(file, templateId, TEMPLATE_CODE_VERSIONS[templateId]),
      })),
      errors: [],
      warnings: [],
    };
  },
};

export const templatesCommands = (now: () => Date = () => new Date()): Command[] => [
  listCommand,
  {
    name: 'templates approve',
    summary: 'Approve exercise templates as they stand in this version of Soro (the maintainer).',
    usage:
      'soro templates approve --reviewer <reviewer id> [--template <id>] [--content <dir>]   (every template without --template)',
    options: {
      reviewer: { type: 'string' },
      template: { type: 'string' },
      content: { type: 'string' },
    },
    async run(values, ctx) {
      if (typeof values.reviewer !== 'string' || !/^rev-[a-z0-9-]+$/.test(values.reviewer)) {
        throw new UsageError('--reviewer must be a reviewer ID such as rev-xx-01');
      }
      const wanted = values.template;
      if (wanted !== undefined && !(TEMPLATE_IDS as readonly unknown[]).includes(wanted)) {
        throw new UsageError(`--template must be one of ${TEMPLATE_IDS.join(', ')}`);
      }
      const root = contentRoot(values, ctx);
      const file = readTemplates(root);
      if (!file) return failed('TEMPLATES_INVALID', 'templates.json');
      const approved = unapprovedTemplates(file).filter((t) => !wanted || t === wanted);
      const approvedAt = now()
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
      for (const templateId of approved) {
        file.templates.push({
          templateId,
          version: TEMPLATE_CODE_VERSIONS[templateId],
          approvedBy: values.reviewer,
          approvedAt,
        });
      }
      if (approved.length) {
        writeFileSync(templatesFile(root), JSON.stringify(file, null, 2) + '\n');
      }
      return { ok: true, data: { approved }, errors: [], warnings: [] };
    },
  },
];
