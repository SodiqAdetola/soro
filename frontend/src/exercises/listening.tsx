// Shared pieces for the listening exercises (T108; FR-007, FR-032; screens.md 4).
//
// ListenCard: the prompt's audio clip, with play and slow-play buttons, replayable without limit
// at normal and slow speed (audio.ts). It stays usable while feedback shows, so the learner can
// listen again after answering. A clip that cannot load is a media failure: the runner skips the
// exercise without penalty.
//
// AccessibleAlternative: every listening exercise declares one (data-model.md
// `Exercise.accessibleAlternative`). It is offered to everyone, not only to screen-reader users
// (constitution Principle X: no single-sense exercises): "Show as text" reveals the text
// equivalent; "Skip this exercise" skips it without penalty.
import type { Exercise } from '@soro/content-schema';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { RATES, useClip } from '../lesson/audio.ts';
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
  const { play } = useClip(item ? mediaUri(item) : undefined, onMediaFailure);
  return (
    <View style={styles.card} testID="listen-card">
      <SpeakerButton
        testID="audio-play"
        accessibilityLabel={t('exercises.audio.play')}
        onPress={() => play('normal')}
      />
      <SpeakerButton
        slow
        testID="audio-slow"
        face={t('exercises.audio.slowFace', { rate: RATES.slow })}
        accessibilityLabel={t('exercises.audio.playSlow')}
        onPress={() => play('slow')}
      />
    </View>
  );
}

export function AccessibleAlternative({
  exercise,
  ctx,
  disabled,
  onAlternativeSkip,
}: Pick<ExerciseProps, 'exercise' | 'ctx' | 'disabled' | 'onAlternativeSkip'>) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const [shown, setShown] = useState(false);
  const alt = exercise.accessibleAlternative;
  if (alt?.kind === 'text' && alt.itemId) {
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
  if (alt?.kind === 'skip' && onAlternativeSkip) {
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
