// MicButton (T118; docs/design/README.md "MicButton"; bundle.css `.so-mic`; screens.md 4): the
// speaking exercises' microphone button. Idle is `primary`; listening is `accent` with a soft
// double ring and the stop icon. The state is said in words below it and in the button's spoken
// label (FR-031). There is no replay: recordings are never played back (FR-026).
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import type { AttemptPhase } from '../speech/attempt.ts';
import { Icon } from './Icon.tsx';
import { Text } from './Text.tsx';
import { useStyles, useTheme, type Theme } from './theme.tsx';

const LABEL = {
  idle: 'speaking.mic.idle',
  recording: 'speaking.mic.recording',
  checking: 'speaking.mic.checking',
} as const;

export function MicButton({
  phase,
  disabled,
  onPress,
  testID = 'mic-button',
}: {
  phase: AttemptPhase;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const t = useT();
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const listening = phase === 'recording';
  const label = t(LABEL[phase]);
  const off = !!disabled || phase === 'checking';
  return (
    <View style={styles.wrap}>
      <View style={[styles.ring, listening && { backgroundColor: c.surfaceSunken }]}>
        <View style={[styles.ringInner, listening && { backgroundColor: c.accentSubtle }]}>
          <Pressable
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: off, busy: phase === 'checking' }}
            disabled={off}
            onPress={onPress}
            style={[styles.button, { backgroundColor: listening ? c.accent : c.primary }]}
          >
            <Icon
              name={listening ? 'stop' : 'mic'}
              size={40}
              color={listening ? 'onAccent' : 'onPrimary'}
            />
          </Pressable>
        </View>
      </View>
      <Text
        variant="label"
        style={styles.label}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {label}
      </Text>
    </View>
  );
}

const RING = 6;

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: { alignItems: 'center', gap: t.space[3] },
    ring: { padding: RING, borderRadius: t.radius.pill },
    ringInner: { padding: RING, borderRadius: t.radius.pill },
    button: {
      width: t.size.mic,
      height: t.size.mic,
      borderRadius: t.radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    label: { textAlign: 'center' },
  });
