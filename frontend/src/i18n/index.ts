// Interface-language i18n (R-11: FormatJS `react-intl` with ICU messages). The interface language
// is separate from the course's base and target languages (Principle V).
//
// Hermes in Expo SDK 58 has Intl.Collator, DateTimeFormat, NumberFormat and getCanonicalLocales,
// but not Intl.PluralRules, which ICU plurals need. The FormatJS polyfill installs it only when
// it is missing, with plural data for each supported interface language.
import '@formatjs/intl-pluralrules/polyfill.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import { createElement, useCallback, type ReactNode } from 'react';
import { IntlProvider, useIntl } from 'react-intl';
import {
  MESSAGES,
  PSEUDO_RTL_LOCALE,
  REFERENCE_LOCALE,
  RTL_LOCALES,
  SUPPORTED_LOCALES,
  type Locale,
  type MessageKey,
} from './messages.ts';

export {
  MESSAGES,
  REFERENCE_LOCALE,
  SUPPORTED_LOCALES,
  type Locale,
  type MessageKey,
} from './messages.ts';

export type MessageValues = Record<string, string | number | boolean | Date | null | undefined>;

/** Picks the first supported interface locale from the device's preferences (BCP 47 tags). */
export function pickLocale(preferred: readonly string[]): Locale {
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0];
    const match = SUPPORTED_LOCALES.find((l) => l !== PSEUDO_RTL_LOCALE && l === base);
    if (match) return match;
  }
  return REFERENCE_LOCALE;
}

export const isRtl = (locale: Locale): boolean => RTL_LOCALES.has(locale);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return createElement(IntlProvider, {
    locale: locale === PSEUDO_RTL_LOCALE ? REFERENCE_LOCALE : locale,
    messages: MESSAGES[locale],
    defaultLocale: REFERENCE_LOCALE,
    onError: (err: Error) => {
      // A missing or broken message is a bug: fail loudly in development and tests.
      if (process.env.NODE_ENV !== 'production') throw err;
    },
    children,
  });
}

/** Returns `t(key, values)`, typed against the English message keys. */
export function useT(): (key: MessageKey, values?: MessageValues) => string {
  const intl = useIntl();
  return useCallback(
    (key: MessageKey, values?: MessageValues) => intl.formatMessage({ id: key }, values),
    [intl],
  );
}

/** Returns `tKey(key, values)` for keys that come from data, such as a profile's dimension
 * `labelKey` (Principle V). Returns undefined when the interface language has no such message. */
export function useTDynamic(): (key: string, values?: MessageValues) => string | undefined {
  const intl = useIntl();
  return useCallback(
    (key: string, values?: MessageValues) =>
      key in intl.messages ? intl.formatMessage({ id: key }, values) : undefined,
    [intl],
  );
}
