// The console's controls and surfaces (docs/design/console mockups), all from the design system's
// tokens: buttons that carry their keyboard hint, chips, meters, the step tracker and cards.
// Sizes follow the mockups: large actions 48 px tall in 17 px type, row actions 44 px in 15 px.
import { Text } from '@soro/frontend/ui';
import { useStyles, useTheme, type ColorToken, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { createElement, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { hover, type HoverKind } from './hover.ts';
import { Glyph, type ConsoleIcon } from './icons.tsx';

/** Font families by weight, from the type tokens (each weight is its own family). */
export const fonts = (t: Theme) => ({
  regular: t.type.body.fontFamily,
  medium: t.type.caption.fontFamily,
  semibold: t.type.bodyStrong.fontFamily,
  display: t.type.displayL.fontFamily,
  target: t.type.targetBody.fontFamily,
  targetStrong: t.type.targetL.fontFamily,
});

/** A raised card: surface, hairline, large radius and the theme's raised shadow. */
export const card = (t: Theme): ViewStyle => ({
  backgroundColor: t.color.surface,
  borderWidth: 1,
  borderColor: t.color.border,
  borderRadius: t.radius.l,
  ...(t.shadow.raised ? { boxShadow: t.shadow.raised } : {}),
});

export type ActionVariant = 'primary' | 'secondary' | 'danger' | 'link';

export type ActionProps = {
  label: string;
  /** The accessible name, when it says more than the label. */
  accessibilityLabel?: string;
  variant?: ActionVariant;
  size?: 'l' | 'm';
  kbd?: string;
  icon?: ConsoleIcon;
  href?: string;
  onPress?: () => void;
  disabled?: boolean;
  /** Running: shows `busyLabel` and cannot be pressed. */
  busy?: boolean;
  /** For a button that shows or hides something: whether it is shown. */
  expanded?: boolean;
  busyLabel?: string;
  /** For an icon-only control: shown on hover and focus. */
  tooltip?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

const FG: Record<ActionVariant, ColorToken> = {
  primary: 'onPrimary',
  secondary: 'text',
  danger: 'incorrect',
  link: 'link',
};

const HOVER: Record<ActionVariant, HoverKind> = {
  primary: 'primary',
  secondary: 'secondary',
  danger: 'danger',
  link: 'link',
};

export function Action({
  label,
  accessibilityLabel,
  variant = 'secondary',
  size = 'l',
  kbd,
  icon,
  href,
  onPress,
  disabled,
  busy,
  busyLabel,
  expanded,
  tooltip,
  testID,
  style,
}: ActionProps) {
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  const tip = useTooltip();
  const off = !!disabled || !!busy;
  const shown = busy && busyLabel ? busyLabel : label;
  const fg: ColorToken = off ? 'textMuted' : FG[variant];
  const box = (pressed = false): StyleProp<ViewStyle> => [
    styles.action,
    size === 'm' ? styles.m : styles.l,
    variant === 'primary' && !off && styles.primary,
    variant === 'primary' &&
      !off && {
        boxShadow: pressed ? 'none' : `0 3px 0 ${theme.color.primaryPressed}`,
        transform: [{ translateY: pressed ? 3 : 0 }],
      },
    variant === 'secondary' && styles.secondary,
    variant !== 'primary' && pressed && !off && { transform: [{ translateY: 1 }] },
    variant === 'link' && styles.link,
    off && variant !== 'link' && styles.disabled,
    off && styles.dimmed,
    style,
  ];
  const content = (
    <>
      {icon ? <Glyph name={icon} size={size === 'm' ? 18 : 20} color={fg} /> : null}
      <Text
        style={[styles.label, size === 'm' ? styles.labelM : styles.labelL]}
        color={fg}
        numberOfLines={1}
      >
        {shown}
      </Text>
      {kbd ? <KeyCap keys={kbd} onPrimary={variant === 'primary' && !off} /> : null}
    </>
  );
  const name = busy && busyLabel ? busyLabel : (accessibilityLabel ?? label);
  if (href && !off) {
    return (
      <Link
        href={href as never}
        aria-label={name}
        testID={testID}
        style={[box(), styles.linkBox] as never}
        {...hover(HOVER[variant])}
      >
        {content}
      </Link>
    );
  }
  const button = (
    <Pressable
      role="button"
      aria-label={name}
      disabled={off}
      aria-disabled={off || undefined}
      aria-busy={busy || undefined}
      aria-expanded={expanded}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => box(pressed)}
      {...(tooltip ? tip.handlers : {})}
      {...hover(HOVER[variant])}
    >
      {content}
    </Pressable>
  );
  return tooltip ? (
    <View style={styles.tipAnchor}>
      {button}
      {tip.shown ? <TooltipBubble text={tooltip} /> : null}
    </View>
  ) : (
    button
  );
}

/** Hover and focus handlers for a control with a tooltip, and whether to show it. */
export function useTooltip() {
  const [shown, setShown] = useState(false);
  return {
    shown,
    handlers: {
      onHoverIn: () => setShown(true),
      onHoverOut: () => setShown(false),
      onFocus: () => setShown(true),
      onBlur: () => setShown(false),
    },
  };
}

/** A short label below an icon-only control, on hover and keyboard focus. */
export function TooltipBubble({ text }: { text: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View role="tooltip" style={styles.tip} pointerEvents="none">
      <Text style={styles.tipText} color="surface" numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

/** A key's name inside a button (docs/design/README.md "Keyboard hint"). */
export function KeyCap({ keys, onPrimary = false }: { keys: string; onPrimary?: boolean }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.cap} aria-hidden>
      <View style={[StyleSheet.absoluteFill, onPrimary ? styles.capPrimary : styles.capPlain]} />
      {createElement(
        'kbd',
        { style: { font: 'inherit' } },
        <Text style={styles.capText} color={onPrimary ? 'onPrimary' : 'text'}>
          {keys}
        </Text>,
      )}
    </View>
  );
}

/** A small rounded tag: kind, level or voice. */
export function Chip({ label, tone = 'primary' }: { label: string; tone?: 'primary' | 'accent' }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={[styles.chip, tone === 'accent' ? styles.chipAccent : styles.chipPrimary]}>
      <Text style={styles.chipText} color={tone === 'accent' ? 'accentText' : 'onPrimarySubtle'}>
        {label}
      </Text>
    </View>
  );
}

/** A count in the navigation. */
export function Badge({ count }: { count: number }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText} color="accentText">
        {String(count)}
      </Text>
    </View>
  );
}

