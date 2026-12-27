// The console's dialogs (docs/design/README.md "Dialog with reason field"): a reason dialog for
// reject and request-new-take, and a plain confirmation. Focus moves in and back; Esc closes;
// Mod+Enter confirms (only once a reason is given, where one is required).
import { Button, Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Modal } from '../../ui/Modal.tsx';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useConsoleT } from '../../i18n/index.ts';

function Dialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      {children}
    </Modal>
  );
}

export function ReasonDialog({
  title,
  body,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const [reason, setReason] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => field.current?.focus(), []);
  const ready = !!reason.trim() && !busy;
  return (
    <Dialog title={title} onClose={onCancel}>
      <Text>{body}</Text>
      <Text variant="label">{t('console.text.reason')}</Text>
      <textarea
        ref={field}
        aria-label={t('console.text.reason')}
        aria-required
        value={reason}
        rows={3}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ready) {
            e.stopPropagation();
            onConfirm(reason.trim());
          }
        }}
        style={styles.textarea as never}
      />
      <View style={styles.actions}>
        <Button label={t('console.dialog.cancel')} variant="ghost" onPress={onCancel} />
        <Button
          label={confirmLabel}
          disabled={!ready}
          onPress={() => ready && onConfirm(reason.trim())}
        />
      </View>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !busy) onConfirm();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy, onConfirm]);
  return (
    <Dialog title={title} onClose={onCancel}>
      <Text>{body}</Text>
      <View style={styles.actions}>
        <Button label={t('console.dialog.cancel')} variant="ghost" onPress={onCancel} />
        <Button label={confirmLabel} disabled={busy} onPress={onConfirm} />
      </View>
    </Dialog>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: t.space[2] },
    textarea: {
      ...t.type.body,
      padding: t.space[3],
      borderRadius: t.radius.m,
      borderWidth: 2,
      borderColor: t.color.borderStrong,
      backgroundColor: t.color.surfaceSunken,
      color: t.color.text,
    },
  });
