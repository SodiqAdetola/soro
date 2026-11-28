// Opens the device database at start-up and provides it to every screen.
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Text } from '../ui/Text.tsx';
import { color, space } from '../ui/tokens.ts';
import { DbProvider } from './context.tsx';
import { openAppDatabase, type Db } from './index.ts';

export function DbGate({
  children,
  open = openAppDatabase,
}: {
  children: ReactNode;
  open?: () => Promise<Db>;
}) {
  const t = useT();
  const [state, setState] = useState<{ db?: Db; failed?: boolean }>({});
  useEffect(() => {
    let live = true;
    open().then(
      (db) => live && setState({ db }),
      () => live && setState({ failed: true }),
    );
    return () => {
      live = false;
    };
  }, [open]);

  if (state.db) return <DbProvider db={state.db}>{children}</DbProvider>;
  return (
    <View style={styles.screen}>
      {state.failed ? (
        <View accessible accessibilityRole="alert" style={styles.message}>
          <Text variant="title">{t('errors.databaseUnavailable.title')}</Text>
          <Text color="textMuted">{t('errors.databaseUnavailable.body')}</Text>
        </View>
      ) : (
        <ActivityIndicator accessibilityLabel={t('common.loading')} color={color.primary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: space.xl,
    backgroundColor: color.background,
  },
  message: { gap: space.md },
});
