// The lesson runner (T061; FR-015, FR-021, FR-029, FR-036). It drives the engine session, grades
// each answer, shows feedback, and writes the attempt to SQLite after every answer, before the
// feedback is shown, so an interrupted lesson resumes where it stopped. Media that fails to load
// skips the exercise without penalty. When the queue is empty it opens the completion screen.
import type { ContentItem } from '@soro/content-schema';
import { createLessonSession, restoreLessonSession, type Session } from '@soro/engine';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useDb } from '../../src/db/context.tsx';
import { EXERCISE_COMPONENTS } from '../../src/exercises/index.tsx';
import { useT } from '../../src/i18n/index.ts';
import { answered, skipped, type SavedAnswer } from '../../src/lesson/attempt-record.ts';
import { Feedback } from '../../src/lesson/Feedback.tsx';
import {
  gradeExercise,
  type AnswerInput,
  type GradeContext,
  type Graded,
} from '../../src/lesson/grade.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import { loadInstalledLesson } from '../../src/packs/installed.ts';
import { loadAttempt, saveAttempt } from '../../src/sync/local-progress.ts';
import { Button } from '../../src/ui/Button.tsx';
import { IconButton } from '../../src/ui/IconButton.tsx';
import { ProgressBar } from '../../src/ui/ProgressBar.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Ready = {
  ctx: GradeContext;
  packDir: string;
  session: Session;
  answers: SavedAnswer[];
};

type State =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'engineUnavailable' }
  | ({ kind: 'ready'; feedback?: { graded: Graded; next: Session } } & Ready);

