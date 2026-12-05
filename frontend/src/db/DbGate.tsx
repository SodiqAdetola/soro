// Opens the device database at start-up and provides it to every screen.
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { Screen } from '../ui/Screen.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, useTheme, type Theme } from '../ui/theme.tsx';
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
  const theme = useTheme();
  const styles = useStyles(makeStyles);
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
    <Screen testID="db-gate-screen">
      <View style={styles.screen}>
        {state.failed ? (
          <View accessible accessibilityRole="alert" style={styles.message}>
            <Text variant="title">{t('errors.databaseUnavailable.title')}</Text>
            <Text color="textMuted">{t('errors.databaseUnavailable.body')}</Text>
          </View>
        ) : (
          <ActivityIndicator accessibilityLabel={t('common.loading')} color={theme.color.primary} />
        )}
      </View>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: t.space[5] },
    message: { gap: t.space[3] },
  });
