// Renders its children only while the engine self-check passes (T156). Otherwise it shows a
// full-screen error, read out as an alert by screen readers, and nothing that could grade.
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SelfCheckResult } from '@soro/engine';
import { useT } from '../i18n/index.ts';
import { Screen } from '../ui/Screen.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { checkEngineOnce } from './engineGuard.ts';

export function EngineGate({
  children,
  check = checkEngineOnce,
}: {
  children: ReactNode;
  check?: () => SelfCheckResult;
}) {
  const [status] = useState(check);
  return status.ok ? <>{children}</> : <EngineUnavailable />;
}

export function EngineUnavailable() {
  const t = useT();
  const styles = useStyles(makeStyles);
  return (
    <Screen testID="engine-unavailable-screen">
      <View
        testID="engine-unavailable"
        accessible
        accessibilityRole="alert"
        accessibilityLabel={t('errors.engineUnavailable.a11yLabel')}
        style={styles.screen}
      >
        <Text variant="title" style={styles.center}>
          {t('errors.engineUnavailable.title')}
        </Text>
        <Text color="textMuted" style={styles.center}>
          {t('errors.engineUnavailable.body')}
        </Text>
      </View>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, justifyContent: 'center', padding: t.space[5], gap: t.space[3] },
    center: { textAlign: 'center' },
  });
