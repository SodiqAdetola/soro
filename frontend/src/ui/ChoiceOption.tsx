// ChoiceOption (T221; bundle.css `.so-choice`): one option of a single-choice question, as a
// radio. It shows a number key, the option (target text in a target style, or other content such
// as a picture), and an optional gloss. Selected, correct and incorrect states are shown with a
// border, fill and icon as well as colour (FR-031). An `audible` option (T239; FR-080) shows a
// small speaker icon after its text: the tap that selects it also plays its clip. The icon is
// hidden from screen readers.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { edge } from './edge.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type ColorToken, type Theme } from './theme.tsx';

export type ChoiceState = 'idle' | 'selected' | 'correct' | 'incorrect';

const LOOK: Record<
  ChoiceState,
  { bg: ColorToken; border: ColorToken; edge: ColorToken; fg: ColorToken }
> = {
  idle: { bg: 'surface', border: 'borderStrong', edge: 'tileEdge', fg: 'text' },
  selected: { bg: 'primarySubtle', border: 'primary', edge: 'primary', fg: 'onPrimarySubtle' },
  correct: { bg: 'correctSubtle', border: 'correct', edge: 'correct', fg: 'text' },
  incorrect: { bg: 'incorrectSubtle', border: 'incorrect', edge: 'incorrect', fg: 'text' },
};

export function ChoiceOption({
  index,
  label,
  languageTag,
  state,
  disabled,
  onPress,
  children,
  gloss,
  target = true,
  audible,
  testID,
}: {
  /** 1-based position, shown in the key box. */
  index: number;
  label: string;
  languageTag: string;
  state: ChoiceState;
  disabled: boolean;
  onPress: () => void;
  /** Replaces the text, e.g. a picture. The label still names the option. */
  children?: ReactNode;
  gloss?: string;
  /** Target-language text is set in `target-tile`; base-language text in `body`. */
  target?: boolean;
  /** The option has a clip, played by the tap (shows the speaker icon). */
  audible?: boolean;
  testID: string;
}) {
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const look = LOOK[state];
  const on = state !== 'idle';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityLanguage={languageTag}
      accessibilityState={{ checked: state === 'selected', disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.option,
        { backgroundColor: c[look.bg], borderColor: c[look.border] },
        edge(c[look.edge], pressed),
      ]}
    >
      <View style={[styles.key, { borderColor: on ? c[look.border] : c.borderStrong }]}>
        {state === 'correct' || state === 'selected' ? (
          <Icon
            name="check"
            size={16}
            color={state === 'correct' ? 'correct' : 'onPrimarySubtle'}
          />
        ) : state === 'incorrect' ? (
          <Icon name="close" size={16} color="incorrect" />
        ) : (
          <Text
            variant="label"
            color="textMuted"
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {String(index)}
          </Text>
        )}
      </View>
      <View style={styles.main}>
        {children ?? (
          <Text
            variant={target ? 'targetTile' : 'body'}
            color={look.fg}
            accessibilityLanguage={languageTag}
          >
            {label}
          </Text>
        )}
        {gloss ? (
          <Text variant="bodyS" color="textMuted">
            {gloss}
          </Text>
        ) : null}
      </View>
      {audible ? (
        <View
          testID={`${testID}-audio`}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <Icon
            name="audio"
            size={16}
            color={state === 'selected' ? 'onPrimarySubtle' : 'textMuted'}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    option: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      paddingHorizontal: t.space[4],
      paddingVertical: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
    },
    key: {
      width: 28,
      height: 28,
      borderRadius: t.radius.s,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    main: { flex: 1, gap: t.space[1] },
  });
