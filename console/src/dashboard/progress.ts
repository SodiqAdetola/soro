// Where each unit stands on the six-step tracker (docs/design/console/Main.dc.html), worked out
// from the bridge's real status only (data-model.md `UnitStatus`): Draft, Review text, Audio, Spot
// check, Ready, Released. Each unit gets one next action, and the course one "Next up": the first
// unit, in plan order, with something this person can do. Pure functions, so the rules are tested
// on their own (tests/progress.test.ts).
import type { StateCounts, UnitStatus } from '../gateway/types.ts';

export const STAGES = ['draft', 'text', 'audio', 'spot', 'ready', 'released'] as const;
export type Stage = (typeof STAGES)[number];

/** What a unit needs next. */
export type Need =
  | 'draftItems'
  | 'draftSentences'
  | 'reviewText'
  | 'redoText'
  | 'voice'
  | 'reviewAudio'
  /** Only work a system fault holds back is left: nothing to review or draft again. */
  | 'systemFault'
  | 'makeLessons'
  | 'spotCheck'
  | 'preview'
  | 'notReady'
  | 'release'
  | 'released';

export type UnitProgress = {
  /** 0–5 on the tracker; 6 when released, every step done. */
  stage: number;
  need: Need;
  /** Anything drafted yet. */
  started: boolean;
  /** How many wait at this step (entries to review, texts to voice, clips to hear). */
  count: number;
  /** Learning items and sentences in the unit. */
  items: number;
  sentences: number;
};

const KEYS: (keyof StateCounts)[] = [
  'drafted',
  'inReview',
  'changesRequested',
  'approved',
  'voiced',
  'released',
];
const total = (c: StateCounts) => KEYS.reduce((n, k) => n + c[k], 0);
const add = (a: StateCounts, b: StateCounts) =>
  Object.fromEntries(KEYS.map((k) => [k, a[k] + b[k]])) as StateCounts;

/** Whether the unit has fewer sentences than its plan wants. */
export const needsSentences = (u: UnitStatus) =>
  !!u.sentencePlan && total(u.counts.sentences) < u.sentencePlan.enough;

/** `previewed`: the unit's lessons were opened in the preview since its spot check. */
export function unitProgress(u: UnitStatus, hasAudio = true, previewed = true): UnitProgress {
  const held = u.heldBack ?? { items: 0, sentences: 0, clips: 0 };
  const items = total(u.counts.items) + held.items;
  const sentences = total(u.counts.sentences) + held.sentences;
  const text = add(u.counts.items, u.counts.sentences);
  const all = items + sentences;
  const at = (stage: number, need: Need, count = 0): UnitProgress => ({
    stage,
    need,
    started: all > 0,
    count,
    items,
    sentences,
  });
  // A plan unit not generated yet can have drafts in review (soro status counts them).
  if (items === 0) return at(0, 'draftItems');
  // A redraft and the unit's goal are reviewed with the rest, each one entry.
  const waiting = text.inReview + (u.redrafts ?? 0) + (u.texts === 'inReview' ? 1 : 0);
  if (waiting > 0) return at(1, 'reviewText', waiting);
  if (text.changesRequested + text.drafted > 0)
    return at(1, 'redoText', text.changesRequested + text.drafted);
  // Clips waiting to be heard come before anything that costs money.
  if (hasAudio && u.counts.clips.inReview > 0) return at(2, 'reviewAudio', u.counts.clips.inReview);
  if (held.items + held.sentences + held.clips > 0)
    return at(
      hasAudio && held.clips ? 2 : 1,
      'systemFault',
      held.items + held.sentences + held.clips,
    );
  if (sentences === 0) return at(0, 'draftSentences');
  if (text.released === all) return at(6, 'released');
  if (needsSentences(u)) return at(0, 'draftSentences');
  if (hasAudio) {
    const unvoiced = all - text.voiced - text.released;
    if (unvoiced > 0) return at(2, 'voice', unvoiced);
  }
  if (u.lessons === 'none' || u.lessons === 'outOfDate') return at(3, 'makeLessons');
  if (!u.spotCheck.coversCurrentScope) return at(3, 'spotCheck');
  if (!u.ready) return at(4, 'notReady');
  return previewed ? at(4, 'release') : at(4, 'preview');
}

/** Needs a reviewer can act on; the maintainer (with the owner screens) can act on all but two. */
const REVIEWER_NEEDS: ReadonlySet<Need> = new Set([
  'reviewText',
  'reviewAudio',
  'spotCheck',
  'preview',
]);
export const canAct = (need: Need, owner: boolean) =>
  owner ? need !== 'released' && need !== 'notReady' : REVIEWER_NEEDS.has(need);

/** The index of the course's "Next up" unit, or -1 when there is nothing to do. */
export function nextUpIndex(progress: UnitProgress[], owner: boolean): number {
  return progress.findIndex((p) => canAct(p.need, owner));
}

/** Units released and in progress, for the course's progress line. */
export function courseProgress(progress: UnitProgress[]) {
  return {
    released: progress.filter((p) => p.need === 'released').length,
    inProgress: progress.filter((p) => p.started && p.need !== 'released').length,
    total: progress.length,
  };
}
