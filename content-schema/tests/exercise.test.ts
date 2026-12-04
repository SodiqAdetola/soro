// T015: Exercise schema.
import { describe, expect, it } from 'vitest';
import {
  AUDIO_DEPENDENT_SPEAKING_TYPES,
  MAX_ANSWER_LENGTH,
  answerLength,
  fitsAnswer,
  isGeneratedExerciseId,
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

  it('accepts per-dimension strictness where marks are shown, and rejects unknown levels', () => {
    const shown = { type: 'wordBankBuild' };
    expect(
      parse(validExercise({ ...shown, strictness: { tone: 'strict', underdot: 'ignore' } }))
        .success,
    ).toBe(true);
    expect(parse(validExercise({ ...shown, strictness: { tone: 'sometimes' } })).success).toBe(
      false,
    );
  });

  // Constitution v3.0.0 Principle III (2026-12-04, T159): typed answers never require marks, and
  // authors cannot override that.
  it.each(['typeTranslation', 'typeMissingWord', 'typeWhatYouHear'])(
    'refuses strictness on the typed exercise %s',
    (type) => {
      const e = validExercise({ type, strictness: { tone: 'ignore' } });
      expect(messages(parse(e))).toContain('typedStrictness');
    },
  );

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

// T292 (FR-098): a typed answer is at most 200 characters, counted as Unicode code points after NFC.
describe('answerLength and MAX_ANSWER_LENGTH', () => {
  it('is 200', () => {
    expect(MAX_ANSWER_LENGTH).toBe(200);
  });

  it('counts code points after NFC, not UTF-16 units', () => {
    expect(answerLength('abc')).toBe(3);
    // e + combining dot below + combining acute: NFC makes ẹ (U+1EB9) + acute, two code points.
    expect(answerLength('ẹ́')).toBe(2);
    expect(answerLength('ẹ́')).toBe(2);
    // An astral character is one code point but two UTF-16 units.
    expect(answerLength('\u{1F600}')).toBe(1);
  });

  it('fitsAnswer refuses anything over 200', () => {
    expect(fitsAnswer('a'.repeat(200))).toBe(true);
    expect(fitsAnswer('a'.repeat(201))).toBe(false);
    expect(fitsAnswer('a'.repeat(198) + 'ẹ́')).toBe(true);
    expect(fitsAnswer('a'.repeat(199) + 'ẹ́')).toBe(false);
  });
});

// T252: generated exercises (data-model.md `Exercise.generated`; FR-092).
describe('Exercise.generated', () => {
  const generated = (over: Record<string, unknown> = {}) => ({
    templateId: 'translateToBase',
    templateVersion: 1,
    sentenceId: 's1',
    learningItemIds: ['li.a'],
    ...over,
  });
  const ex = (exerciseId: string, g: Record<string, unknown> = generated()) =>
    validExercise({ exerciseId, generated: g });

  it('hand-made exercises have none', () => {
    expect(exerciseSchema.parse(validExercise())).not.toHaveProperty('generated');
  });

  it('accepts <lessonId>.<templateId>.<16 hex digits>', () => {
    expect(exerciseSchema.safeParse(ex('u1.l1.translateToBase.0123456789abcdef')).success).toBe(
      true,
    );
    expect(
      isGeneratedExerciseId('u1.l1.translateToBase.0123456789abcdef', 'u1.l1', 'translateToBase'),
    ).toBe(true);
    expect(
      isGeneratedExerciseId('u1.l2.translateToBase.0123456789abcdef', 'u1.l1', 'translateToBase'),
    ).toBe(false);
  });

  it.each([
    ['the wrong template', 'l1.speak.0123456789abcdef'],
    ['15 hex digits', 'l1.translateToBase.0123456789abcde'],
    ['upper-case hex', 'l1.translateToBase.0123456789ABCDEF'],
    ['no lesson', 'translateToBase.0123456789abcdef'],
  ])('rejects an ID with %s', (_name, id) => {
    expect(messages(exerciseSchema.safeParse(ex(id)))).toContain('generatedId');
  });

  it('stays within 128 characters', () => {
    const lesson = 'l'.repeat(128 - '.translateToBase.0123456789abcdef'.length);
    expect(exerciseSchema.safeParse(ex(`${lesson}.translateToBase.0123456789abcdef`)).success).toBe(
      true,
    );
    expect(
      messages(exerciseSchema.safeParse(ex(`${lesson}x.translateToBase.0123456789abcdef`))),
    ).toContain('generatedId');
  });

  it('needs a known template, a version of at least 1, and its learning items', () => {
    const id = 'l1.translateToBase.0123456789abcdef';
    expect(exerciseSchema.safeParse(ex(id, generated({ templateId: 'free' }))).success).toBe(false);
    expect(exerciseSchema.safeParse(ex(id, generated({ templateVersion: 0 }))).success).toBe(false);
    expect(exerciseSchema.safeParse(ex(id, generated({ learningItemIds: [] }))).success).toBe(
      false,
    );
    const { sentenceId: _s, ...noSentence } = generated();
    expect(exerciseSchema.safeParse(ex(id, noSentence)).success).toBe(true);
  });
});
