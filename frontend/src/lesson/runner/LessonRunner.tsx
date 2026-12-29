// The lesson runner (T061; FR-015, FR-021, FR-029, FR-036), behind its ports (spec 002 T004;
// ports.ts): it reads content, saves attempts and settings, sends reports and checks the network
// only through them, so the app (app-adapters.ts) and the review console's preview both run it.
// Where a lesson leads (completion, close, downloads) is the host's, through `navigation`.
//
// It drives the engine session, grades each answer, shows feedback, and saves the attempt
// (AttemptStore) after every answer, before the feedback is shown, so an interrupted lesson
// resumes where it stopped. Media that fails to load skips the exercise without penalty. When the
// queue is empty it finishes (`navigation.onFinish`).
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
// Speaking (T118; FR-022 to FR-028): the course's speech source comes from the signed course
// configuration (speech/routing.ts). With no usable source, or speaking turned off, the session
// starts with speaking skipped. Before a speaking exercise the speaking gate runs (consent, then
// the microphone permission, then the source's own availability; speech/availability.ts): without
// consent the consent card shows in its place; anything unavailable, a failed check, or "can't
// speak now" skips speaking for the rest of the attempt, presenting replacements (FR-025, FR-027),
// saved straight away like "can't listen now". Typed exercises with a target-language answer offer
// "Speak instead" whenever there is a usable source and speaking is on (FR-009). Tapping it runs
// the same gate, as the learner's own request: the consent card if consent is not given yet
// ("Not now" just returns to the typed exercise), then the microphone permission; unavailable
// skips speaking for the rest of the attempt, which hides the button.
//
// Audio for target-language text (Phase 7A, T238 to T241; FR-079 to FR-083): the runner provides
// the lesson's audio (lesson/item-audio.tsx). A prompt with a clip plays once as its exercise
// opens (a listen card plays its own clip), unless a screen reader is running, "Autoplay audio" is
// off, "I can't use audio" is on, or listening is off or was skipped in this attempt ("can't
// listen now"). Tap-to-hear (prompts, tiles, options and word hints) works in every case except
// "I can't use audio". Each exercise gets a word-hint scope; its accepted answers are never
// hinted (FR-081).
//
// Retries (T235; FR-021): an exercise shown again after an incorrect answer carries the "Missed
// earlier" marker above it.
//
// Offline (T082; FR-035, FR-036, FR-038): a lesson with no installed pack shows "needs download"
// (worded for offline when there is no connection) with a way to the downloads screen, never a
// partial lesson. After a force-quit the runner resumes from `attempts.state`, which is written
// after every answer.
import type { SpeechSource } from '@soro/ai/interfaces';
import type { ContentItem, CourseOutline, Exercise, LearningItem, Tip } from '@soro/content-schema';
import { isAudioDependent, modalityOf, unitsInOrder } from '@soro/content-schema';
import {
  attributeItemOutcomes,
  createLessonSession,
  restoreLessonSession,
  type ExerciseSkipReason,
  type Session,
} from '@soro/engine';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { EXERCISE_COMPONENTS } from '../../exercises/index.tsx';
import { audioPromptId, useScreenReaderEnabled } from '../../exercises/listening.tsx';
import { useT } from '../../i18n/index.ts';
import {
  AUTOPLAY_AUDIO_SETTING_KEY,
  CANT_USE_AUDIO_SETTING_KEY,
  LISTENING_SETTING_KEY,
} from '../../settings/keys.ts';
import type { SpeechProps } from '../../speech/attempt.ts';
import {
  MIC_CONSENT_SETTING_KEY,
  SPEAKING_SETTING_KEY,
  speakingGate,
} from '../../speech/availability.ts';
import { MicConsent } from '../../speech/MicConsent.tsx';
import { resolveSpeechSource, sessionSpeechSource } from '../../speech/routing.ts';
import { Button } from '../../ui/Button.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { NewItem } from '../../ui/NewItem.tsx';
import { ProgressBar } from '../../ui/ProgressBar.tsx';
import { RetryMarker } from '../../ui/RetryMarker.tsx';
import { Screen } from '../../ui/Screen.tsx';
import { Text } from '../../ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../../ui/theme.tsx';
import { answered, inputKindOf, skipped, type SavedAnswer } from '../attempt-record.ts';
import { Feedback } from '../Feedback.tsx';
import { gradeExercise, type AnswerInput, type GradeContext, type Graded } from '../grade.ts';
import { LessonAudioProvider, useAutoplay } from '../item-audio.tsx';
import { chooseJumpAheadQueue } from '../jump-ahead-rules.ts';
import { keyPhrases } from '../key-phrases.ts';
import { lessonLabel } from '../lesson-label.ts';
import { ReportProblemSheet, type ReportTarget } from '../ReportProblem.tsx';
import { chooseReviewQueue, reviewScope, withoutMissingExercises } from '../review.ts';
import { TipSheet, visibleTips, type GuidePhrase } from '../Tips.tsx';
import { WordHintScope } from '../word-hints.tsx';
import type { LessonNavigation, LessonPorts, MediaUri } from './ports.ts';

