// Type a translation, in either direction (T060; FR-006). Typed answers default to lenient
// strictness (FR-017), graded with the answer language's profile.
import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { useT } from '../i18n/index.ts';
import { color, minTouchTarget, radius, space, type as typeScale } from '../ui/tokens.ts';
import { ExerciseFrame, ItemText, profileOf, type ExerciseProps } from './shared.tsx';

export function AnswerField({
  value,
  onChange,
  onSubmit,
  disabled,
  languageTag,
  direction,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  languageTag: string;
  direction: 'ltr' | 'rtl';
}) {
  const t = useT();
  return (
    <TextInput
      testID="exercise-input"
      accessibilityLabel={t('exercises.answerInput')}
      accessibilityLanguage={languageTag}
      value={value}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      editable={!disabled}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      returnKeyType="done"
      style={[styles.input, { writingDirection: direction }]}
    />
  );
}

export function TypeTranslation({ exercise, ctx, disabled, onAnswer }: ExerciseProps) {
  const [value, setValue] = useState('');
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const submit = () => value.trim() && onAnswer({ kind: 'typed', value });
  return (
    <ExerciseFrame
      instructionKey="exercises.typeTranslation.instruction"
      canCheck={value.trim().length > 0}
      disabled={disabled}
      onCheck={submit}
    >
      {exercise.promptItemIds.map((id) => (
        <ItemText key={id} ctx={ctx} itemId={id} />
      ))}
      <AnswerField
        value={value}
        onChange={setValue}
        onSubmit={submit}
        disabled={disabled}
        languageTag={answerIn.screenReaderLang}
        direction={answerIn.direction}
      />
    </ExerciseFrame>
  );
}

const styles = StyleSheet.create({
  input: {
    ...typeScale.target,
    minHeight: minTouchTarget,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    color: color.text,
    backgroundColor: color.background,
  },
});