/** A horizontal meter: a sunken track and a filled share (0–1). */
export function Meter({
  value,
  height = 8,
  color = 'primary',
}: {
  value: number;
  height?: number;
  color?: ColorToken;
}) {
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  const share = Math.max(0, Math.min(1, value));
  return (
    <View style={[styles.track, { height }]}>
      <View
        style={{
          width: `${share * 100}%`,
          minWidth: share > 0 ? height : 0,
          height,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.color[color],
        }}
      />
    </View>
  );
}

/** A segment of a tracker: done (primary), current (accent), part done, or to do (sunken). */
export function Segment({
  state,
  height,
  share = 0,
}: {
  state: 'done' | 'current' | 'partial' | 'todo';
  height: number;
  share?: number;
}) {
  const theme = useTheme();
  const base: ViewStyle = { flex: 1, minWidth: 0, height, borderRadius: theme.radius.pill };
  if (state === 'partial')
    return (
      <View style={[base, { backgroundColor: theme.color.primarySubtle, overflow: 'hidden' }]}>
        <View style={{ width: `${share * 100}%`, height, backgroundColor: theme.color.primary }} />
      </View>
    );
  const colour =
    state === 'done' ? 'primary' : state === 'current' ? 'accent' : ('surfaceSunken' as const);
  return <View style={[base, { backgroundColor: theme.color[colour] }]} />;
}

/** Plain children in a row that wraps. */
export function Row({
  children,
  gap,
  style,
}: {
  children: ReactNode;
  gap: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap }, style]}>
      {children}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: 'transparent',
      backgroundColor: 'transparent',
      alignSelf: 'flex-start',
    },
    linkBox: { display: 'flex', textDecorationLine: 'none' } as ViewStyle,
    l: { minHeight: 48, paddingHorizontal: 20 },
    m: { minHeight: 44, paddingHorizontal: 18 },
    primary: {
      backgroundColor: t.color.primary,
      borderColor: t.color.primary,
      paddingHorizontal: 22,
    },
    secondary: { borderColor: t.color.borderStrong, backgroundColor: t.color.surface },
    link: { paddingHorizontal: 0, minHeight: 24, alignSelf: 'center' },
    disabled: { backgroundColor: t.color.surfaceSunken, borderColor: t.color.surfaceSunken },
    dimmed: { opacity: 0.6 },
    tipAnchor: { position: 'relative' },
    tip: {
      position: 'absolute',
      top: '100%',
      marginTop: 6,
      end: 0,
      zIndex: 60,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 6,
      backgroundColor: t.color.text,
    },
    tipText: { fontFamily: f.medium, fontSize: 13, lineHeight: 18 },
    label: { fontFamily: f.semibold },
    labelL: { fontSize: 17, lineHeight: 24 },
    labelM: { fontSize: 15, lineHeight: 20 },
    cap: {
      minWidth: 20,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 6,
      overflow: 'hidden',
      alignItems: 'center',
    },
    capPrimary: { backgroundColor: t.color.onPrimary, opacity: 0.18 },
    capPlain: { backgroundColor: t.color.surfaceSunken },
    capText: { fontFamily: f.semibold, fontSize: 12, lineHeight: 16 },
    chip: {
      alignSelf: 'flex-start',
      paddingVertical: 3,
      paddingHorizontal: 9,
      borderRadius: t.radius.s,
    },
    chipPrimary: { backgroundColor: t.color.primarySubtle },
    chipAccent: { backgroundColor: t.color.accentSubtle },
    chipText: { fontFamily: f.semibold, fontSize: 12, lineHeight: 16 },
    badge: {
      marginStart: 'auto',
      backgroundColor: t.color.accentSubtle,
      borderRadius: t.radius.pill,
      paddingVertical: 2,
      paddingHorizontal: 9,
    },
    badgeText: { fontFamily: f.semibold, fontSize: 13, lineHeight: 18 },
    track: {
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.pill,
      overflow: 'hidden',
    },
  });
};
