// The Lessons settings group (T081, T230; FR-059; docs/design/screens.md 7). A Downloads row with
// a chevron pushes the downloads screen; "Download on Wi-Fi only" is the device setting `wifiOnly`
// (off by default). When on, the pack manager fetches no lesson and no corrected media over
// mobile data; withdrawals still apply on any connection (FR-013). "Listening exercises" is the
// device setting `listening` (on by default, T109; FR-028): when off, lessons start with
// listening skipped. The speaking switch (T118) joins this group.
import { useRouter } from 'expo-router';
import { useT } from '../i18n/index.ts';
import { SettingsGroup, SettingsRow } from '../ui/SettingsGroup.tsx';
import type { SettingsSection, SettingsSectionProps } from './registry.ts';
import { SettingsToggle } from './SettingsToggle.tsx';

export const WIFI_ONLY_SETTING_KEY = 'wifiOnly';
export const LISTENING_SETTING_KEY = 'listening';

function LessonsSettings({ title, testID }: SettingsSectionProps) {
  const t = useT();
  const router = useRouter();
  return (
    <SettingsGroup title={title} testID={testID}>
      <SettingsRow
        testID="settings-downloads"
        label={t('settings.lessons.downloads')}
        sub={t('settings.lessons.downloadsSub')}
        onPress={() => router.push('/downloads')}
      />
      <SettingsToggle
        settingKey={LISTENING_SETTING_KEY}
        label={t('settings.lessons.listening')}
        sub={t('settings.lessons.listeningSub')}
        defaultValue
      />
      <SettingsToggle
        settingKey={WIFI_ONLY_SETTING_KEY}
        label={t('settings.lessons.wifiOnly')}
        sub={t('settings.lessons.wifiOnlySub')}
        defaultValue={false}
      />
    </SettingsGroup>
  );
}

export const LESSONS_SECTION: SettingsSection = {
  id: 'lessons',
  order: 20,
  titleKey: 'settings.lessons.title',
  Component: LessonsSettings,
};
