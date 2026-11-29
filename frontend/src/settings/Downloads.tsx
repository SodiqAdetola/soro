// The Downloads settings section (T081; FR-059): "Download on Wi-Fi only", the device setting
// `wifiOnly` (off by default). When on, the pack manager fetches no lesson and no corrected media
// over mobile data; withdrawals still apply on any connection (FR-013).
import { useT } from '../i18n/index.ts';
import type { SettingsSection } from './registry.ts';
import { SettingsToggle } from './SettingsToggle.tsx';

export const WIFI_ONLY_SETTING_KEY = 'wifiOnly';

function DownloadsSettings() {
  const t = useT();
  return (
    <SettingsToggle
      settingKey={WIFI_ONLY_SETTING_KEY}
      label={t('settings.downloads.wifiOnly')}
      defaultValue={false}
    />
  );
}

export const DOWNLOADS_SECTION: SettingsSection = {
  id: 'downloads',
  order: 20,
  titleKey: 'settings.downloads.title',
  Component: DownloadsSettings,
};
