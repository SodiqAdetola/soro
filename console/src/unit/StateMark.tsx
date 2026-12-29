// A checklist step's mark: done, waiting for someone, next, not yet, or held back by the system. The
// state is always said in words beside it, never by the mark alone.
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View } from 'react-native';
import { Glyph } from '../ui/icons.tsx';
import type { CheckState } from './checklist.ts';

export function StateMark({ state }: { state: CheckState }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={[styles.mark, styles[state]]} aria-hidden>
      {state === 'done' ? (
        <Glyph name="check" size={14} color="onPrimary" />
      ) : state === 'fault' ? (
        <Glyph name="cross" size={12} color="incorrect" />
      ) : state === 'notYet' ? null : (
        <View style={[styles.dot, state === 'next' ? styles.dotNext : styles.dotWaiting]} />
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    mark: {
      width: 24,
      height: 24,
      borderRadius: t.radius.pill,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    done: { backgroundColor: t.color.primary, borderColor: t.color.primary },
    waiting: { borderColor: t.color.accent },
    next: { borderColor: t.color.primary },
    notYet: { borderColor: t.color.borderStrong },
    fault: { borderColor: t.color.incorrect },
    dot: { width: 10, height: 10, borderRadius: t.radius.pill },
    dotNext: { backgroundColor: t.color.primary },
    dotWaiting: { backgroundColor: t.color.accent },
  });
