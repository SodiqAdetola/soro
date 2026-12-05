// AnswerField (T221; bundle.css `.so-field`): a typed answer in the target body style, on
// `surface-sunken` with a `border-strong` outline that turns `focus` while editing. It never
// autocorrects or capitalises, so the learner's marks are graded exactly as typed. It takes at most
// 200 characters (code points after NFC; FR-098, T292) and simply refuses any edit, typed or
// pasted, that would pass that, so nothing is ever cut later. Native `maxLength` is not used: it
// counts UTF-16 units before NFC, which would refuse a decomposed letter the limit allows.
import { fitsAnswer } from '@soro/content-schema';
import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export function AnswerField({
  value,
  onChange,
  onSubmit,
  disabled,
  languageTag,
  direction,
  accessibilityLabel,
  placeholder,
  testID = 'exercise-input',
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  languageTag: string;
  direction: 'ltr' | 'rtl';
  accessibilityLabel: string;
  placeholder?: string;
  testID?: string;
}) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      accessibilityLanguage={languageTag}
      value={value}
      onChangeText={(next) => {
        if (fitsAnswer(next)) onChange(next);
      }}
      onSubmitEditing={onSubmit}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      editable={!disabled}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      multiline
      submitBehavior="submit"
      returnKeyType="done"
      placeholder={placeholder}
      placeholderTextColor={c.textMuted}
      selectionColor={c.focus}
      allowFontScaling
      style={[
        styles.input,
        {
          borderColor: focused ? c.focus : c.borderStrong,
          color: c.text,
          writingDirection: direction,
        },
      ]}
    />
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    input: {
      ...t.type.targetBody,
      minHeight: 120,
      textAlignVertical: 'top',
      paddingHorizontal: t.space[4],
      paddingVertical: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
      backgroundColor: t.color.surfaceSunken,
    },
  });
