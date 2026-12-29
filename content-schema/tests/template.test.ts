// T252 (TDD): exercise templates (data-model.md "Exercise templates"; FR-092). The approved template
// versions are data; each template makes one exercise type.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TEMPLATE_EXERCISE_TYPES,
  TEMPLATE_IDS,
  isTemplateApproved,
  templatesFileSchema,
} from '../src/template.ts';
import { messages } from './fixtures.ts';

const entry = (over: Record<string, unknown> = {}) => ({
  templateId: 'translateToBase',
  version: 1,
  approvedBy: 'maintainer',
  approvedAt: '2026-12-04T12:00:00Z',
  ...over,
});

describe('templates', () => {
  it('lists the nine templates and the exercise type each makes', () => {
    expect([...TEMPLATE_IDS].sort()).toEqual(
      [
        'chooseToBase',
        'chooseToTarget',
        'listenAndType',
        'matchPairs',
        'speak',
        'translateToBase',
        'translateToTarget',
        'wordBankToBase',
        'wordBankToTarget',
      ].sort(),
    );
    expect(TEMPLATE_EXERCISE_TYPES).toMatchObject({
      translateToBase: 'typeTranslation',
      wordBankToTarget: 'wordBankBuild',
      listenAndType: 'typeWhatYouHear',
      speak: 'readAloud',
      matchPairs: 'matchPairs',
      chooseToTarget: 'chooseTranslation',
    });
  });

  it('accepts approved versions, and rejects an unknown template or a repeated version', () => {
    expect(
      templatesFileSchema.safeParse({ templates: [entry(), entry({ version: 2 })] }).success,
    ).toBe(true);
    expect(
      templatesFileSchema.safeParse({ templates: [entry({ templateId: 'free' })] }).success,
    ).toBe(false);
    expect(templatesFileSchema.safeParse({ templates: [entry({ version: 0 })] }).success).toBe(
      false,
    );
    expect(messages(templatesFileSchema.safeParse({ templates: [entry(), entry()] }))).toContain(
      'duplicateTemplateVersion',
    );
  });

  it('isTemplateApproved checks the exact version', () => {
    const file = templatesFileSchema.parse({ templates: [entry()] });
    expect(isTemplateApproved(file, 'translateToBase', 1)).toBe(true);
    expect(isTemplateApproved(file, 'translateToBase', 2)).toBe(false);
    expect(isTemplateApproved(file, 'speak', 1)).toBe(false);
  });

  it('content/templates/templates.json is valid: every template approved by the maintainer (T255)', () => {
    const file = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, '../../content/templates/templates.json'),
        'utf8',
      ),
    );
    const { templates } = templatesFileSchema.parse(file);
    expect(templates.map((x) => x.templateId)).toEqual([...TEMPLATE_IDS]);
    expect(templates.every((x) => /^rev-/.test(x.approvedBy))).toBe(true);
  });
});
