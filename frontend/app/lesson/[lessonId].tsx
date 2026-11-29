// The lesson runner (T061; FR-015, FR-021, FR-029, FR-036). It drives the engine session, grades
// each answer, shows feedback, and writes the attempt to SQLite after every answer, before the
// feedback is shown, so an interrupted lesson resumes where it stopped. Media that fails to load
// skips the exercise without penalty. When the queue is empty it opens the completion screen.
//
// Curriculum (T204; FR-071, FR-073): every answer and every skip saves the full "Answer attempt"
// with its per-item outcomes (attributeItemOutcomes), appended to `item_outcomes` in the same
// transaction. Items the session reports as new are marked, with their meaning, above the
// exercise. Exercises skipped because their content was withdrawn are not recorded: they are
// re-applied every time the lesson opens, including on resume (T079).
//
// Listening (T109; FR-027, FR-028, FR-032): with the listening setting off, the session starts
// with listening skipped. "Can't listen now", offered on audio-dependent exercises, skips
// listening for the rest of the attempt: listening exercises leave the queue and audio-dependent
// speaking exercises become their replacements. Neither is an answer, so no outcome is recorded;
// the attempt state is saved straight away, so a resumed attempt keeps the skip. An exercise's
// accessible "skip" alternative is skipped like a media failure, without penalty; its text version
// is offered only with a screen reader running or "I can't use audio" on (decided 2026-11-29).
//
// Retries (T235; FR-021): an exercise shown again after an incorrect answer carries the "Missed
// earlier" marker above it.
//
// Offline (T082; FR-035, FR-036, FR-038): a lesson with no installed pack shows "needs download"
// (worded for offline when there is no connection) with a way to the downloads screen, never a
// partial lesson. After a force-quit the runner resumes from `attempts.state`, which is written
// after every answer.
import type { Exercise, LearningItem, Tip } from '@soro/content-schema';
import { isAudioDependent } from '@soro/content-schema';
import {
  attributeItemOutcomes,
  createLessonSession,
  restoreLessonSession,
  type ExerciseSkipReason,
  type Session,
} from '@soro/engine';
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
import { isLessonInstalled, loadInstalledLesson, mediaUriIn } from '../../src/packs/installed.ts';
import type { NetworkState } from '../../src/packs/manager.ts';
import { currentNetwork } from '../../src/net/network.ts';
import { TipSheet, visibleTips } from '../../src/lesson/Tips.tsx';
import {
  markTipSeen,
  saveAnswer,
  seenLearningItemIds,
  seenTipIds,
} from '../../src/sync/item-outcomes.ts';
import { CANT_USE_AUDIO_SETTING_KEY, LISTENING_SETTING_KEY } from '../../src/settings/Lessons.tsx';
import { getSetting } from '../../src/settings/store.ts';
import { loadAttempt, saveAttempt } from '../../src/sync/local-progress.ts';
import { Button } from '../../src/ui/Button.tsx';
import { IconButton } from '../../src/ui/IconButton.tsx';
import { NewItem } from '../../src/ui/NewItem.tsx';
import { ProgressBar } from '../../src/ui/ProgressBar.tsx';
import { RetryMarker } from '../../src/ui/RetryMarker.tsx';
import { Screen } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../src/ui/theme.tsx';

type Ready = {
  ctx: GradeContext;
  courseId: string;
  packDir: string;
  learningItems: ReadonlyMap<string, LearningItem>;
  /** Items withdrawn on this device: never presented (FR-013). */
  withdrawn: ReadonlySet<string>;
  /** The unit's visible Tips (FR-072), and the ones the sheet is showing, if open. */
  tips: Tip[];
  openTips?: Tip[] | undefined;
  session: Session;
  answers: SavedAnswer[];
  /** The "I can't use audio" setting: listening exercises offer their text version (FR-032). */
  cantUseAudio: boolean;
};

type State =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'needsDownload'; offline: boolean }
  | { kind: 'engineUnavailable' }
  | ({ kind: 'ready'; feedback?: { graded: Graded; next: Session } } & Ready);

