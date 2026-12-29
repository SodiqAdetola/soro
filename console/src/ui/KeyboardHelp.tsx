// The keyboard help overlay (spec 002 T034; contracts/console-ui.md "Keyboard map"), opened with
// `?`, closed with Esc or its close button; focus moves into it and back.
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { StyleSheet, View } from 'react-native';
import { useConsoleT, type ConsoleKey } from '../i18n/index.ts';
import { Kbd } from './Kbd.tsx';
import { Modal } from './Modal.tsx';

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
  ['u', 'console.help.undo'],
  ['p', 'console.help.playAll'],
  ['MOD+Enter', 'console.help.confirm'],
  ['Esc', 'console.help.escape'],
  ['g d', 'console.help.dashboard'],
  ['?', 'console.help.help'],
];

export function KeyboardHelp({ onClose }: { onClose: () => void }) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const mod = modKey();
  return (
    <Modal title={t('console.help.title')} onClose={onClose} testID="keyboard-help">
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
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    table: { gap: t.space[1] },
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space[3] },
    keys: { width: 120 },
    label: { flex: 1 },
  });
