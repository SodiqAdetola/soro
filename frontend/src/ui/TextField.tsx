// TextField (Phase 5; docs/design/README.md "TextField", bundle.css `.so-input`): a single-line
// interface-language field, such as an email address, a code or part of a date. Its visible
// label is also its accessibility label; an error is shown below it in words and announced.
// Target-language answers use AnswerField instead.
import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

export type TextFieldProps = Pick<
  TextInputProps,
  | 'keyboardType'
  | 'autoComplete'
  | 'textContentType'
  | 'inputMode'
  | 'maxLength'
  | 'onSubmitEditing'
  | 'returnKeyType'
  | 'editable'
  | 'autoFocus'
> & {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  testID?: string;
};

export function TextField({ label, value, onChange, error, testID, ...input }: TextFieldProps) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.wrap}>
      <Text variant="label" importantForAccessibility="no" accessibilityElementsHidden>
        {label}
      </Text>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        accessibilityHint={error}
        value={value}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        allowFontScaling
        selectionColor={c.focus}
        placeholderTextColor={c.textMuted}
        {...input}
        style={[
          styles.input,
          { borderColor: error ? c.incorrect : focused ? c.focus : c.borderStrong, color: c.text },
        ]}
      />
      {error ? (
        <Text
          variant="bodyS"
          color="incorrect"
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: { gap: t.space[2], flexGrow: 1, flexBasis: 0 },
    input: {
      ...t.type.body,
      minHeight: t.size.touch,
      paddingHorizontal: t.space[4],
      paddingVertical: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 2,
      backgroundColor: t.color.surfaceSunken,
    },
  });