export function LessonRunner({
  lessonId,
  network = currentNetwork,
}: {
  lessonId: string;
  network?: () => Promise<NetworkState>;
}) {
  const t = useT();
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const busy = useRef(false);
  const theme = useTheme();
  const styles = useStyles(makeStyles);

  /** Opens the completion screen with the number of exercises answered: skipped ones are not
   * counted (decided 2026-11-29). */
  const finish = useCallback(
    (done: Session) =>
      router.replace({
        pathname: '/lesson/complete',
        params: { lessonId, answered: String(done.serialize().answered.length) },
      }),
    [router, lessonId],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      const found = await loadInstalledLesson({ db, source: store, trustedKeys }, lessonId);
      if (!found) {
        if (await isLessonInstalled(db, lessonId)) return live && setState({ kind: 'unavailable' });
        const offline = !(await network()).connected;
        return live && setState({ kind: 'needsDownload', offline });
      }
      const { lesson, exercises, items, learningItems } = found.lesson.pack.lesson;
      const ctx: GradeContext = {
        items: new Map(items.map((i) => [i.itemId, i])),
        target: found.course.profile,
        base: found.course.baseProfile,
        lessonDefault: lesson.defaultStrictness,
      };
      const courseId = found.course.courseId;
      const withdrawn = new Set(found.lesson.pack.withdrawnItemIds);
      // Exercises that depend on withdrawn items are skipped without penalty, on a fresh start
      // and on resume (FR-013; T079).
      const opts = {
        seenLearningItemIds: await seenLearningItemIds(db, courseId),
        withdrawnItemIds: withdrawn,
        listeningEnabled: await getSetting(db, LISTENING_SETTING_KEY, true),
      };
      const saved = await loadAttempt(db, lessonId);
      const restored = saved
        ? restoreLessonSession(lesson, exercises, saved.session, opts)
        : undefined;
      const s = restored?.ok ? restored.value : createLessonSession(lesson, exercises, opts);
      const answers = restored?.ok ? (saved!.answers as SavedAnswer[]) : [];
      const tips = visibleTips(found.lesson.pack.lesson.tips, ctx.items, withdrawn);
      // A unit-start Tip shows once, before the first exercise of the first lesson started.
      const seenTips = await seenTipIds(db);
      const startTips = tips.filter((tip) => tip.showAtUnitStart && !seenTips.has(tip.tipId));
      if (!live) return;
      const cantUseAudio = await getSetting(db, CANT_USE_AUDIO_SETTING_KEY, false);
      if (!live) return;
      if (s.isComplete()) return finish(s);
      setState({
        kind: 'ready',
        ctx,
        courseId,
        packDir: found.lesson.dir,
        learningItems: new Map(learningItems.map((l) => [l.learningItemId, l])),
        withdrawn,
        tips,
        openTips: startTips.length ? startTips : undefined,
        session: s,
        answers,
        cantUseAudio,
      });
    })().catch(() => live && setState({ kind: 'unavailable' }));
    return () => {
      live = false;
    };
  }, [db, store, trustedKeys, lessonId, finish, network]);

  /** Saves the attempt and appends the latest answer's item outcomes, together (FR-036). */
  const save = useCallback(
    (session: Session, answers: SavedAnswer[], courseId: string) => {
      const last = answers.at(-1)!;
      return saveAnswer(
        db,
        lessonId,
        { session: session.serialize(), answers },
        {
          attemptId: last.attemptId,
          courseId,
          lessonId,
          exerciseId: last.exerciseId,
          inputKind: last.input.kind,
          items: last.items,
        },
      );
    },
    [db, lessonId],
  );

  const exercise = state.kind === 'ready' ? state.session.next() : null;

  const closeTips = useCallback(async () => {
    if (state.kind !== 'ready' || !state.openTips) return;
    const shown = state.openTips;
    setState({ ...state, openTips: undefined });
    for (const tip of shown) if (tip.showAtUnitStart) await markTipSeen(db, tip.tipId);
  }, [state, db]);

  const onAnswer = useCallback(
    async (answer: AnswerInput) => {
      if (state.kind !== 'ready' || !exercise || state.feedback || busy.current) return;
      busy.current = true;
      try {
        const graded = gradeExercise(exercise, answer, state.ctx);
        if (!('outcome' in graded)) return setState({ kind: 'engineUnavailable' });
        const next = state.session.submit(exercise.exerciseId, graded.outcome);
        const items = attributeItemOutcomes({
          exercise,
          learningItems: [...state.learningItems.values()],
          formTexts: formTextsOf(exercise, state),
          result: graded,
          profile: graded.profile,
        });
        const answers = [...state.answers, answered(exercise.exerciseId, graded, items)];
        await save(next, answers, state.courseId); // saved before feedback shows (FR-036)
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
    if (next.isComplete()) return finish(next);
    setState({ ...state, session: next, feedback: undefined });
  }, [state, finish]);

  /** Skips the current exercise without penalty, recording it as skipped. */
  const skipCurrent = useCallback(
    async (reason: ExerciseSkipReason) => {
      if (state.kind !== 'ready' || !exercise || state.feedback || busy.current) return;
      busy.current = true;
      try {
        const next = state.session.skipExercise(exercise.exerciseId, reason);
        const answers = [...state.answers, skipped(exercise)];
        await save(next, answers, state.courseId);
        if (next.isComplete()) return finish(next);
        setState({ ...state, session: next, answers });
      } finally {
        busy.current = false;
      }
    },
    [state, exercise, save, finish],
  );
  const onMediaFailure = useCallback(() => skipCurrent('mediaFailure'), [skipCurrent]);
  const onAlternativeSkip = useCallback(() => skipCurrent('alternative'), [skipCurrent]);

  const onCantListen = useCallback(async () => {
    if (state.kind !== 'ready' || state.feedback || busy.current) return;
    busy.current = true;
    try {
      const next = state.session.skipModality('listening');
      await saveAttempt(db, lessonId, { session: next.serialize(), answers: state.answers });
      if (next.isComplete()) return finish(next);
      setState({ ...state, session: next });
    } finally {
      busy.current = false;
    }
  }, [state, db, lessonId, finish]);

  // Speaking components arrive with US3 (T117). Until then an exercise with no component is
  // skipped without penalty rather than blocking the lesson.
  const unsupported = !!exercise && !EXERCISE_COMPONENTS[exercise.type];
  useEffect(() => {
    if (unsupported) void onMediaFailure();
  }, [unsupported, onMediaFailure]);

  const packDir = state.kind === 'ready' ? state.packDir : '';
  const mediaUri = useMemo(() => mediaUriIn(packDir), [packDir]);

  if (state.kind === 'loading') {
    return (
      <Screen testID="lesson-screen">
        <View style={styles.center}>
          <ActivityIndicator accessibilityLabel={t('common.loading')} color={theme.color.primary} />
        </View>
      </Screen>
    );
  }
  if (state.kind === 'needsDownload') {
    return (
      <Screen testID="lesson-screen">
        <View style={styles.center}>
          <View accessible accessibilityRole="alert" style={styles.message}>
            <Text variant="title">{t('lesson.needsDownload.title')}</Text>
            <Text color="textMuted">
              {state.offline ? t('lesson.needsDownload.offline') : t('lesson.needsDownload.online')}
            </Text>
          </View>
          <Button
            icon="download"
            label={t('lesson.needsDownload.toDownloads')}
            onPress={() => router.replace('/downloads')}
          />
          <Button
            label={t('lesson.back')}
            variant="secondary"
            onPress={() => router.dismissTo('/course')}
          />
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
            onPress={() => router.dismissTo('/course')}
          />
        </View>
      </Screen>
    );
  }

  const Component = exercise ? EXERCISE_COMPONENTS[exercise.type] : undefined;
  const newItems = exercise ? newItemsFor(exercise, state) : [];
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
          onPress={() => router.dismissTo('/course')}
          testID="lesson-close"
        />
        <View style={styles.progress}>
          <ProgressBar done={done} total={total} accessibilityLabel={t('lesson.progressLabel')} />
        </View>
        {state.tips.length > 0 && (
          <IconButton
            icon="tip"
            accessibilityLabel={t('tips.open')}
            onPress={() => setState({ ...state, openTips: state.tips })}
            testID="lesson-tips"
          />
        )}
      </View>
      <View style={styles.body}>
        {exercise && state.session.missedEarlier(exercise.exerciseId) ? (
          <View style={styles.retry}>
            <RetryMarker testID="missed-earlier" />
          </View>
        ) : null}
        {newItems.length > 0 && (
          <View style={styles.newItems}>
            {newItems.map((n) => (
              <NewItem
                key={n.learningItemId}
                form={n.form}
                meaning={n.meaning}
                profile={state.ctx.target}
                testID={`new-${n.learningItemId}`}
              />
            ))}
          </View>
        )}
        {exercise && Component ? (
          <Component
            key={`${exercise.exerciseId}#${state.session.serialize().position}`}
            exercise={exercise}
            ctx={state.ctx}
            mediaUri={mediaUri}
            disabled={!!state.feedback}
            onAnswer={onAnswer}
            onMediaFailure={onMediaFailure}
            onAlternativeSkip={onAlternativeSkip}
            cantUseAudio={state.cantUseAudio}
            {...(isAudioDependent(exercise.type) ? { onCantListen } : {})}
          />
        ) : null}
      </View>
      {state.feedback && <Feedback graded={state.feedback.graded} onContinue={onContinue} />}
      {state.openTips ? (
        <TipSheet
          visible
          tips={state.openTips}
          items={state.ctx.items}
          target={state.ctx.target}
          base={state.ctx.base}
          onClose={() => void closeTips()}
          mediaUri={mediaUri}
        />
      ) : null}
    </Screen>
  );
}