export function LessonRunner({ lessonId }: { lessonId: string }) {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const busy = useRef(false);
  const theme = useTheme();
  const styles = useStyles(makeStyles);

  const finish = useCallback(
    () => router.replace({ pathname: '/lesson/complete', params: { lessonId } }),
    [router, lessonId],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      const found = await loadInstalledLesson({ db, source: store, trustedKeys }, lessonId);
      if (!found) return live && setState({ kind: 'unavailable' });
      const { lesson, exercises, items } = found.lesson.pack.lesson;
      const ctx: GradeContext = {
        items: new Map(items.map((i) => [i.itemId, i])),
        target: found.course.profile,
        base: found.course.baseProfile,
        lessonDefault: lesson.defaultStrictness,
      };
      const saved = await loadAttempt(db, lessonId);
      const restored = saved ? restoreLessonSession(lesson, exercises, saved.session) : undefined;
      const session = restored?.ok ? restored.value : createLessonSession(lesson, exercises);
      // Exercises that depend on withdrawn items are skipped without penalty (FR-013).
      let s = session;
      for (const id of found.lesson.pack.withdrawnExerciseIds) s = s.skipExercise(id, 'withdrawn');
      const answers = restored?.ok ? (saved!.answers as SavedAnswer[]) : [];
      if (!live) return;
      if (s.isComplete()) return finish();
      setState({ kind: 'ready', ctx, packDir: found.lesson.dir, session: s, answers });
    })().catch(() => live && setState({ kind: 'unavailable' }));
    return () => {
      live = false;
    };
  }, [db, store, trustedKeys, lessonId, finish]);

  const save = useCallback(
    (session: Session, answers: SavedAnswer[]) =>
      saveAttempt(db, lessonId, { session: session.serialize(), answers }),
    [db, lessonId],
  );

  const exercise = state.kind === 'ready' ? state.session.next() : null;

  const onAnswer = useCallback(
    async (answer: AnswerInput) => {
      if (state.kind !== 'ready' || !exercise || state.feedback || busy.current) return;
      busy.current = true;
      try {
        const graded = gradeExercise(exercise, answer, state.ctx);
        if (!('outcome' in graded)) return setState({ kind: 'engineUnavailable' });
        const next = state.session.submit(exercise.exerciseId, graded.outcome);
        const answers = [...state.answers, answered(exercise.exerciseId, graded)];
        await save(next, answers); // saved before feedback shows (FR-036)
        setState({ ...state, answers, feedback: { graded, next } });
      } finally {
        busy.current = false;
      }
    },
    [state, exercise, save],
  );

  const onContinue = useCallback(() => {
    if (state.kind !== 'ready' || !state.feedback) return;
    const { next } = state.feedback;
    if (next.isComplete()) return finish();
    setState({ ...state, session: next, feedback: undefined });
  }, [state, finish]);

  const onMediaFailure = useCallback(async () => {
    if (state.kind !== 'ready' || !exercise || state.feedback || busy.current) return;
    busy.current = true;
    try {
      const next = state.session.skipExercise(exercise.exerciseId, 'mediaFailure');
      const answers = [...state.answers, skipped(exercise.exerciseId)];
      await save(next, answers);
      if (next.isComplete()) return finish();
      setState({ ...state, session: next, answers });
    } finally {
      busy.current = false;
    }
  }, [state, exercise, save, finish]);

  // Listening and speaking components arrive with US2 (T107) and US3 (T117). Until then an
  // exercise with no component is skipped without penalty rather than blocking the lesson.
  const unsupported = !!exercise && !EXERCISE_COMPONENTS[exercise.type];
  useEffect(() => {
    if (unsupported) void onMediaFailure();
  }, [unsupported, onMediaFailure]);

  const mediaUri = useMemo(() => {
    const dir = state.kind === 'ready' ? state.packDir : '';
    return (item: ContentItem) =>
      item.mediaPath ? `${dir.replace(/\/$/, '')}/${item.mediaPath}` : undefined;
  }, [state]);

  if (state.kind === 'loading') {
    return (
      <Screen testID="lesson-screen">
        <View style={styles.center}>
          <ActivityIndicator accessibilityLabel={t('common.loading')} color={theme.color.primary} />
        </View>
      </Screen>
    );
  }
  if (state.kind === 'unavailable' || state.kind === 'engineUnavailable') {
    const title =
      state.kind === 'unavailable'
        ? t('lesson.unavailable.title')
        : t('errors.engineUnavailable.title');
    const body =
      state.kind === 'unavailable'
        ? t('lesson.unavailable.body')
        : t('errors.engineUnavailable.body');
    return (
      <Screen testID="lesson-screen">
        <View style={styles.center}>
          <View accessible accessibilityRole="alert" style={styles.message}>
            <Text variant="title">{title}</Text>
            <Text color="textMuted">{body}</Text>
          </View>
          <Button
            label={t('lesson.back')}
            variant="secondary"
            onPress={() => router.replace('/course')}
          />
        </View>
      </Screen>
    );
  }

  const Component = exercise ? EXERCISE_COMPONENTS[exercise.type] : undefined;
  const progressSession = state.feedback?.next ?? state.session;
  const { done, total } = progressSession.progress();
  // The bottom edge is left to the exercise's bottom bar or the feedback panel: their
  // background runs under the home indicator and they pad their content by the inset (FR-076).
  return (
    <Screen testID="lesson-screen" edges={['top', 'left', 'right']}>
      <View style={styles.top}>
        <IconButton
          icon="close"
          accessibilityLabel={t('lesson.close')}
          onPress={() => router.replace('/course')}
          testID="lesson-close"
        />
        <View style={styles.progress}>
          <ProgressBar done={done} total={total} accessibilityLabel={t('lesson.progressLabel')} />
        </View>
      </View>
      <View style={styles.body}>
        {exercise && Component ? (
          <Component
            key={`${exercise.exerciseId}#${state.session.serialize().position}`}
            exercise={exercise}
            ctx={state.ctx}
            mediaUri={mediaUri}
            disabled={!!state.feedback}
            onAnswer={onAnswer}
            onMediaFailure={onMediaFailure}
          />
        ) : null}
      </View>
      {state.feedback && <Feedback graded={state.feedback.graded} onContinue={onContinue} />}
    </Screen>
  );
}

export default function LessonRoute() {
  const { lessonId } = useLocalSearchParams<{ lessonId: string }>();
  return <LessonRunner lessonId={String(lessonId)} />;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    // screens.md "lesson header": close button, progress track and count.
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[2],
      paddingStart: t.space[2],
      paddingEnd: t.space[5],
      paddingVertical: t.space[1],
    },
    progress: { flex: 1 },
    body: { flex: 1 },
    center: { flex: 1, justifyContent: 'center', padding: t.space[5], gap: t.space[6] },
    message: { gap: t.space[3] },
  });
