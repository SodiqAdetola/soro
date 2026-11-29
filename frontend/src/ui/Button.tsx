// Button (T043, T221; docs/design/bundle.css `.so-btn`): primary, secondary or ghost, at least
// `size-touch` (48 pt) tall, with a button role and a label. Primary and secondary have the
// solid bottom edge that compresses on press. `tone` recolours a primary button inside a
// feedback sheet (correct or incorrect); on a ghost button, `tone="incorrect"` makes a destructive
// text button (docs/design/screens.md 7, "Delete my data").
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native';
import { edge } from './edge.ts';
import { Icon, type IconName } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type ColorToken, type Theme } from './theme.tsx';

export type ButtonProps = Omit<PressableProps, 'children' | 'accessibilityRole'> & {
  label: string;
  accessibilityLabel?: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  tone?: 'primary' | 'correct' | 'incorrect';
  /** Full width, for the one primary action at the bottom of a screen or sheet. */
  block?: boolean;
  icon?: IconName;
};

type Look = { bg?: ColorToken; fg: ColorToken; edge?: ColorToken; border?: ColorToken };

const LOOKS: Record<string, Look> = {
  primary: { bg: 'primary', fg: 'onPrimary', edge: 'primaryPressed' },
  correct: { bg: 'correct', fg: 'onCorrect' },
  incorrect: { bg: 'incorrect', fg: 'onIncorrect' },
  secondary: { bg: 'surface', fg: 'text', edge: 'tileEdge', border: 'borderStrong' },
  ghost: { fg: 'link' },
  ghostIncorrect: { fg: 'incorrect' },
  disabled: { bg: 'surfaceSunken', fg: 'textMuted' },
};

export function Button({
  label,
  accessibilityLabel,
  variant = 'primary',
  tone = 'primary',
  block,
  icon,
  disabled,
  style,
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  const key = disabled
    ? 'disabled'
    : variant === 'primary'
      ? tone
      : variant === 'ghost' && tone === 'incorrect'
        ? 'ghostIncorrect'
        : variant;
  const look = LOOKS[key]!;
  const c = theme.color;
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      style={(state) => [
        styles.base,
        block && styles.block,
        {
          backgroundColor: look.bg ? c[look.bg] : 'transparent',
          borderColor: look.border ? c[look.border] : 'transparent',
        },
        edge(look.edge && c[look.edge], state.pressed),
        typeof style === 'function' ? style(state) : style,
      ]}
    >
      <View style={styles.content}>
        {icon && <Icon name={icon} color={look.fg} />}
        <Text variant="bodyStrong" color={look.fg}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    base: {
      minHeight: t.size.touch,
      minWidth: t.size.touch,
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    block: { alignSelf: 'stretch' },
    content: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
  });
