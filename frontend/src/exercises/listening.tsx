// Shared pieces for the listening exercises (T108; FR-007, FR-032; screens.md 4).
//
// ListenCard: the prompt's audio clip, with play and slow-play buttons, replayable without limit
// at normal and slow speed (audio.ts). It stays usable while feedback shows, so the learner can
// listen again after answering. A clip that cannot load is a media failure: the runner skips the
// exercise without penalty. It plays once by itself as the exercise opens when the lesson allows
// autoplay (T238; FR-079, FR-083), and shares the lesson's one-clip-at-a-time rule: a play here
// stops any other clip, and a tile or word played elsewhere stops this one.
//
// AccessibleAlternative: every listening exercise declares one (data-model.md
// `Exercise.accessibleAlternative`; FR-032; constitution Principle X). The text version would let
// a learner bypass listening practice, so "Show as text" is offered only when a screen reader is
// running or the learner has turned on "I can't use audio" (decided 2026-11-29). Everyone else
// gets "Skip this exercise", without penalty, on every listening exercise, besides "Can't listen
// now" for the rest of the lesson.
import type { Exercise } from '@soro/content-schema';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { useClip, type Speed } from '../lesson/audio.ts';
import { useLessonAudio } from '../lesson/item-audio.tsx';
import { rateFor, usePlaybackSpeed } from '../lesson/playback-speed.tsx';
import type { GradeContext } from '../lesson/grade.ts';
import { Button } from '../ui/Button.tsx';
import { SpeakerButton } from '../ui/SpeakerButton.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { ItemText, type ExerciseProps } from './shared.tsx';

/** The exercise's audio prompt: its first prompt item of kind `audio`. */
export const audioPromptId = (exercise: Exercise, ctx: GradeContext): string | undefined =>
  exercise.promptItemIds.find((id) => ctx.items.get(id)?.kind === 'audio');

export function ListenCard({
  exercise,
  ctx,
  mediaUri,
  onMediaFailure,
}: Pick<ExerciseProps, 'exercise' | 'ctx' | 'mediaUri' | 'onMediaFailure'>) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const id = audioPromptId(exercise, ctx);
  const item = id === undefined ? undefined : ctx.items.get(id);
  const { play, stop } = useClip(item ? mediaUri(item) : undefined, onMediaFailure);
  const { playbackSpeed } = usePlaybackSpeed();
  const audio = useLessonAudio();
  const { claim, autoplay } = audio;
  useEffect(() => claim(stop), [claim, stop]);
  const playOnly = (speed: Speed) => {
    audio.stop();
    play(speed);
  };
  // Once per showing, when autoplay is (or first becomes) allowed.
  const autoplayed = useRef(false);
  useEffect(() => {
    if (autoplayed.current || !autoplay) return;
    autoplayed.current = true;
    play('normal');
  }, [autoplay, play]);
  return (
    <View style={styles.card} testID="listen-card">
      <SpeakerButton
        testID="audio-play"
        accessibilityLabel={t('exercises.audio.play')}
        onPress={() => playOnly('normal')}
      />
      <SpeakerButton
        slow
        testID="audio-slow"
        face={t('exercises.audio.slowFace', { rate: rateFor('slow', playbackSpeed) })}
        accessibilityLabel={t('exercises.audio.playSlow')}
        onPress={() => playOnly('slow')}
      />
    </View>
  );
}

/** Whether a screen reader (VoiceOver, TalkBack) is running, kept up to date. */
export function useScreenReaderEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    // A change event is newer than the initial query, so it wins if it arrives first.
    let changed = false;
    void AccessibilityInfo.isScreenReaderEnabled()
      .then((v) => live && !changed && setEnabled(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (v: boolean) => {
      changed = true;
      setEnabled(v);
    });
    return () => {
      live = false;
      sub?.remove();
    };
  }, []);
  return enabled;
}

export function AccessibleAlternative({
  exercise,
  ctx,
  disabled,
  onAlternativeSkip,
  cantUseAudio,
}: Pick<ExerciseProps, 'exercise' | 'ctx' | 'disabled' | 'onAlternativeSkip' | 'cantUseAudio'>) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const [shown, setShown] = useState(false);
  const screenReader = useScreenReaderEnabled();
  const alt = exercise.accessibleAlternative;
  if (alt?.kind === 'text' && alt.itemId && (screenReader || cantUseAudio)) {
    return shown ? (
      <View style={styles.alternative} testID="alternative-text">
        <Text variant="label" color="textMuted">
          {t('exercises.alternative.textLabel')}
        </Text>
        <ItemText ctx={ctx} itemId={alt.itemId} small />
      </View>
    ) : (
      <Button
        label={t('exercises.alternative.showText')}
        variant="ghost"
        disabled={disabled}
        onPress={() => setShown(true)}
        testID="alternative-show"
      />
    );
  }
  if (alt && onAlternativeSkip) {
    return (
      <Button
        label={t('exercises.alternative.skip')}
        variant="ghost"
        disabled={disabled}
        onPress={onAlternativeSkip}
        testID="alternative-skip"
      />
    );
  }
  return null;
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    // screens.md 4: the listen card on `surface`, `radius-l`, raised in light.
    card: {
      flexDirection: 'row',
      gap: t.space[3],
      padding: t.space[4],
      borderRadius: t.radius.l,
      backgroundColor: t.color.surface,
      boxShadow: t.shadow.raised,
    },
    alternative: {
      gap: t.space[1],
      padding: t.space[3],
      borderRadius: t.radius.m,
      backgroundColor: t.color.surfaceSunken,
    },
  });
