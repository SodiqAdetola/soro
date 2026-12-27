// The speaking exercises (T118; FR-008, FR-009, FR-022 to FR-027; screens.md 4).
//
// Every speaking exercise shows its prompt, then the microphone button: tap to speak, tap again
// to stop. The attempt is then checked by the language's speech source and scored per word by the
// engine; there is no Check button, no replay of the recording and no self-assessment. The
// recording is discarded once checked (speech/attempt.ts; FR-026). "Can't speak now" skips
// speaking for the rest of the lesson; audio-dependent ones (listen and repeat, dialogue
// response) also offer "Can't listen now", which presents their replacement (FR-027, FR-032).
//
// The runner renders a speaking exercise with `speech` only once the speaking gate has passed
// (consent, microphone permission, source available; speech/availability.ts). Without it the
// microphone stays disabled.
//
// SpeakInstead (FR-009): typed exercises whose answer is in the target language offer "Speak
// instead" whenever the language has a speech source and speaking is on (`onRequestSpeech`); it
// is hidden when speech checking is unavailable or the source is `none` (FR-025). Tapping it is
// the learner's own request: the runner shows the consent card first if consent has not been
// given (FR-024), then checks the microphone, and passes `speech`, which opens the microphone.
import type { Exercise } from '@soro/content-schema';
import { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import type { GradeContext } from '../lesson/grade.ts';
import { useSpeechAttempt, type SpeechProps, type SpokenCheck } from '../speech/attempt.ts';
import { Button } from '../ui/Button.tsx';
import { MicButton } from '../ui/MicButton.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { ListenCard } from './listening.tsx';
import { ExerciseFrame, ItemText, profileOf, type ExerciseProps } from './shared.tsx';

const textPrompts = (exercise: Exercise, ctx: GradeContext) =>
  exercise.promptItemIds.filter((id) => ctx.items.get(id)?.kind === 'text');

function useSpokenAnswer(props: ExerciseProps, speech: SpeechProps | undefined) {
  const { exercise, onAnswer } = props;
  const expected = useMemo(() => exercise.accepted.map((a) => a.text), [exercise]);
  const onResult = useCallback(
    (check: SpokenCheck) => onAnswer({ kind: 'spoken', check }),
    [onAnswer],
  );
  return useSpeechAttempt(speech, expected, onResult);
}

function SpeakingExercise({
  instructionKey,
  listen,
  props,
}: {
  instructionKey: MessageKey;
  /** Audio-dependent: the prompt is heard first. */
  listen?: boolean;
  props: ExerciseProps;
}) {
  const { exercise, ctx, disabled, speech, onCantSpeak, onCantListen } = props;
  const styles = useStyles(makeStyles);
  const { phase, toggle } = useSpokenAnswer(props, speech);
  return (
    <ExerciseFrame
      instructionKey={instructionKey}
      canCheck={false}
      disabled={disabled}
      onCheck={() => undefined}
      onCantSpeak={onCantSpeak}
      onCantListen={listen ? onCantListen : undefined}
      noCheck
    >
      {listen && <ListenCard {...props} />}
      {textPrompts(exercise, ctx).map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
      ))}
      <View style={styles.mic}>
        <MicButton phase={phase} disabled={disabled || !speech} onPress={() => void toggle()} />
      </View>
    </ExerciseFrame>
  );
}

export const ReadAloud = (props: ExerciseProps) => (
  <SpeakingExercise instructionKey="speaking.readAloud.instruction" props={props} />
);
export const SpeakTranslation = (props: ExerciseProps) => (
  <SpeakingExercise instructionKey="speaking.speakTranslation.instruction" props={props} />
);
export const ListenRepeat = (props: ExerciseProps) => (
  <SpeakingExercise instructionKey="speaking.listenRepeat.instruction" listen props={props} />
);
export const DialogueRespond = (props: ExerciseProps) => (
  <SpeakingExercise instructionKey="speaking.dialogueRespond.instruction" listen props={props} />
);

/** "Speak instead" on a typed exercise (FR-009). Only for an answer in the target language, since
 * the speech source is the target language's. */
export function SpeakInstead(props: ExerciseProps) {
  const { exercise, ctx, disabled, speech, onRequestSpeech } = props;
  const t = useT();
  const styles = useStyles(makeStyles);
  const { phase, toggle } = useSpokenAnswer(props, speech);
  const inTarget = profileOf(ctx, exercise.accepted[0]!.itemId) === ctx.target;
  if (!inTarget || (!speech && !onRequestSpeech)) return null;
  if (!speech) {
    return (
      <Button
        icon="mic"
        label={t('speaking.speakInstead')}
        variant="ghost"
        disabled={disabled}
        onPress={onRequestSpeech!}
        testID="speak-instead"
      />
    );
  }
  return (
    <View style={styles.mic}>
      <MicButton phase={phase} disabled={disabled} onPress={() => void toggle()} />
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    mic: { alignItems: 'center', paddingVertical: t.space[4] },
  });
