// The "Audio speed" setting (T304; FR-107; docs/design/screens.md 15). The learner picks how fast
// target-language audio plays, relative to the recording. The choice is stored on the device under
// `playbackSpeed` (data-model.md `settings`), so it works offline, and syncs with the other learner
// settings. PlaybackSpeedLoader restores it once the database is open.
import { useEffect } from 'react';
import { useDb } from '../db/context.tsx';
import { useT } from '../i18n/index.ts';
import {
  DEFAULT_PLAYBACK_SPEED,
  PLAYBACK_SPEEDS,
  PLAYBACK_SPEED_SETTING_KEY,
  parsePlaybackSpeed,
  usePlaybackSpeed,
  type PlaybackSpeed,
} from '../lesson/playback-speed.tsx';
import { onSettingsPulled } from '../sync/client.ts';
import { SegmentedControl } from '../ui/SegmentedControl.tsx';
import { SettingsContent } from '../ui/SettingsGroup.tsx';
import { Text } from '../ui/Text.tsx';
import { getSetting, setSetting } from './store.ts';

/** Restores the stored speed, and applies one pulled from another device. Mount it once, inside
 * the database and playback speed providers. */
export function PlaybackSpeedLoader() {
  const db = useDb();
  const { setPlaybackSpeed } = usePlaybackSpeed();
  useEffect(() => {
    let live = true;
    const load = () =>
      void getSetting<number>(db, PLAYBACK_SPEED_SETTING_KEY, DEFAULT_PLAYBACK_SPEED)
        .then((v) => live && setPlaybackSpeed(parsePlaybackSpeed(v)))
        .catch(() => {});
    load();
    const off = onSettingsPulled((keys) => keys.includes(PLAYBACK_SPEED_SETTING_KEY) && load());
    return () => {
      live = false;
      off();
    };
  }, [db, setPlaybackSpeed]);
  return null;
}

export function PlaybackSpeedSetting() {
  const t = useT();
  const db = useDb();
  const { playbackSpeed, setPlaybackSpeed } = usePlaybackSpeed();
  // A screen reader hears words, not "0.9×".
  const spoken: Record<PlaybackSpeed, string> = {
    0.75: t('settings.lessons.audioSpeedSlower', { rate: 0.75 }),
    0.9: t('settings.lessons.audioSpeedSlightlySlower', { rate: 0.9 }),
    1: t('settings.lessons.audioSpeedRecorded', { rate: 1 }),
  };
  const choose = (key: string) => {
    const next = parsePlaybackSpeed(Number(key));
    setPlaybackSpeed(next);
    void setSetting(db, PLAYBACK_SPEED_SETTING_KEY, next);
  };
  return (
    <SettingsContent>
      <Text>{t('settings.lessons.audioSpeed')}</Text>
      <Text variant="bodyS" color="textMuted">
        {t('settings.lessons.audioSpeedSub')}
      </Text>
      <SegmentedControl
        testID="playback-speed"
        accessibilityLabel={t('settings.lessons.audioSpeed')}
        segments={PLAYBACK_SPEEDS.map((s) => ({
          key: String(s),
          label: t('settings.lessons.audioSpeedFace', { rate: s }),
          accessibilityLabel: spoken[s],
        }))}
        value={String(playbackSpeed)}
        onChange={choose}
      />
    </SettingsContent>
  );
}
