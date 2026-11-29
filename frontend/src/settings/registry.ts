// The settings section registry (T045). Appearance (T218) comes first, then downloads (T081),
// then the account (T097).
// Later tasks add their sections here: listening (T109), speaking (T118), learning events (T141) and privacy (T149).
import type { ComponentType } from 'react';
import type { MessageKey } from '../i18n/index.ts';
import { ACCOUNT_SECTION } from './Account.tsx';
import { APPEARANCE_SECTION } from './Appearance.tsx';
import { DOWNLOADS_SECTION } from './Downloads.tsx';

export type SettingsSection = {
  id: string;
  /** Sections are shown in ascending order. */
  order: number;
  titleKey: MessageKey;
  Component: ComponentType;
};

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  APPEARANCE_SECTION,
  DOWNLOADS_SECTION,
  ACCOUNT_SECTION,
];
