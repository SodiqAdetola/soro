// The undo bar for a held review decision (undo.ts): what is about to be recorded, with Undo
// (also the `u` key). Fixed to the bottom of the window, said once to screen readers.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useConsoleT } from '../i18n/index.ts';
import { Action, fonts } from '../ui/controls.tsx';
import type { Held } from './undo.ts';

export function UndoBar({ held, onUndo }: { held: Held | undefined; onUndo: () => void }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  if (!held) return null;
  return (
    <View style={styles.dock} pointerEvents="box-none">
      <View style={styles.bar} testID="undo-bar" {...({ dataSet: { toast: 'true' } } as object)}>
        <View role="status" aria-live="polite" style={styles.label}>
          <Text style={styles.text}>{held.label}</Text>
        </View>
        <Action size="m" label={t('console.undo.action')} kbd="U" onPress={onUndo} />
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    dock: {
      position: 'fixed' as ViewStyle['position'],
      // Above the live-region message, which sits at the bottom end.
      bottom: 84,
      start: 0,
      end: 0,
      zIndex: 40,
      alignItems: 'center',
      paddingHorizontal: t.space[4],
    } as ViewStyle,
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[4],
      paddingVertical: t.space[2],
      paddingStart: t.space[5],
      paddingEnd: t.space[2],
      borderRadius: t.radius.m,
      borderWidth: 1,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surface,
      maxWidth: 640,
      ...(t.shadow.raised ? { boxShadow: t.shadow.raised } : {}),
    } as ViewStyle,
    label: { flexShrink: 1 },
    text: { fontFamily: f.semibold, fontSize: 15, lineHeight: 20 },
  });
};