const textOf = (state: Ready, itemId: string) => state.ctx.items.get(itemId)?.text;

/** The text of every form of the learning items an exercise practises. */
function formTextsOf(exercise: Exercise, state: Ready): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of exercise.practises) {
    for (const formId of state.learningItems.get(id)?.formItemIds ?? []) {
      const text = textOf(state, formId);
      if (text !== undefined) out[formId] = text;
    }
  }
  return out;
}

/** The new items to mark on an exercise, with their form and meaning (FR-071). An item whose
 * meaning or form is withdrawn, or missing, is not marked. */
function newItemsFor(exercise: Exercise, state: Ready) {
  return state.session.newItems(exercise.exerciseId).flatMap((id) => {
    const li = state.learningItems.get(id);
    if (!li || state.withdrawn.has(li.meaningItemId)) return [];
    const meaning = textOf(state, li.meaningItemId);
    const formId = li.formItemIds.find((f) => !state.withdrawn.has(f));
    if (meaning === undefined || (li.formItemIds.length > 0 && !formId)) return [];
    return [{ learningItemId: id, meaning, form: formId ? textOf(state, formId) : undefined }];
  });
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
    retry: { paddingHorizontal: t.space[5], paddingTop: t.space[2] },
    newItems: { gap: t.space[2], paddingHorizontal: t.space[5], paddingTop: t.space[2] },
    center: { flex: 1, justifyContent: 'center', padding: t.space[5], gap: t.space[6] },
    message: { gap: t.space[3] },
  });
