// The settings screen shell (T045). It renders every registered section in order; each section
// owns its own controls and copy.
import { ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../../src/i18n/index.ts';
import { SETTINGS_SECTIONS, type SettingsSection } from '../../src/settings/registry.ts';
import { Text } from '../../src/ui/Text.tsx';
import { color, radius, space } from '../../src/ui/tokens.ts';

export function SettingsScreen({
  sections = SETTINGS_SECTIONS,
}: {
  sections?: readonly SettingsSection[];
}) {
  const t = useT();
  const ordered = [...sections].sort((a, b) => a.order - b.order);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text variant="title" accessibilityRole="header">
        {t('settings.title')}
      </Text>
      {ordered.length === 0 ? (
        <Text color="textMuted">{t('settings.empty')}</Text>
      ) : (
        ordered.map(({ id, titleKey, Component }) => (
          <View key={id} testID={`settings-section-${id}`} style={styles.section}>
            <Text variant="bodyStrong" accessibilityRole="header">
              {t(titleKey)}
            </Text>
            <Component />
          </View>
        ))
      )}
    </ScrollView>
  );
}

export default function SettingsRoute() {
  return <SettingsScreen />;
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.lg, backgroundColor: color.background, flexGrow: 1 },
  section: {
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.md,
    backgroundColor: color.surface,
  },
});
