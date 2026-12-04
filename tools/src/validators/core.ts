// The core checks every content item gets before any bundle validator (T177; T130's "core
// checks"): NFC, the content schema, profile dimension marks, and the lexicon cross-check against
// approved items. Language-agnostic: everything comes from the profile (Principle I).
import { tokenize } from '@soro/engine';
import { contentItemSchema, type ContentItem, type LanguageProfile } from '@soro/content-schema';
import type { CheckDetail, CheckResult } from './interface.ts';

export const CORE_ADAPTER = 'core';
export const CORE_VERSION = '1';

export const result = (
  checkId: string,
  verdict: CheckResult['verdict'],
  details: CheckDetail[] = [],
): CheckResult => ({
  checkId,
  adapter: CORE_ADAPTER,
  adapterVersion: CORE_VERSION,
  verdict,
  score: verdict === 'pass' ? 1 : verdict === 'flag' ? 0.5 : 0,
  ...(details.length ? { details } : {}),
});

/** The combining marks the profile's dimensions declare. */
const declaredMarks = (p: LanguageProfile) =>
  new Set(p.dimensions.flatMap((d) => d.marks.combining));

/** A word with the profile's dimension marks removed, for comparing spellings. */
export function stripDimensions(text: string, p: LanguageProfile): string {
  const marks = declaredMarks(p);
  return [...text.normalize('NFD')]
    .filter((c) => !marks.has(c))
    .join('')
    .normalize('NFC')
    .toLowerCase();
}

export type CoreContext = {
  profile: LanguageProfile;
  /** Approved items, for the lexicon cross-check (items of other languages are ignored). */
  approvedItems: readonly ContentItem[];
};

export function coreChecks(item: ContentItem, ctx: CoreContext): CheckResult[] {
  const text = item.text ?? '';
  const out: CheckResult[] = [];
  out.push(result('nfc', text === text.normalize('NFC') ? 'pass' : 'fail'));

  const parsed = contentItemSchema.safeParse(item);
  out.push(
    parsed.success
      ? result('schema', 'pass')
      : result(
          'schema',
          'fail',
          parsed.error.issues
            .slice(0, 5)
            .map((i) => ({ message: `${i.path.join('.')}: ${i.message}` })),
        ),
  );

  // Every combining mark must be one the profile declares; a base language with no dimensions
  // only flags (borrowed words like "café").
  const declared = declaredMarks(ctx.profile);
  const unknown = [
    ...new Set([...text.normalize('NFD')].filter((c) => /\p{M}/u.test(c) && !declared.has(c))),
  ];
  out.push(
    !unknown.length
      ? result('marks', 'pass')
      : result(
          'marks',
          ctx.profile.dimensions.length ? 'fail' : 'flag',
          unknown.map((m) => ({
            message: `undeclared mark U+${m.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`,
          })),
        ),
  );

  // Lexicon: a word spelled like an approved word apart from its marks, but marked differently.
  const known = new Map<string, Set<string>>();
  for (const a of ctx.approvedItems) {
    if (a.kind !== 'text' || a.languageCode !== item.languageCode || !a.text || a.withdrawn)
      continue;
    if (a.approval.status !== 'approved' || a.itemId === item.itemId) continue;
    for (const t of tokenize(a.text, ctx.profile)) {
      const key = stripDimensions(t.text, ctx.profile);
      const set = known.get(key) ?? new Set<string>();
      set.add(t.text.normalize('NFC').toLowerCase());
      known.set(key, set);
    }
  }
  const details: CheckDetail[] = [];
  if (ctx.profile.segmentation !== 'none' && item.kind === 'text') {
    for (const t of tokenize(text, ctx.profile)) {
      const forms = known.get(stripDimensions(t.text, ctx.profile));
      const mine = t.text.normalize('NFC').toLowerCase();
      if (forms && !forms.has(mine)) {
        details.push({
          wordIndex: t.index,
          message: 'marked differently from an approved word',
          expected: [...forms][0]!,
          actual: t.text,
        });
      }
    }
  }
  out.push(result('lexicon', details.length ? 'flag' : 'pass', details));
  return out;
}
