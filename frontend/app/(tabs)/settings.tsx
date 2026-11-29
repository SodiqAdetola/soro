// The settings screen shell (T045, T230). It is the Settings tab: a `display-l` title, then every
// registered section in order, each a SettingsGroup that owns its rows and copy, then the
// sections' footers below all the groups (docs/design/screens.md 7). The TabBar below it owns the
// bottom edge.
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { SETTINGS_SECTIONS, type SettingsSection } from '../../src/settings/registry.ts';
import { Screen, TAB_EDGES } from '../../src/ui/Screen.tsx';
import { Text } from '../../src/ui/Text.tsx';
import { useStyles, type Theme } from '../../src/ui/theme.tsx';

export function SettingsScreen({
  sections = SETTINGS_SECTIONS,
}: {
  sections?: readonly SettingsSection[];
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const ordered = [...sections].sort((a, b) => a.order - b.order);
  return (
    <Screen testID="settings-screen" edges={TAB_EDGES}>
      <ScrollView contentContainerStyle={styles.page}>
        <Text variant="displayL" accessibilityRole="header" style={styles.title}>
          {t('settings.title')}
        </Text>
        {ordered.length === 0 ? (
          <Text color="textMuted">{t('settings.empty')}</Text>
        ) : (
          <>
            {ordered.map(({ id, titleKey, Component }) => (
              <Component key={id} title={t(titleKey)} testID={`settings-section-${id}`} />
            ))}
            <View style={styles.footer}>
              {ordered.map(({ id, Footer }) => (Footer ? <Footer key={id} /> : null))}
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

export default function SettingsRoute() {
  return <SettingsScreen />;
}

// screens.md 7: the title in `display-l`, then the groups `space-6` apart.
const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: {
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[4],
      gap: t.space[6],
      flexGrow: 1,
    },
    title: { flexShrink: 1 },
    footer: { alignItems: 'center', gap: t.space[2] },
  });