type Ready = {
  ctx: GradeContext;
  courseId: string;
  /** Media of the lesson's own items. */
  packMedia: MediaUri;
  /** For problem reports (T280): the pack version and the course's target language. */
  packVersion: number;
  languageCode: string;
  /** The course outline, for the lesson's friendly label. */
  outline: CourseOutline;
  /** The report sheet, when open, and whether this exercise was reported. */
  report?: ReportTarget | undefined;
  reported?: boolean;
  /** Items from earlier units' packs in a review (T276), and where their media is. */
  earlierItemIds: ReadonlySet<string>;
  earlierMedia?: MediaUri | undefined;
  learningItems: ReadonlyMap<string, LearningItem>;
  /** Items withdrawn on this device: never presented (FR-013). */
  withdrawn: ReadonlySet<string>;
  /** The unit's visible Tips (FR-072), and the ones the sheet is showing, if open. */
  tips: Tip[];
  openTips?: Tip[] | undefined;
  /** The unit's guidebook (FR-094; T275), when the unit has key phrases. */
  guide?: { unitNumber: number; phrases: GuidePhrase[] } | undefined;
  /** The sheet was opened from the header, as the guidebook (not a unit-start Tip). */
  guideOpen?: boolean;
  session: Session;
  answers: SavedAnswer[];
  /** The "I can't use audio" setting: listening exercises offer their text version (FR-032). */
  cantUseAudio: boolean;
  /** The "Autoplay audio" setting (FR-079). */
  autoplayAudio: boolean;
  /** The course's speech source, or null when it has none (T117). */
  speechSource: SpeechSource | null;
  /** Microphone consent on this device (FR-024; never synced). */
  micConsent: boolean;
};

/** The speaking gate for the current showing of an exercise. */
type Gate = { key: string; state: 'checking' | 'needsConsent' | 'ready' | 'unavailable' };

type State =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'needsDownload'; offline: boolean }
  | { kind: 'engineUnavailable' }
  | ({ kind: 'ready'; feedback?: { graded: Graded; next: Session } } & Ready);

