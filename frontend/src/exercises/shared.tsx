// Shared pieces for exercise components (T060, T222; FR-006, FR-011, FR-030, Principle X).
// Layout follows docs/design/screens.md "Exercise screens": the instruction in `title`, the
// exercise body, and a bottom bar holding Check (and, for audio-dependent exercises, "Can't
// listen now" above it; T109, FR-027). Speaking exercises (T118) have no Check: the attempt is
// judged when the learner stops recording. Their bar holds "Can't speak now" (FR-027).
import type { ContentItem, Exercise, LanguageProfile } from '@soro/content-schema';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT, type MessageKey } from '../i18n/index.ts';
import type { AnswerInput, GradeContext } from '../lesson/grade.ts';
import { useLessonAudio } from '../lesson/item-audio.tsx';
import { HintedText } from '../lesson/word-hints.tsx';
import type { SpeechProps } from '../speech/attempt.ts';
import { BottomBar } from '../ui/BottomBar.tsx';
import { Button } from '../ui/Button.tsx';
import { ChoiceOption } from '../ui/ChoiceOption.tsx';
import { SpeakerButton } from '../ui/SpeakerButton.tsx';
import type { TargetStyle } from '../ui/TargetText.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';

export type ExerciseProps = {
  exercise: Exercise;
  ctx: GradeContext;
  /** The file URI of an image or audio item inside the installed pack. */
  mediaUri: (item: ContentItem) => string | undefined;
  /** True once answered: the inputs are locked while feedback shows. */
  disabled: boolean;
  onAnswer: (answer: AnswerInput) => void;
  /** An image or audio file failed to load; the runner skips the exercise (Assumptions). */
  onMediaFailure: () => void;
  /** The learner took the exercise's accessible "skip" alternative; the runner skips it without
   * penalty (FR-032). */
  onAlternativeSkip?: () => void;
  /** "Can't listen now": the runner skips listening for the rest of the lesson (FR-027). Given
   * only for audio-dependent exercises. */
  onCantListen?: () => void;
  /** The learner's "I can't use audio" setting: listening exercises offer their text version
   * (FR-032), as they do while a screen reader runs. */
  cantUseAudio?: boolean;
  /** Speech checking, when it can be used for this exercise (T118; FR-009, FR-022, FR-025).
   * Given to speaking exercises once the speaking gate is passed, and to a typed exercise once
   * the learner has asked to speak instead and the gate has passed. */
  speech?: SpeechProps;
  /** Typed exercises: the learner tapped "Speak instead" (FR-009). Given whenever the language
   * has a speech source and speaking is on; the runner then asks for consent if it has not been
   * given, checks the microphone, and passes `speech`. */
  onRequestSpeech?: () => void;
  /** "Can't speak now": the runner skips speaking for the rest of the lesson (FR-027). Given to
   * speaking exercises. */
  onCantSpeak?: () => void;
};

export const profileOf = (ctx: GradeContext, itemId: string): LanguageProfile =>
  ctx.items.get(itemId)?.languageCode === ctx.target.languageCode ? ctx.target : ctx.base;

const isTarget = (ctx: GradeContext, itemId: string) =>
  ctx.items.get(itemId)?.languageCode === ctx.target.languageCode;

/** Text of an item in its own language, announced as that language (FR-030). Target-language
 * text is never altered (FR-011) and is always set in a target style (FR-077); base-language
 * prompts are interface copy, set in `title`, or `body` when `small`. A target-language prompt
 * with a clip has a play control at its start (T238; FR-079), and its learning-item words show
 * hints when tapped (T240; FR-081). */
export function ItemText({
  ctx,
  itemId,
  target = 'targetHero',
  small,
}: {
  ctx: GradeContext;
  itemId: string;
  target?: TargetStyle;
  small?: boolean;
}) {
  const t = useT();
  const audio = useLessonAudio();
  const styles = useStyles(makeStyles);
  const item = ctx.items.get(itemId);
  const profile = profileOf(ctx, itemId);
  if (isTarget(ctx, itemId)) {
    const text = (
      <HintedText
        id={itemId}
        text={item?.text ?? ''}
        profile={profile}
        variant={small ? 'targetBody' : target}
      />
    );
    if (small || !audio.hasClip(itemId)) return text;
    return (
      <View style={styles.prompt}>
        <SpeakerButton
          testID={`play-${itemId}`}
          accessibilityLabel={t('exercises.audio.play')}
          onPress={() => audio.play(itemId)}
        />
        <View style={styles.promptText}>{text}</View>
      </View>
    );
  }
  return (
    <Text
      variant={small ? 'body' : 'title'}
      color={small ? 'textMuted' : 'text'}
      accessibilityLanguage={profile.screenReaderLang}
      style={{ writingDirection: profile.direction }}
    >
      {item?.text ?? ''}
    </Text>
  );
}

/** The exercise layout: a scrolling body (instruction, then the exercise) and a bottom bar with
 * Check. Once answered (`disabled`), Check goes and the feedback panel takes the bottom. */
