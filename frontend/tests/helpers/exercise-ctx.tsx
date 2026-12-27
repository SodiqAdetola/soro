// The dev fixture course as exercise-component context: items, both profiles and a renderer.
import type { Exercise } from '@soro/content-schema';
import type { ReactElement, ReactNode } from 'react';
import { LessonAudioProvider } from '../../src/lesson/item-audio.tsx';
import { WordHintScope } from '../../src/lesson/word-hints.tsx';
import type { ExerciseProps } from '../../src/exercises/index.tsx';
import {
  gradeExercise,
  type AnswerInput,
  type GradeContext,
  type Graded,
} from '../../src/lesson/grade.ts';
import { readFixture } from './packs.ts';
import { profile } from './profiles.ts';

const fx = readFixture('yo-from-en-dev');

export const ctx: GradeContext = {
  items: new Map(fx.items.map((i) => [i.itemId, i])),
  target: profile('yo'),
  base: profile('en'),
};

export const exercise = (id: string): Exercise => {
  const e = fx.exercises.find((x) => x.exerciseId === id);
  if (!e) throw new Error(`no fixture exercise ${id}`);
  return { ...e, optionItemIds: e.optionItemIds ?? [] };
};

export const text = (itemId: string) => ctx.items.get(itemId)?.text ?? '';

export function props(
  e: Exercise,
  over: Partial<ExerciseProps> = {},
): ExerciseProps & { onAnswer: jest.Mock; onMediaFailure: jest.Mock } {
  return {
    exercise: e,
    ctx,
    mediaUri: (item) => (item.mediaPath ? `file:///pack/${item.mediaPath}` : undefined),
    disabled: false,
    onAnswer: jest.fn(),
    onMediaFailure: jest.fn(),
    ...over,
  } as ExerciseProps & { onAnswer: jest.Mock; onMediaFailure: jest.Mock };
}

export function grade(e: Exercise, answer: AnswerInput): Graded {
  const r = gradeExercise(e, answer, ctx);
  if (!('outcome' in r)) throw new Error('engine unavailable');
  return r;
}

export const lastAnswer = (p: { onAnswer: jest.Mock }): AnswerInput =>
  p.onAnswer.mock.calls.at(-1)?.[0];

export type Render = (ui: ReactElement) => Promise<unknown>;

/** Wraps an exercise in the lesson's audio, as the runner does (Phase 7A): the fixture's
 * learning items for word hints, and clip URIs inside a fake pack. Autoplay is off unless asked. */
export function WithAudio({
  children,
  canPlay = true,
  autoplay = false,
  hints = false,
  hiddenTexts = [],
}: {
  children: ReactNode;
  canPlay?: boolean;
  autoplay?: boolean;
  /** Puts the exercise in a word-hint scope. */
  hints?: boolean;
  hiddenTexts?: string[];
}) {
  const inner = hints ? (
    <WordHintScope hiddenTexts={hiddenTexts} baseLanguageTag={ctx.base.screenReaderLang}>
      {children}
    </WordHintScope>
  ) : (
    children
  );
  return (
    <LessonAudioProvider
      items={ctx.items}
      learningItems={fx.learningItems}
      withdrawn={new Set()}
      mediaUri={(item) => (item.mediaPath ? `file:///pack/${item.mediaPath}` : undefined)}
      canPlay={canPlay}
      autoplay={autoplay}
    >
      {inner}
    </LessonAudioProvider>
  );
}
