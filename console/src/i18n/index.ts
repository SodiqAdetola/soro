// The review console's interface strings (spec 002; constitution Principle V): console/locales,
// linted by `soro locales lint`, alongside the learner app's messages, so the reused exercise
// components and the preview find theirs in the same react-intl provider. Console keys all start
// with `console.`; the learner app's never do. Locales are data (console/locales/locales.json).
import {
  MESSAGES as APP_MESSAGES,
  REFERENCE_LOCALE as APP_REFERENCE,
  type Locale,
} from '@soro/frontend/i18n';
import { createElement, useCallback, type ReactNode } from 'react';
import { IntlProvider, useIntl } from 'react-intl';
import en from '../../locales/en/console.json';
import localeConfig from '../../locales/locales.json';
import rtl from '../../locales/qps-rtl/console.json';

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every console message key, from the English file. */
export type ConsoleKey = Leaves<typeof en>;
export type MessageValues = Record<string, string | number | boolean | Date | null | undefined>;

function flatten(tree: object, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else Object.assign(out, flatten(v as object, `${prefix}${k}.`));
  }
  return out;
}

const CONSOLE_FILES: Record<string, object> = {
  [localeConfig.reference]: en,
  [localeConfig.pseudoRtl]: rtl,
};

export const REFERENCE_LOCALE = localeConfig.reference as Locale;
export const PSEUDO_RTL_LOCALE = localeConfig.pseudoRtl as Locale;

/** The console's messages and the learner app's, for one locale. */
export function consoleMessages(locale: Locale): Record<string, string> {
  return { ...APP_MESSAGES[locale], ...flatten(CONSOLE_FILES[locale] ?? en) };
}

export function ConsoleI18nProvider({
  locale = REFERENCE_LOCALE,
  children,
}: {
  locale?: Locale;
  children: ReactNode;
}) {
  return createElement(IntlProvider, {
    locale: locale === PSEUDO_RTL_LOCALE ? APP_REFERENCE : locale,
    messages: consoleMessages(locale),
    defaultLocale: APP_REFERENCE,
    onError: (err: Error) => {
      // A missing or broken message is a bug: fail loudly in development and tests.
      if (process.env.NODE_ENV !== 'production') throw err;
    },
    children,
  });
}

/** Returns `t(key, values)` for console strings. */
export function useConsoleT(): (key: ConsoleKey, values?: MessageValues) => string {
  const intl = useIntl();
  return useCallback(
    (key: ConsoleKey, values?: MessageValues) => intl.formatMessage({ id: key }, values),
    [intl],
  );
}
