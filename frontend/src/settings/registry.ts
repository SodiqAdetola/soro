// The settings section registry (T045, T230). Appearance (T218) comes first, then Lessons
// (downloads and the Wi-Fi only switch, T081), then the account (T097). Each section renders its
// own SettingsGroup (docs/design/README.md "Navigation") with the title and test ID the settings
// screen gives it, so its rows are divided by hairlines; a section's Footer is shown below all the
// groups (the account's destructive "Delete my data").
// Later tasks add their rows or sections here: listening (T109) and speaking (T118) switches go in
// the Lessons group; learning events (T141) and privacy (T149) are sections of their own.
import type { ComponentType } from 'react';
import type { MessageKey } from '../i18n/index.ts';
import { ACCOUNT_SECTION } from './Account.tsx';
import { APPEARANCE_SECTION } from './Appearance.tsx';
import { LESSONS_SECTION } from './Lessons.tsx';

export type SettingsSectionProps = { title: string; testID: string };

export type SettingsSection = {
  id: string;
  /** Sections are shown in ascending order. */
  order: number;
  titleKey: MessageKey;
  Component: ComponentType<SettingsSectionProps>;
  Footer?: ComponentType;
};

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  APPEARANCE_SECTION,
  LESSONS_SECTION,
  ACCOUNT_SECTION,
];
