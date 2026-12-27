// Locale messages (constitution Principle V; research A5, R-11). Each `locales/<locale>/<file>.json`
// is flattened to `<file>.<path>` keys, e.g. `errors.engineUnavailable.title`.
import enAccount from '../../locales/en/account.json';
import enAge from '../../locales/en/age.json';
import enInvite from '../../locales/en/invite.json';
import enCommon from '../../locales/en/common.json';
import enCourse from '../../locales/en/course.json';
import enDimension from '../../locales/en/dimension.json';
import enDimensionValue from '../../locales/en/dimensionValue.json';
import enDownloads from '../../locales/en/downloads.json';
import enExercises from '../../locales/en/exercises.json';
import enFeedback from '../../locales/en/feedback.json';
import enLesson from '../../locales/en/lesson.json';
import enNav from '../../locales/en/nav.json';
import enErrors from '../../locales/en/errors.json';
import enSettings from '../../locales/en/settings.json';
import enSpeaking from '../../locales/en/speaking.json';
import enTips from '../../locales/en/tips.json';
import enUi from '../../locales/en/ui.json';
import rtlAccount from '../../locales/qps-rtl/account.json';
import rtlAge from '../../locales/qps-rtl/age.json';
import rtlInvite from '../../locales/qps-rtl/invite.json';
import rtlCommon from '../../locales/qps-rtl/common.json';
import rtlCourse from '../../locales/qps-rtl/course.json';
import rtlDimension from '../../locales/qps-rtl/dimension.json';
import rtlDimensionValue from '../../locales/qps-rtl/dimensionValue.json';
import rtlDownloads from '../../locales/qps-rtl/downloads.json';
import rtlExercises from '../../locales/qps-rtl/exercises.json';
import rtlFeedback from '../../locales/qps-rtl/feedback.json';
import rtlLesson from '../../locales/qps-rtl/lesson.json';
import rtlNav from '../../locales/qps-rtl/nav.json';
import rtlErrors from '../../locales/qps-rtl/errors.json';
import rtlSettings from '../../locales/qps-rtl/settings.json';
import rtlSpeaking from '../../locales/qps-rtl/speaking.json';
import rtlTips from '../../locales/qps-rtl/tips.json';
import rtlUi from '../../locales/qps-rtl/ui.json';
import localeConfig from '../../locales/locales.json';

const en = {
  invite: enInvite,
  age: enAge,
  account: enAccount,
  common: enCommon,
  course: enCourse,
  dimension: enDimension,
  dimensionValue: enDimensionValue,
  downloads: enDownloads,
  errors: enErrors,
  exercises: enExercises,
  feedback: enFeedback,
  lesson: enLesson,
  nav: enNav,
  settings: enSettings,
  speaking: enSpeaking,
  tips: enTips,
  ui: enUi,
};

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

/** `qps-rtl` is a right-to-left pseudo-locale for tests (T041); it is never offered to learners. */
export const MESSAGES = {
  en: flatten(en),
  'qps-rtl': flatten({
    invite: rtlInvite,
    age: rtlAge,
    account: rtlAccount,
    common: rtlCommon,
    course: rtlCourse,
    dimension: rtlDimension,
    dimensionValue: rtlDimensionValue,
    downloads: rtlDownloads,
    errors: rtlErrors,
    exercises: rtlExercises,
    feedback: rtlFeedback,
    lesson: rtlLesson,
    nav: rtlNav,
    settings: rtlSettings,
    speaking: rtlSpeaking,
    tips: rtlTips,
    ui: rtlUi,
  }),
} satisfies Record<string, Record<string, string>>;

export type Locale = keyof typeof MESSAGES;
/** The supported interface locales, in the order `frontend/locales/locales.json` lists them
 * (data, not code; decided 2026-11-29). Each one has a message set above; `soro locales lint`
 * checks that every supported locale has its directory and that no other locale exists. */
export const SUPPORTED_LOCALES: readonly Locale[] = localeConfig.supported.filter(
  (l): l is Locale => Object.hasOwn(MESSAGES, l),
);

/** The interface locale that every other locale is checked against, and the fallback; and the
 * RTL pseudo-locale. Data, not code (`frontend/locales/locales.json`; T165, Principle I). */
export const REFERENCE_LOCALE = localeConfig.reference as Locale;
export const PSEUDO_RTL_LOCALE = localeConfig.pseudoRtl as Locale;

export const RTL_LOCALES: ReadonlySet<Locale> = new Set([PSEUDO_RTL_LOCALE]);
