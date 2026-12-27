// The keyboard help overlay (spec 002 T034; contracts/console-ui.md "Keyboard map"), opened with
// `?`, closed with Esc or its close button; focus moves into it and back.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';
import { Kbd } from './Kbd.tsx';

export const modKey = () =>
  typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';

const ROWS: [string, ConsoleKey][] = [
  ['j / ↓', 'console.help.next'],
  ['k / ↑', 'console.help.previous'],
  ['Space', 'console.help.play'],
  ['→ / ←', 'console.help.nextClip'],
  ['1–9', 'console.help.take'],
  ['a', 'console.help.approve'],
  ['c', 'console.help.edit'],
  ['r', 'console.help.reject'],
  ['n', 'console.help.newTake'],
  ['p', 'console.help.playAll'],
  ['MOD+Enter', 'console.help.confirm'],
  ['Esc', 'console.help.escape'],
  ['g d', 'console.help.dashboard'],
  ['?', 'console.help.help'],
];

export function KeyboardHelp({ onClose }: { onClose: () => void }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const ref = useRef<HTMLElement | null>(null);
  const mod = modKey();
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.focus?.();
    return () => back?.focus?.();
  }, []);
  return (
    <View style={styles.scrim}>
      <View
        ref={ref as never}
        role="dialog"
        aria-modal
        aria-label={t('console.help.title')}
        tabIndex={-1}
        style={styles.dialog}
        testID="keyboard-help"
      >
        <Text variant="title" role="heading">
          {t('console.help.title')}
        </Text>
        <View role="table" style={styles.table}>
          {ROWS.map(([keys, label]) => (
            <View role="row" key={label} style={styles.row}>
              <View role="cell" style={styles.keys}>
                <Kbd keys={keys.replace('MOD', mod)} />
              </View>
              <View role="cell" style={styles.label}>
                <Text>{t(label)}</Text>
              </View>
            </View>
          ))}
        </View>
        <Text variant="bodyS" color="textMuted">
          {t('console.help.inFields', { mod })}
        </Text>
        <Button label={t('console.help.close')} variant="secondary" onPress={onClose} />
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    scrim: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      start: 0,
      end: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.color.bg,
    },
    dialog: {
      backgroundColor: t.color.surface,
      borderRadius: t.radius.l,
      padding: t.space[5],
      gap: t.space[3],
      maxWidth: 560,
      width: '100%',
      borderWidth: 1,
      borderColor: t.color.border,
    },
    table: { gap: t.space[1] },
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space[3] },
    keys: { width: 120 },
    label: { flex: 1 },
  });
