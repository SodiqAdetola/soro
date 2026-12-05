// T193: LearningItem schema (data-model.md "LearningItem"; FR-070).
import { describe, expect, it } from 'vitest';
import { learningItemSchema } from '../src/learning-item.ts';
import { messages, validLearningItem } from './fixtures.ts';

const parse = (v: unknown) => learningItemSchema.safeParse(v);

describe('learningItemSchema', () => {
  it('accepts a valid learning item', () => {
    expect(parse(validLearningItem()).success).toBe(true);
  });

  it.each(['word', 'phrase', 'grammar'])('accepts kind %s', (kind) => {
    expect(parse(validLearningItem({ kind })).success).toBe(true);
  });

  it('rejects other kinds', () => {
    expect(parse(validLearningItem({ kind: 'idiom' })).success).toBe(false);
  });

  it.each(['learningItemId', 'kind', 'unitId', 'meaningItemId'])('requires %s', (k) => {
    const li: Record<string, unknown> = validLearningItem();
    delete li[k];
    expect(parse(li).success).toBe(false);
  });

  it('allows no forms (a grammar point) and defaults forms and prerequisites to empty', () => {
    const { formItemIds: _f, prerequisites: _p, ...li } = validLearningItem({ kind: 'grammar' });
    const parsed = learningItemSchema.parse(li);
    expect(parsed.formItemIds).toEqual([]);
    expect(parsed.prerequisites).toEqual([]);
  });

  it('rejects an item that is its own prerequisite', () => {
    expect(messages(parse(validLearningItem({ prerequisites: ['li.one'] })))).toContain(
      'selfPrerequisite',
    );
  });

  it('rejects duplicate prerequisites and forms', () => {
    expect(messages(parse(validLearningItem({ prerequisites: ['li.a', 'li.a'] })))).toContain(
      'duplicatePrerequisite',
    );
    expect(
      messages(parse(validLearningItem({ formItemIds: ['xx.word.one', 'xx.word.one'] }))),
    ).toContain('duplicateForm');
  });

  it('rejects unknown fields (strict)', () => {
    expect(parse({ ...validLearningItem(), text: 'answer text' }).success).toBe(false);
  });
});

// T252: other accepted meanings (data-model.md `LearningItem.acceptedMeaningItemIds`; FR-019, FR-090).
describe('acceptedMeaningItemIds', () => {
  it('is optional, and absent stays absent', () => {
    expect(learningItemSchema.parse(validLearningItem())).not.toHaveProperty(
      'acceptedMeaningItemIds',
    );
    expect(
      learningItemSchema.parse(validLearningItem({ acceptedMeaningItemIds: ['en.two'] }))
        .acceptedMeaningItemIds,
    ).toEqual(['en.two']);
  });

  it('may not repeat, or repeat the main meaning', () => {
    const li = validLearningItem();
    expect(
      messages(learningItemSchema.safeParse({ ...li, acceptedMeaningItemIds: ['en.x', 'en.x'] })),
    ).toContain('duplicateMeaning');
    expect(
      messages(learningItemSchema.safeParse({ ...li, acceptedMeaningItemIds: [li.meaningItemId] })),
    ).toContain('duplicateMeaning');
  });
});