export function ExerciseFrame({
  instructionKey,
  children,
  canCheck,
  disabled,
  onCheck,
  onCantListen,
  onCantSpeak,
  noCheck,
}: {
  instructionKey: MessageKey;
  children: ReactNode;
  canCheck: boolean;
  disabled: boolean;
  onCheck: () => void;
  onCantListen?: (() => void) | undefined;
  onCantSpeak?: (() => void) | undefined;
  /** Speaking: no Check button, the attempt is judged automatically (screens.md 4). */
  noCheck?: boolean;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.frame}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text variant="title" accessibilityRole="header">
          {t(instructionKey)}
        </Text>
        {children}
      </ScrollView>
      {!disabled && (
        <BottomBar>
          {onCantListen && (
            <Button
              label={t('lesson.cantListen')}
              variant="ghost"
              onPress={onCantListen}
              testID="cant-listen"
              block
            />
          )}
          {onCantSpeak && (
            <Button
              label={t('speaking.cantSpeak')}
              variant="ghost"
              onPress={onCantSpeak}
              testID="cant-speak"
              block
            />
          )}
          {!noCheck && (
            <Button
              label={t('lesson.check')}
              disabled={!canCheck}
              onPress={onCheck}
              testID="exercise-check"
              block
            />
          )}
        </BottomBar>
      )}
    </View>
  );
}

/** Renders a prompt sentence with its "___" blank shown as a gap and announced as "blank". */
export function BlankSentence({ ctx, itemId }: { ctx: GradeContext; itemId: string }) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const item = ctx.items.get(itemId);
  const profile = profileOf(ctx, itemId);
  const text = item?.text ?? '';
  const [before, after] = text.includes('___') ? text.split('___', 2) : [text, undefined];
  const hints = useLessonAudio().forms.size > 0;
  if (isTarget(ctx, itemId) && hints) {
    // With hints, each half is its own hinted text and the gap is announced as "blank".
    return (
      <View style={[styles.blankRow, { direction: profile.direction }]}>
        {before ? <HintedText id={`${itemId}.before`} text={before} profile={profile} /> : null}
        {after !== undefined && (
          <Text variant="targetL" accessibilityLabel={t('exercises.blank')} style={styles.blank}>
            {'   '}
          </Text>
        )}
        {after ? <HintedText id={`${itemId}.after`} text={after} profile={profile} /> : null}
      </View>
    );
  }
  return (
    <Text
      variant={isTarget(ctx, itemId) ? 'targetL' : 'title'}
      accessibilityLanguage={profile.screenReaderLang}
      accessibilityLabel={after === undefined ? text : `${before}${t('exercises.blank')}${after}`}
      style={{ writingDirection: profile.direction }}
    >
      {before}
      {after !== undefined && <Text style={styles.blank}>{'   '}</Text>}
      {after}
    </Text>
  );
}

export type Option = {
  key: string;
  label: string;
  languageTag: string;
  /** True for target-language text (target style). */
  target: boolean;
  content?: ReactNode;
};

/** A single-choice list of ChoiceOptions. The selected one is shown with a border, fill and check
 * icon and its checked state (not colour alone, FR-031). */
export function OptionList({
  options,
  selected,
  disabled,
  onSelect,
  testIDPrefix = 'option',
}: {
  options: Option[];
  selected: string | undefined;
  disabled: boolean;
  onSelect: (key: string) => void;
  testIDPrefix?: string;
}) {
  const styles = useStyles(makeStyles);
  const audio = useLessonAudio();
  return (
    <View accessibilityRole="radiogroup" style={styles.options}>
      {options.map((o, i) => (
        <ChoiceOption
          key={o.key}
          testID={`${testIDPrefix}-${o.key}`}
          index={i + 1}
          label={o.label}
          languageTag={o.languageTag}
          state={o.key === selected ? 'selected' : 'idle'}
          disabled={disabled}
          // A target-language option plays its clip on the same tap that selects it (T239).
          audible={o.target && audio.hasClip(o.key)}
          onPress={() => {
            if (o.target) audio.play(o.key);
            onSelect(o.key);
          }}
          target={o.target}
        >
          {o.content}
        </ChoiceOption>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    frame: { flex: 1 },
    body: { paddingHorizontal: t.space[5], paddingVertical: t.space[6], gap: t.space[6] },
    blank: { textDecorationLine: 'underline', textDecorationColor: t.color.borderStrong },
    options: { gap: t.space[3] },
    prompt: { flexDirection: 'row', alignItems: 'center', gap: t.space[3] },
    promptText: { flex: 1 },
    blankRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' },
  });

/** Options for text items, each announced in its own language. */
export function itemOptions(ctx: GradeContext, itemIds: readonly string[]): Option[] {
  return itemIds.map((id) => ({
    key: id,
    label: ctx.items.get(id)?.text ?? '',
    languageTag: profileOf(ctx, id).screenReaderLang,
    target: isTarget(ctx, id),
  }));
}
