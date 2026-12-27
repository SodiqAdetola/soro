// The dashboard (spec 002 US3; T061). Until then, the console's title.
import { Text } from '@soro/frontend/ui';
import { View } from 'react-native';
import { useConsoleT } from '../src/i18n/index.ts';

export default function Dashboard() {
  const t = useConsoleT();
  return (
    <View>
      <Text variant="title" accessibilityRole="header">
        {t('console.title')}
      </Text>
    </View>
  );
}
