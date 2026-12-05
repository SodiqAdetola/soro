// Useful phrases first, rules later (FR-089; data-model.md "Teach-before-test check"; T262, T263).
// Shared by `checkPlan` and `checkCurriculum`, so a plan fails before anything is drafted from it.
// It reads only item kinds, never text or a language.

export type PhrasesFirstCode = 'PHRASES_FIRST' | 'GRAMMAR_FIRST_UNIT' | 'GRAMMAR_ONLY';
export type ItemKind = 'word' | 'phrase' | 'grammar';

/** Units in course order, each with the items it introduces in teaching order. A unit with no
 * items is skipped: the rules apply to a unit once it has items. `first` marks the course's first
 * unit (it may have no items yet, in a draft plan). */
export function phrasesFirstViolations(
  units: readonly { unitId: string; first: boolean; items: readonly { kind: ItemKind }[] }[],
): { code: PhrasesFirstCode; unitId: string }[] {
  const out: { code: PhrasesFirstCode; unitId: string }[] = [];
  for (const u of units) {
    if (!u.items.length) continue;
    if (u.first) {
      const phrases = u.items.filter((i) => i.kind === 'phrase').length;
      if (u.items[0]!.kind !== 'phrase' || phrases * 2 < u.items.length) {
        out.push({ code: 'PHRASES_FIRST', unitId: u.unitId });
      }
      if (u.items.some((i) => i.kind === 'grammar')) {
        out.push({ code: 'GRAMMAR_FIRST_UNIT', unitId: u.unitId });
      }
    }
    if (u.items.every((i) => i.kind === 'grammar')) {
      out.push({ code: 'GRAMMAR_ONLY', unitId: u.unitId });
    }
  }
  return out;
}
