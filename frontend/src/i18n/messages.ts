// Locale messages (constitution Principle V; research A5, R-11). Each `locales/<locale>/<file>.json`
// is flattened to `<file>.<path>` keys, e.g. `errors.engineUnavailable.title`.
import enCommon from '../../locales/en/common.json';
import enErrors from '../../locales/en/errors.json';
import enSettings from '../../locales/en/settings.json';
import enUi from '../../locales/en/ui.json';
import rtlCommon from '../../locales/qps-rtl/common.json';
import rtlErrors from '../../locales/qps-rtl/errors.json';
import rtlSettings from '../../locales/qps-rtl/settings.json';
import rtlUi from '../../locales/qps-rtl/ui.json';

const en = { common: enCommon, errors: enErrors, settings: enSettings, ui: enUi };

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every message key, derived from the English files. */
export type MessageKey = Leaves<typeof en>;

export function flatten(tree: object, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else Object.assign(out, flatten(v as object, `${prefix}${k}.`));
  }
  return out;
}

export const SUPPORTED_LOCALES = ['en', 'qps-rtl'] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** `qps-rtl` is a right-to-left pseudo-locale for tests (T041); it is never offered to learners. */
export const MESSAGES: Record<Locale, Record<string, string>> = {
  en: flatten(en),
  'qps-rtl': flatten({ common: rtlCommon, errors: rtlErrors, settings: rtlSettings, ui: rtlUi }),
};

export const RTL_LOCALES: ReadonlySet<Locale> = new Set(['qps-rtl']);