export function LessonRunner({
  lessonId,
  ports,
  navigation,
}: {
  lessonId: string;
  ports: LessonPorts;
  navigation: LessonNavigation;
}) {
  const t = useT();
  const { content, attempts, settings, reports, network } = ports;
  const { adapters: speechAdapters, microphone } = ports.speech;
  // The host's callbacks, current on every render, without reloading the lesson when they change.
  const nav = useRef(navigation);
  nav.current = navigation;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const busy = useRef(false);
  const theme = useTheme();
  const styles = useStyles(makeStyles);

  /** Set while the lesson is a jump-ahead test (T287): its outline, for the result. */
  const jump = useRef<{ outline: CourseOutline } | undefined>(undefined);
  /** Opens the completion screen with the number of exercises answered: skipped ones are not
   * counted (decided 2026-11-29). A jump-ahead test opens its result instead, after recording a
   * pass (FR-102). */
  const finish = useCallback(
    (done: Session) => {
      if (jump.current) {
        void attempts
          .finishJumpAhead(jump.current.outline, lessonId, done.serialize())
          .then((outcome) => nav.current.onFinish({ kind: 'jumpAhead', lessonId, outcome }));
        return;
      }
      nav.current.onFinish({
        kind: 'complete',
        lessonId,
        answered: done.serialize().answered.length,
      });
    },
    [attempts, lessonId],
  );

  useEffect(() => {
    let live = true;
    (async () => {
      const found = await content.loadLesson(lessonId);
      if (!found) {
        if (await content.isInstalled(lessonId)) return live && setState({ kind: 'unavailable' });
        const offline = !(await network()).connected;
        return live && setState({ kind: 'needsDownload', offline });
      }
      const { lesson, exercises, items, learningItems } = found.lesson;
      const itemMap = new Map(items.map((i) => [i.itemId, i]));
      const ctx: GradeContext = {
        items: itemMap,
        target: found.profile,
        base: found.baseProfile,
        lessonDefault: lesson.defaultStrictness,
      };
      const courseId = found.courseId;
      const withdrawn = new Set(found.withdrawnItemIds);
      // Exercises that depend on withdrawn items are skipped without penalty, on a fresh start
      // and on resume (FR-013; T079).
      const speechSource = resolveSpeechSource(found.speech, speechAdapters);
      const opts = {
        seenLearningItemIds: await attempts.seenLearningItemIds(courseId),
        withdrawnItemIds: withdrawn,
        // A course with no text-to-speech provider starts with listening skipped (T234).
        listeningEnabled: found.audio && (await settings.getSetting(LISTENING_SETTING_KEY, true)),
        speechSource: sessionSpeechSource(speechSource),
        speakingEnabled: await settings.getSetting(SPEAKING_SETTING_KEY, true),
      };
      // A review node or section review node (T276): its queue mixes its own pool with
      // exercises of earlier units' installed packs, chosen offline from the item history.
      let allExercises = exercises;
      let allLearningItems = learningItems;
      const earlierItemIds = new Set<string>();
      let earlierMedia: MediaUri | undefined;
      let queue: string[] | undefined;
      if (lesson.kind === 'review' || lesson.kind === 'sectionReview') {
        const { earlier } = reviewScope(found.outline, lesson);
        const material = await content.earlierMaterial(
          found,
          earlier.flatMap((u) => u.lessons),
        );
        const speaking = opts.speechSource !== 'none' && opts.speakingEnabled;
        queue = chooseReviewQueue({
          outline: found.outline,
          lesson,
          pool: exercises,
          poolLearningItems: learningItems,
          material,
          history: await attempts.itemHistory(courseId),
          attemptNo: await attempts.attemptCount(lessonId),
          playable: (e) =>
            !e.dependsOnItemIds.some((id) => withdrawn.has(id) || found.courseWithdrawn.has(id)) &&
            (e.modality !== 'listening' || opts.listeningEnabled) &&
            (e.modality !== 'speaking' || speaking),
        });
        allExercises = [...exercises, ...material.exercises];
        allLearningItems = [
          ...learningItems,
          ...material.learningItems.filter(
            (l) => !learningItems.some((x) => x.learningItemId === l.learningItemId),
          ),
        ];
        for (const i of material.items) {
          if (!itemMap.has(i.itemId)) {
            itemMap.set(i.itemId, i);
            earlierItemIds.add(i.itemId);
          }
        }
        earlierMedia = material.mediaUri;
      }
      if (lesson.kind === 'jumpAhead') {
        // A jump-ahead test (T287): reading and writing only, no hints, no "new" markers.
        jump.current = { outline: found.outline };
        queue = chooseJumpAheadQueue({
          outline: found.outline,
          lessonId,
          pool: exercises.filter((e) => lesson.exerciseIds.includes(e.exerciseId)),
          learningItems,
          count: lesson.presentCount ?? lesson.exerciseIds.length,
          playable: (e) =>
            e.modality === 'readWrite' && !e.dependsOnItemIds.some((id) => withdrawn.has(id)),
          completed: await attempts.completedLessons(),
          attemptNo: await attempts.attemptCount(lessonId),
        });
      }
      const saved = await attempts.loadAttempt(lessonId);
      const restored = saved
        ? restoreLessonSession(
            lesson,
            allExercises,
            withoutMissingExercises(saved.session, allExercises),
            opts,
          )
        : undefined;
      const s = restored?.ok
        ? restored.value
        : createLessonSession(lesson, allExercises, { ...opts, ...(queue ? { queue } : {}) });
      const answers = restored?.ok ? (saved!.answers as SavedAnswer[]) : [];
      const tips = visibleTips(found.lesson.tips, ctx.items, withdrawn);
      const units = unitsInOrder(found.outline.sections);
      const unitIndex = units.findIndex((u) => u.lessons.includes(lessonId));
      const unit = units[unitIndex];
      const phrases = unit?.keyPhraseIds?.length
        ? keyPhrases(unit.keyPhraseIds, found.lesson, ctx.items, withdrawn, found.mediaUri)
        : [];
      // A unit-start Tip shows once, before the first exercise of the first lesson started.
      const seenTips = await attempts.seenTipIds();
      const startTips = tips.filter((tip) => tip.showAtUnitStart && !seenTips.has(tip.tipId));
      if (!live) return;
      const cantUseAudio = await settings.getSetting(CANT_USE_AUDIO_SETTING_KEY, false);
      const autoplayAudio = await settings.getSetting(AUTOPLAY_AUDIO_SETTING_KEY, true);
      const micConsent = await settings.getSetting(MIC_CONSENT_SETTING_KEY, false);
      if (!live) return;
      if (s.isComplete()) return finish(s);
      setState({
        kind: 'ready',
        ctx,
        courseId,
        packMedia: found.mediaUri,
        learningItems: new Map(allLearningItems.map((l) => [l.learningItemId, l])),
        earlierItemIds,
        earlierMedia,
        packVersion: found.packVersion,
        outline: found.outline,
        languageCode: found.profile.languageCode,
        withdrawn,
        tips,
        openTips: startTips.length ? startTips : undefined,
        guide: phrases.length ? { unitNumber: unitIndex + 1, phrases } : undefined,
        session: s,
        answers,
        cantUseAudio,
        autoplayAudio,
        speechSource,
        micConsent,
      });
    })().catch(() => live && setState({ kind: 'unavailable' }));
    return () => {
      live = false;
    };
  }, [content, attempts, settings, network, lessonId, finish, speechAdapters]);

  /** Saves the attempt and appends the latest answer's item outcomes, together (FR-036). */
  const save = useCallback(
    (session: Session, answers: SavedAnswer[], courseId: string) => {
      const last = answers.at(-1)!;
      return attempts.saveAttempt(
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
    [attempts, lessonId],
  );

  const exercise = state.kind === 'ready' ? state.session.next() : null;

  const closeTips = useCallback(async () => {
    if (state.kind !== 'ready' || !state.openTips) return;
    const shown = state.openTips;
    setState({ ...state, openTips: undefined, guideOpen: false });
    for (const tip of shown) if (tip.showAtUnitStart) await attempts.markTipSeen(tip.tipId);
  }, [state, attempts]);

  /** Skips speaking for the rest of the attempt and saves at once, like "can't listen now":
   * speaking exercises leave the queue or become their replacements (FR-025, FR-027). */
  const skipSpeaking = useCallback(
    async (ready: Extract<State, { kind: 'ready' }>) => {
      const next = ready.session.speechUnavailable();
      await attempts.saveAttempt(lessonId, { session: next.serialize(), answers: ready.answers });
      if (next.isComplete()) return finish(next);
      setState({ ...ready, session: next, feedback: undefined });
    },
    [attempts, lessonId, finish],
  );

  const onAnswer = useCallback(
    async (answer: AnswerInput) => {
      if (state.kind !== 'ready' || !exercise || state.feedback || busy.current) return;
      busy.current = true;
      try {
        const graded = gradeExercise(exercise, answer, state.ctx);
        // A verification judgement that does not match the phrase: speech checking is
        // unavailable, not an answer (contracts/engine-api.md; FR-025).
        if (!('outcome' in graded) && graded.error === 'INVALID_JUDGEMENT') {
          return await skipSpeaking(state);
        }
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
        setState({ ...state, answers, feedback: { graded, next }, reported: false });
      } finally {
        busy.current = false;
      }
    },
    [state, exercise, save, skipSpeaking],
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
      await attempts.saveAttempt(lessonId, { session: next.serialize(), answers: state.answers });
      if (next.isComplete()) return finish(next);
      setState({ ...state, session: next });
    } finally {
      busy.current = false;
    }
  }, [state, attempts, lessonId, finish]);

  const onSpeechUnavailable = useCallback(async () => {
    if (state.kind !== 'ready' || state.feedback || busy.current) return;
    busy.current = true;
    try {
      await skipSpeaking(state);
    } finally {
      busy.current = false;
    }
  }, [state, skipSpeaking]);
  const speechOff = useRef(onSpeechUnavailable);
  speechOff.current = onSpeechUnavailable;

  const onAllowConsent = useCallback(async () => {
    if (state.kind !== 'ready') return;
    await settings.setSetting(MIC_CONSENT_SETTING_KEY, true);
    setState({ ...state, micConsent: true });
  }, [state, settings]);

  // The speaking gate (T118; FR-024, FR-025), once per showing of a speaking exercise, and when
  // the learner taps "Speak instead" on a typed exercise.
  const [gate, setGate] = useState<Gate | null>(null);
  /** The showing (gate key) on which the learner tapped "Speak instead". */
  const [speakRequested, setSpeakRequested] = useState('');
  const requested = useRef('');
  const ready = state.kind === 'ready' ? state : undefined;
  const gateKey = exercise ? `${exercise.exerciseId}#${ready!.session.serialize().position}` : '';
  const speaking = !!exercise && modalityOf(exercise.type) === 'speaking';
  const speakingSkipped = !!ready?.session.serialize().skippedModalities.includes('speaking');
  const typed = !!exercise && inputKindOf(exercise.type) === 'typed';
  const canSpeakInstead =
    !!ready && typed && !ready.feedback && !speakingSkipped && !!ready.speechSource;
  const asked = canSpeakInstead && speakRequested === gateKey;
  const wantsGate =
    !!ready && !!exercise && !ready.feedback && !speakingSkipped && (speaking || asked);
  const speechSource = ready?.speechSource ?? null;
  const micConsent = ready?.micConsent ?? false;
  useEffect(() => {
    if (!wantsGate) return;
    const key = `${gateKey}|${micConsent}`;
    if (requested.current === key) return;
    requested.current = key;
    setGate({ key: gateKey, state: 'checking' });
    void speakingGate({ source: speechSource, consented: micConsent, microphone }).then((g) => {
      if (requested.current !== key) return;
      if (g.state === 'ready') return setGate({ key: gateKey, state: 'ready' });
      if (g.state === 'needsConsent') return setGate({ key: gateKey, state: 'needsConsent' });
      setGate({ key: gateKey, state: 'unavailable' });
      void speechOff.current();
    });
  }, [wantsGate, gateKey, micConsent, speechSource, speaking, microphone]);
  const gateState = gate?.key === gateKey ? gate.state : 'checking';

  // An exercise with no component is skipped without penalty rather than blocking the lesson.
  const unsupported = !!exercise && !EXERCISE_COMPONENTS[exercise.type];
  useEffect(() => {
    if (unsupported) void onMediaFailure();
  }, [unsupported, onMediaFailure]);

  const packMedia = state.kind === 'ready' ? state.packMedia : undefined;
  const earlierItemIds = state.kind === 'ready' ? state.earlierItemIds : undefined;
  const earlierMedia = state.kind === 'ready' ? state.earlierMedia : undefined;
  const mediaUri = useMemo(
    () => (item: ContentItem) =>
      (item.itemId && earlierItemIds?.has(item.itemId) && earlierMedia
        ? earlierMedia
        : packMedia)?.(item),
    [packMedia, earlierItemIds, earlierMedia],
  );
  const screenReader = useScreenReaderEnabled();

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
            onPress={() => nav.current.onToDownloads()}
          />
          <Button
            label={t('lesson.back')}
            variant="secondary"
            onPress={() => nav.current.onClose()}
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
            onPress={() => nav.current.onClose()}
          />
        </View>
      </Screen>
    );
  }

  const Component = exercise ? EXERCISE_COMPONENTS[exercise.type] : undefined;
  const speech: SpeechProps | undefined =
    state.speechSource && gateState === 'ready' && !speakingSkipped && (speaking || asked)
      ? {
          source: state.speechSource,
          languageCode: state.ctx.target.languageCode,
          onUnavailable: () => void onSpeechUnavailable(),
        }
      : undefined;
  const newItems = exercise ? newItemsFor(exercise, state) : [];
  const progressSession = state.feedback?.next ?? state.session;
  const { done, total } = progressSession.progress();
  // The bottom edge is left to the exercise's bottom bar or the feedback panel: their
  // background runs under the home indicator and they pad their content by the inset (FR-076).
  const listeningSkipped = state.session.serialize().skippedModalities.includes('listening');
  return (
    <LessonAudioProvider
      items={state.ctx.items}
      learningItems={state.learningItems.values()}
      withdrawn={state.withdrawn}
      mediaUri={mediaUri}
      canPlay={!state.cantUseAudio}
      // Never under a Tip sheet: the prompt plays once the sheet closes.
      autoplay={state.autoplayAudio && !screenReader && !listeningSkipped && !state.openTips}
    >
      <Screen testID="lesson-screen" edges={['top', 'left', 'right']}>
        <View style={styles.top}>
          <IconButton
            icon="close"
            accessibilityLabel={t('lesson.close')}
            onPress={() => nav.current.onClose()}
            testID="lesson-close"
          />
          <View style={styles.progress}>
            <ProgressBar done={done} total={total} accessibilityLabel={t('lesson.progressLabel')} />
          </View>
          {jump.current ? (
            <Text variant="label" color="textMuted" testID="jump-header">
              {t('lesson.jump.header')}
            </Text>
          ) : null}
          {!jump.current && (state.tips.length > 0 || state.guide) && (
            <IconButton
              icon={state.guide ? 'guidebook' : 'tip'}
              accessibilityLabel={state.guide ? t('tips.guidebook') : t('tips.open')}
              onPress={() => setState({ ...state, openTips: state.tips, guideOpen: true })}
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
          {exercise && (speaking || asked) && gateState === 'needsConsent' ? (
            <MicConsent
              onAllow={() => void onAllowConsent()}
              // "Not now" on "Speak instead" just returns to typing; on a speaking exercise it is
              // "can't speak now" (FR-027).
              onNotNow={() => (speaking ? void onSpeechUnavailable() : setSpeakRequested(''))}
            />
          ) : exercise && Component ? (
            <WordHintScope
              key={gateKey}
              off={!!jump.current}
              hiddenTexts={answerTexts(exercise, state)}
              baseLanguageTag={state.ctx.base.screenReaderLang}
            >
              {!audioPromptId(exercise, state.ctx) ? (
                <PromptAutoplay itemId={promptToPlay(exercise, state)} />
              ) : null}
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
                {...(speech ? { speech } : {})}
                {...(canSpeakInstead ? { onRequestSpeech: () => setSpeakRequested(gateKey) } : {})}
                {...(speaking ? { onCantSpeak: () => void onSpeechUnavailable() } : {})}
              />
            </WordHintScope>
          ) : null}
        </View>
        {state.feedback && (
          <Feedback
            graded={state.feedback.graded}
            onContinue={onContinue}
            reported={state.reported}
            onReport={() =>
              exercise &&
              setState({
                ...state,
                report: {
                  base: {
                    languageCode: state.languageCode,
                    courseId: state.courseId,
                    lessonId,
                    packVersion: state.packVersion,
                    exerciseId: exercise.exerciseId,
                    itemIds: exercise.dependsOnItemIds,
                  },
                  input: state.feedback!.graded.input,
                  answerProfile: state.feedback!.graded.profile,
                  lessonLabel: lessonLabel(state.outline, lessonId, t),
                  exerciseLabel: t('lesson.report.exerciseOf', { done: done + 1, total }),
                },
              })
            }
          />
        )}
        {state.report ? (
          <ReportProblemSheet
            sink={reports}
            target={state.report}
            onClose={() => setState({ ...state, report: undefined })}
            onQueued={() => setState({ ...state, report: undefined, reported: true })}
          />
        ) : null}
        {state.openTips ? (
          <TipSheet
            visible
            tips={state.openTips}
            items={state.ctx.items}
            target={state.ctx.target}
            base={state.ctx.base}
            onClose={() => void closeTips()}
            mediaUri={mediaUri}
            {...(state.guide && state.guideOpen ? { guidebook: state.guide } : {})}
          />
        ) : null}
      </Screen>
    </LessonAudioProvider>
  );
}

const textOf = (state: Ready, itemId: string) => state.ctx.items.get(itemId)?.text;

/** The texts a word hint must not reveal: the exercise's accepted answers (FR-081). */
const answerTexts = (exercise: Exercise, state: Ready): string[] =>
  exercise.accepted.flatMap((a) => [a.text, textOf(state, a.itemId) ?? '']).filter(Boolean);

/** The prompt that plays as the exercise opens: its first target-language prompt (T238). */
const promptToPlay = (exercise: Exercise, state: Ready): string | undefined =>
  exercise.promptItemIds.find(
    (id) =>
      state.ctx.items.get(id)?.kind === 'text' &&
      state.ctx.items.get(id)?.languageCode === state.ctx.target.languageCode,
  );

/** Plays the exercise's prompt once as it opens, when the lesson allows autoplay (FR-079). */
function PromptAutoplay({ itemId }: { itemId: string | undefined }) {
  useAutoplay(itemId);
  return null;
}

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
