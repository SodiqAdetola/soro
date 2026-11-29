// The settings screen shell (T045). It renders every registered section in order; each section
// owns its own controls and copy. Layout follows docs/design/screens.md 7 (T222).
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { SETTINGS_SECTIONS, type SettingsSection } from '../../src/settings/registry.ts';
import { Screen } from '../../src/ui/Screen.tsx';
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
    <Screen testID="settings-screen">
      <ScrollView contentContainerStyle={styles.page}>
        <Text variant="displayL" accessibilityRole="header" style={styles.title}>
          {t('settings.title')}
        </Text>
        {ordered.length === 0 ? (
          <Text color="textMuted">{t('settings.empty')}</Text>
        ) : (
          ordered.map(({ id, titleKey, Component }) => (
            <View key={id} testID={`settings-section-${id}`} style={styles.section}>
              <Text variant="title" accessibilityRole="header">
                {t(titleKey)}
              </Text>
              <View style={styles.card}>
                <Component />
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

export default function SettingsRoute() {
  return <SettingsScreen />;
}

// screens.md 7: the title in `display-l`, then each section as a card on `surface`.
const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: {
      paddingHorizontal: t.space[5],
      paddingVertical: t.space[4],
      gap: t.space[6],
      flexGrow: 1,
    },
    title: { flexShrink: 1 },
    section: { gap: t.space[3] },
    card: {
      gap: t.space[3],
      padding: t.space[4],
      borderRadius: t.radius.l,
      backgroundColor: t.color.surface,
      boxShadow: t.shadow.raised,
    },
  });
