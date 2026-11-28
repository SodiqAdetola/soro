// Home (T038 placeholder). The course screen replaces this in US1 (T059).
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useT } from '../src/i18n/index.ts';
import { Button } from '../src/ui/Button.tsx';
import { Text } from '../src/ui/Text.tsx';
import { color, space } from '../src/ui/tokens.ts';

export default function Home() {
  const t = useT();
  const router = useRouter();
  return (
    <View style={styles.screen}>
      <Text variant="display" accessibilityRole="header">
        {t('common.home.title')}
      </Text>
      <Text color="textMuted">{t('common.home.subtitle')}</Text>
      <Button
        label={t('common.home.settings')}
        variant="secondary"
        onPress={() => router.push('/settings')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    justifyContent: 'center',
    padding: space.xl,
    gap: space.lg,
    backgroundColor: color.background,
  },
});
