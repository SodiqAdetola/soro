// T015: Exercise schema.
import { describe, expect, it } from 'vitest';
import {
  AUDIO_DEPENDENT_SPEAKING_TYPES,
  LISTENING_TYPES,
  READ_WRITE_TYPES,
  SPEAKING_TYPES,
  demandOf,
  exerciseItemRefs,
  exerciseSchema,
  exerciseTypeSchema,
  modalityOf,
} from '../src/exercise.ts';
import { messages, validExercise } from './fixtures.ts';

const parse = (e: unknown) => exerciseSchema.safeParse(e);

describe('exercise types (FR-006 to FR-008)', () => {
  it('has exactly 14 types', () => {
    expect(exerciseTypeSchema.options).toHaveLength(14);
  });
  it('derives modality from type', () => {
    for (const t of READ_WRITE_TYPES) expect(modalityOf(t)).toBe('readWrite');
    for (const t of LISTENING_TYPES) expect(modalityOf(t)).toBe('listening');
    for (const t of SPEAKING_TYPES) expect(modalityOf(t)).toBe('speaking');
  });
});

describe('exerciseSchema', () => {
  it('accepts a valid exercise', () => {
    expect(parse(validExercise()).success).toBe(true);
  });

  it('rejects a modality that does not match the type', () => {
    expect(messages(parse(validExercise({ modality: 'listening' })))).toContain('modalityMismatch');
  });

  it('requires at least one accepted answer (FR-019)', () => {
    expect(parse(validExercise({ accepted: [] })).success).toBe(false);
  });

  it('rejects accepted text that is not NFC', () => {
    const e = validExercise({ accepted: [{ text: 'bo\u0323\u0301', itemId: 'xx.word.one' }] });
    expect(messages(parse(e))).toContain('notNfc');
  });

  it('accepts several accepted answers', () => {
    const e = validExercise({
      accepted: [
        { text: 'b\u1ECD\u0301', itemId: 'xx.word.one' },
        { text: 'ba', itemId: 'xx.word.two' },
      ],
      dependsOnItemIds: ['en.one', 'xx.word.one', 'xx.word.two'],
    });
    expect(parse(e).success).toBe(true);
  });

  it('accepts per-dimension strictness and rejects unknown levels', () => {
    expect(
      parse(validExercise({ strictness: { tone: 'strict', underdot: 'ignore' } })).success,
    ).toBe(true);
    expect(parse(validExercise({ strictness: { tone: 'sometimes' } })).success).toBe(false);
  });

  describe('listening exercises (FR-032)', () => {
    const listening = (over: Record<string, unknown> = {}) =>
      validExercise({
        type: 'typeWhatYouHear',
        modality: 'listening',
        promptItemIds: ['xx.audio.one'],
        dependsOnItemIds: ['xx.audio.one', 'xx.word.one'],
        ...over,
      });

    it('require an accessible alternative', () => {
      expect(messages(parse(listening()))).toContain('accessibleAlternativeRequired');
      expect(parse(listening({ accessibleAlternative: { kind: 'skip' } })).success).toBe(true);
    });

    it('a text alternative needs an item, which must be in dependsOnItemIds', () => {
      expect(messages(parse(listening({ accessibleAlternative: { kind: 'text' } })))).toContain(
        'alternativeItemRequired',
      );
      expect(
        messages(parse(listening({ accessibleAlternative: { kind: 'text', itemId: 'xx.alt' } }))),
      ).toContain('dependsOnItemIdsIncomplete');
      expect(
        parse(
          listening({
            accessibleAlternative: { kind: 'text', itemId: 'xx.alt' },
            dependsOnItemIds: ['xx.audio.one', 'xx.word.one', 'xx.alt'],
          }),
        ).success,
      ).toBe(true);
    });
  });

  describe('speaking exercises', () => {
    const speaking = (type: string, over: Record<string, unknown> = {}) =>
      validExercise({ type, modality: 'speaking', ...over });

    it.each([...AUDIO_DEPENDENT_SPEAKING_TYPES])('%s requires replacementExerciseId', (type) => {
      expect(messages(parse(speaking(type)))).toContain('replacementRequired');
      expect(parse(speaking(type, { replacementExerciseId: 'ex-2' })).success).toBe(true);
    });

    it.each(['readAloud', 'speakTranslation'])('%s may omit replacementExerciseId', (type) => {
      expect(parse(speaking(type)).success).toBe(true);
    });

    it('rejects a replacement that points at itself', () => {
      expect(
        messages(parse(speaking('listenRepeat', { replacementExerciseId: 'ex-1' }))),
      ).toContain('replacementIsSelf');
    });

    it('accepts speech.acceptThreshold in 0..1', () => {
      expect(parse(speaking('readAloud', { speech: { acceptThreshold: 0.7 } })).success).toBe(true);
      expect(parse(speaking('readAloud', { speech: { acceptThreshold: 2 } })).success).toBe(false);
    });

    it('speech and replacement are only for speaking exercises', () => {
      expect(messages(parse(validExercise({ speech: {} })))).toContain('speechOnlyForSpeaking');
      expect(messages(parse(validExercise({ replacementExerciseId: 'ex-2' })))).toContain(
        'replacementOnlyForSpeaking',
      );
    });
  });

  describe('dependsOnItemIds (FR-013)', () => {
    it('must include every referenced item', () => {
      expect(messages(parse(validExercise({ dependsOnItemIds: ['en.one'] })))).toContain(
        'dependsOnItemIdsIncomplete',
      );
      expect(messages(parse(validExercise({ optionItemIds: ['xx.opt'] })))).toContain(
        'dependsOnItemIdsIncomplete',
      );
    });
    it('exerciseItemRefs lists prompts, options, accepted and the alternative once each', () => {
      const refs = exerciseItemRefs({
        promptItemIds: ['a', 'b'],
        optionItemIds: ['b', 'c'],
        accepted: [{ itemId: 'c' }, { itemId: 'd' }],
        accessibleAlternative: { itemId: 'e' },
      });
      expect(refs.sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    });
  });
});

describe('practises and introduces (T193; FR-070, FR-071)', () => {
  it('defaults both to empty', () => {
    const e = exerciseSchema.parse(validExercise());
    expect(e.practises).toEqual([]);
    expect(e.introduces).toEqual([]);
  });

  it('accepts introduces as a subset of practises', () => {
    expect(
      parse(validExercise({ practises: ['li.a', 'li.b'], introduces: ['li.a'] })).success,
    ).toBe(true);
  });

  it('rejects an introduced item that is not practised', () => {
    expect(messages(parse(validExercise({ practises: ['li.a'], introduces: ['li.b'] })))).toContain(
      'introducesNotPractised',
    );
  });

  it('rejects duplicate practised items', () => {
    expect(messages(parse(validExercise({ practises: ['li.a', 'li.a'] })))).toContain(
      'duplicatePractises',
    );
  });
});

describe('demandOf (T193; data-model.md "Exercise demand")', () => {
  const recognition = [
    'chooseTranslation',
    'selectMissingWord',
    'matchPicture',
    'matchPairs',
    'chooseWhatYouHear',
  ];
  it.each(exerciseTypeSchema.options)('gives %s its fixed demand', (type) => {
    expect(demandOf(type)).toBe(recognition.includes(type) ? 'recognition' : 'recall');
  });
  it('covers all 14 types', () => {
    expect(exerciseTypeSchema.options.map(demandOf)).toHaveLength(14);
  });
});
