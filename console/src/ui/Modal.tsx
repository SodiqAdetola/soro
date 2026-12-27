// A dialog over the page (contracts/console-ui.md "Interaction"; docs/design/README.md "Dialog with
// reason field"): fixed to the window, so it is in view however far the page is scrolled, its
// content scrolling inside it when taller than the window. Focus moves into it and back to what
// had it; Escape closes it. Every console dialog uses it.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

export function Modal({
  title,
  onClose,
  children,
  testID,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles(makeStyles);
  const box = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    // The first field, else the dialog itself.
    const field = box.current?.querySelector<HTMLElement>('textarea, input');
    (field ?? box.current)?.focus?.();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      back?.focus?.();
    };
  }, []);
  return (
    <View style={styles.scrim} {...({ dataSet: { scrim: 'true' } } as object)}>
      <View
        ref={box as never}
        role="dialog"
        aria-modal
        aria-label={title}
        tabIndex={-1}
        style={styles.dialog}
        testID={testID}
      >
        <Text variant="title" role="heading">
          {title}
        </Text>
        {children}
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    scrim: {
      position: 'fixed' as ViewStyle['position'],
      top: 0,
      bottom: 0,
      start: 0,
      end: 0,
      zIndex: 50,
      alignItems: 'center',
      justifyContent: 'center',
      padding: t.space[4],
      backgroundColor: t.color.bg,
    },
    dialog: {
      backgroundColor: t.color.surface,
      borderRadius: t.radius.l,
      padding: t.space[5],
      gap: t.space[3],
      maxWidth: 560,
      width: '100%',
      maxHeight: '100%',
      overflowY: 'auto',
      borderWidth: 1,
      borderColor: t.color.border,
      ...(t.shadow.raised ? { boxShadow: t.shadow.raised } : {}),
    } as ViewStyle,
  });
