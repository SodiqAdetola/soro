// Names the console derives from codes, never stored: a language's name in the interface language
// (Intl.DisplayNames), a course's name from its two languages, and a reviewer's initials.
import { useIntl } from 'react-intl';
import type { CourseSummary } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';

/** The language's name, or undefined when the runtime does not know the code. */
export function languageName(code: string, locale: string): string | undefined {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : undefined;
  } catch {
    return undefined;
  }
}

export function useNames() {
  const t = useConsoleT();
  const { locale } = useIntl();
  return {
    language: (code: string) => languageName(code, locale) ?? code,
    /** "Yoruba for English speakers"; the course id where either language has no name. */
    course: (c: CourseSummary) => {
      const target = languageName(c.targetLanguage, locale);
      const base = languageName(c.baseLanguage, locale);
      return target && base ? t('console.course.name', { target, base }) : c.courseId;
    },
  };
}

/** Two letters for an avatar: the id's first letter and its last character. */
export const initials = (id: string) => `${id.charAt(0)}${id.charAt(id.length - 1)}`.toUpperCase();
