// The Lessons settings group (T081, T230; FR-059; docs/design/screens.md 7). A Downloads row with
// a chevron pushes the downloads screen; "Download on Wi-Fi only" is the device setting `wifiOnly`
// (off by default). When on, the pack manager fetches no lesson and no corrected media over
// mobile data; withdrawals still apply on any connection (FR-013). "Listening exercises" is the
// device setting `listening` (on by default, T109; FR-028): when off, lessons start with
// listening skipped. "I can't use audio" is `cantUseAudio` (off by default, decided 2026-11-29):
// when on, listening exercises offer their text version, as they do with a screen reader running
// (FR-032). "Speaking exercises" is `speaking` (on by default, T118; FR-028): when off, lessons
// start with speaking skipped and speaking exercises become their replacements. Microphone
// consent (`micConsent`, this device only, never synced; FR-024) is withdrawn here: the row shows
// only while consent is given, and the app asks again before the next speaking exercise.
// "Autoplay audio" is `autoplayAudio` (on by default, synced; T237, FR-079): when on, an
// exercise's target-language prompt plays once as the exercise opens, unless a screen reader is
// running, "I can't use audio" is on, or listening is off or skipped (FR-083). The listening
// switch is hidden when every installed course is in a language with no text-to-speech provider
// (T234): those lessons always start with listening skipped. "Audio speed" (PlaybackSpeed.tsx;
// T304, FR-107) is hidden with it: there is nothing to play.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useDb } from '../db/context.tsx';
import { useT } from '../i18n/index.ts';
import { useContentEnv } from '../packs/context.tsx';
import { anyCourseHasAudio } from '../packs/installed.ts';
import { MIC_CONSENT_SETTING_KEY, SPEAKING_SETTING_KEY } from '../speech/availability.ts';
import { Button } from '../ui/Button.tsx';
import { SettingsGroup, SettingsRow } from '../ui/SettingsGroup.tsx';
import { getSetting, setSetting } from './store.ts';
import type { SettingsSection, SettingsSectionProps } from './registry.ts';
import { PlaybackSpeedSetting } from './PlaybackSpeed.tsx';
import { SettingsToggle } from './SettingsToggle.tsx';

export const WIFI_ONLY_SETTING_KEY = 'wifiOnly';
export const LISTENING_SETTING_KEY = 'listening';
export const CANT_USE_AUDIO_SETTING_KEY = 'cantUseAudio';
export const AUTOPLAY_AUDIO_SETTING_KEY = 'autoplayAudio';

/** Withdraws microphone consent (FR-024). Shown only while consent is given. */
function MicConsentRow() {
  const t = useT();
  const db = useDb();
  const [given, setGiven] = useState(false);
  useEffect(() => {
    let live = true;
    void getSetting(db, MIC_CONSENT_SETTING_KEY, false).then((v) => live && setGiven(v));
    return () => {
      live = false;
    };
  }, [db]);
  if (!given) return null;
  const withdraw = async () => {
    await setSetting(db, MIC_CONSENT_SETTING_KEY, false);
    setGiven(false);
    AccessibilityInfo.announceForAccessibility(t('settings.lessons.micConsentWithdrawn'));
  };
  return (
    <SettingsRow
      testID="settings-mic-consent"
      label={t('settings.lessons.micConsent')}
      sub={t('settings.lessons.micConsentSub')}
      accessory={
        <Button
          label={t('settings.lessons.micConsentWithdraw')}
          variant="ghost"
          onPress={() => void withdraw()}
          testID="settings-mic-consent-withdraw"
        />
      }
    />
  );
}

/** False once installed courses are known and none has audio (T234). */
function useAnyCourseHasAudio(): boolean {
  const db = useDb();
  const env = useContentEnv();
  const [hasAudio, setHasAudio] = useState(true);
  useEffect(() => {
    let live = true;
    void anyCourseHasAudio({ db, source: env.store, trustedKeys: env.trustedKeys }).then(
      (v) => live && setHasAudio(v),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [db, env]);
  return hasAudio;
}

function LessonsSettings({ title, testID }: SettingsSectionProps) {
  const t = useT();
  const router = useRouter();
  // A language with no text-to-speech provider has no listening to turn off (T234).
  const hasAudio = useAnyCourseHasAudio();
  return (
    <SettingsGroup title={title} testID={testID}>
      <SettingsRow
        testID="settings-downloads"
        label={t('settings.lessons.downloads')}
        sub={t('settings.lessons.downloadsSub')}
        onPress={() => router.push('/downloads')}
      />
      {hasAudio ? (
        <SettingsToggle
          settingKey={LISTENING_SETTING_KEY}
          label={t('settings.lessons.listening')}
          sub={t('settings.lessons.listeningSub')}
          defaultValue
        />
      ) : null}
      <SettingsToggle
        settingKey={AUTOPLAY_AUDIO_SETTING_KEY}
        label={t('settings.lessons.autoplayAudio')}
        sub={t('settings.lessons.autoplayAudioSub')}
        defaultValue
      />
      {hasAudio ? <PlaybackSpeedSetting /> : null}
      <SettingsToggle
        settingKey={CANT_USE_AUDIO_SETTING_KEY}
        label={t('settings.lessons.cantUseAudio')}
        sub={t('settings.lessons.cantUseAudioSub')}
        defaultValue={false}
      />
      <SettingsToggle
        settingKey={SPEAKING_SETTING_KEY}
        label={t('settings.lessons.speaking')}
        sub={t('settings.lessons.speakingSub')}
        defaultValue
      />
      <MicConsentRow />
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
