// Button (T043; Principle X): at least 44×44 pt, with a button role and a label. The label is
// the visible text unless a separate accessibility label is given.
import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import { Text } from './Text.tsx';
import { color, minTouchTarget, radius, space } from './tokens.ts';

export type ButtonProps = Omit<PressableProps, 'children' | 'accessibilityRole'> & {
  label: string;
  accessibilityLabel?: string;
  variant?: 'primary' | 'secondary';
};

export function Button({
  label,
  accessibilityLabel,
  variant = 'primary',
  disabled,
  style,
  ...rest
}: ButtonProps) {
  const primary = variant === 'primary';
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      hitSlop={space.xs}
      style={(state) => [
        styles.base,
        primary ? styles.primary : styles.secondary,
        state.pressed && primary && styles.primaryPressed,
        disabled && styles.disabled,
        typeof style === 'function' ? style(state) : style,
      ]}
    >
      <Text
        variant="bodyStrong"
        color={disabled ? 'disabledText' : primary ? 'onPrimary' : 'primary'}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: { backgroundColor: color.primary },
  primaryPressed: { backgroundColor: color.primaryPressed },
  secondary: { backgroundColor: color.background, borderWidth: 1, borderColor: color.border },
  disabled: { backgroundColor: color.disabledSurface, borderColor: color.disabledSurface },
});
