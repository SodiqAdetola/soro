// A unit's workflow in steps (added 2026-12-27, after an approved unit was drafted again by
// mistake): the ordered steps of the "Draft and voice" page, each with its state in plain words,
// the one step that comes next, a unit's current step for its dashboard row, and the words of
// each screen's completion state. Worked out from the bridge's real status only (data-model.md
// `UnitStatus`), like progress.ts, so the rules are tested on their own (tests/steps.test.ts).
import type { StateCounts, UnitStatus } from '../gateway/types.ts';
import { needsSentences, unitProgress, type Need } from './progress.ts';

/** The draft page's steps, in order. Accepted answers are drafted with each word and sentence
 * (`draft.alternatives` drafts one more for a single reported exercise), so they are no step. */
export const STEP_IDS = ['items', 'sentences', 'voice', 'redo'] as const;
export type StepId = (typeof STEP_IDS)[number];

export type StepState =
  /** Drafted (or voiced) and approved: available again only behind "Draft again". */
  | 'done'
  /** Something to start. */
  | 'todo'
  /** Drafted and waiting in review. */
  | 'review'
  /** Sent back for changes: drafting again replaces it. */
  | 'changes'
  /** An earlier step must be finished first. */
  | 'waiting'
  /** Nothing to do (no takes to redo). */
  | 'nothing';

export type UnitStep = {
  id: StepId;
  state: StepState;
  /** The one step to do next on this page (pre-selected). */
  next: boolean;
  /** How many: approved (done), waiting (review), sent back (changes), to voice or redo (todo). */
  count: number;
  /** Fewer sentences than the plan wants: more can be added, whatever the ones there wait for. */
  add?: { have: number; target: number };
  /** What it waits for. */
  waitingFor?: 'design' | 'items' | 'sentences';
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
const ok = (c: StateCounts) => c.approved + c.voiced + c.released;

/** A text step's state from its counts. */
function textStep(id: 'items' | 'sentences', c: StateCounts): Omit<UnitStep, 'next'> {
  if (total(c) === 0) return { id, state: 'todo', count: 0 };
  if (c.inReview > 0) return { id, state: 'review', count: c.inReview };
  if (c.changesRequested + c.drafted > 0)
    return { id, state: 'changes', count: c.changesRequested + c.drafted };
  return { id, state: 'done', count: ok(c) };
}

/** The unit's steps on the draft page, in order. A language with no voice has no audio steps. */
export function unitSteps(u: UnitStatus, hasAudio = true): UnitStep[] {
  const { items, sentences, clips } = u.counts;
  const steps: Omit<UnitStep, 'next'>[] = [];

  const first = textStep('items', items);
  steps.push(
    first.state === 'todo' && !u.sectionApproved
      ? { id: 'items', state: 'waiting', count: 0, waitingFor: 'design' }
      : first,
  );
  const itemsDone = first.state === 'done';
  const second = textStep('sentences', sentences);
  const add =
    itemsDone && total(sentences) > 0 && needsSentences(u)
      ? { have: total(sentences) - sentences.changesRequested, target: u.sentencePlan!.target }
      : undefined;
  steps.push(
    add
      ? { ...second, state: second.state === 'done' ? 'todo' : second.state, add }
      : itemsDone || second.state !== 'todo'
        ? second
        : { id: 'sentences', state: 'waiting', count: 0, waitingFor: 'items' },
  );
  const textDone = itemsDone && second.state === 'done';

  if (hasAudio) {
    // Approved texts with no approved clip, less those whose clip was sent back (the redo step).
    const unvoiced = items.approved + sentences.approved;
    const toVoice = Math.max(unvoiced - clips.changesRequested - clips.inReview, 0);
    const voiced = items.voiced + items.released + sentences.voiced + sentences.released;
    steps.push(
      !itemsDone
        ? { id: 'voice', state: 'waiting', count: 0, waitingFor: 'items' }
        : !textDone
          ? { id: 'voice', state: 'waiting', count: 0, waitingFor: 'sentences' }
          : clips.inReview > 0
            ? { id: 'voice', state: 'review', count: clips.inReview }
            : toVoice > 0
              ? { id: 'voice', state: 'todo', count: toVoice }
              : { id: 'voice', state: 'done', count: voiced },
    );
    steps.push(
      clips.changesRequested > 0
        ? { id: 'redo', state: 'todo', count: clips.changesRequested }
        : { id: 'redo', state: 'nothing', count: 0 },
    );
  }

  // The first step to start, unless an earlier one is still in review.
  const at = steps.findIndex((s) => s.state === 'review' || s.state === 'todo');
  return steps.map((s, i) => ({ ...s, next: i === at && s.state === 'todo' }));
}

/** The step a draft-page link pre-selects (`?step=`), or the unit's next step. */
export function preselect(steps: UnitStep[], wanted?: string): StepId | undefined {
  const asked = steps.find((s) => s.id === wanted);
  if (asked && (asked.state === 'todo' || asked.state === 'changes' || asked.add)) return asked.id;
  return (
    steps.find((s) => s.next) ??
    steps.find((s) => s.state === 'changes') ??
    steps.find((s) => s.add)
  )?.id;
}

/** The draft page's step for a dashboard need, for its `?step=` link. */
export function stepForNeed(u: UnitStatus, need: Need): StepId | undefined {
  switch (need) {
    case 'draftItems':
      return 'items';
    case 'draftSentences':
      return 'sentences';
    case 'redoText':
      return u.counts.items.changesRequested + u.counts.items.drafted > 0 ? 'items' : 'sentences';
    case 'voice':
      return u.counts.clips.changesRequested > 0 &&
        u.counts.items.approved + u.counts.sentences.approved <= u.counts.clips.changesRequested
        ? 'redo'
        : 'voice';
    default:
      return undefined;
  }
}

/** What is waiting in text review, the first of: words and phrases (redrafts too), sentences, the
 * unit's goal and scenario. */
export const reviewing = (u: UnitStatus): 'items' | 'sentences' | 'texts' =>
  u.counts.items.inReview + (u.redrafts ?? 0) > 0
    ? 'items'
    : u.counts.sentences.inReview > 0
      ? 'sentences'
      : 'texts';

/** The words of a "go to the next step" button (`console.flow.go.*`), with `{n}`. */
export function goKey(u: UnitStatus, need: Need): `console.flow.go.${string}` {
  if (need === 'reviewText')
    return `console.flow.go.${
      { items: 'reviewItems', sentences: 'reviewSentences', texts: 'reviewTexts' }[reviewing(u)]
    }`;
  return `console.flow.go.${need}`;
}

/** Where a unit stands, in words, for its dashboard row: its current step and what comes next
 * (`console.where.*` and `console.whereNext.*`). */
export type Where = {
  where: string;
  whereValues: Record<string, number | string>;
  /** The next step, unless the unit is released (or nothing can be done yet). */
  next?: Need;
};

export function unitWhere(u: UnitStatus, hasAudio = true, previewed = true): Where {
  const p = unitProgress(u, hasAudio, previewed);
  const v = { count: p.count };
  switch (p.need) {
    case 'draftItems':
      return u.sectionApproved
        ? { where: 'notStarted', whereValues: {}, next: 'draftItems' }
        : { where: 'designNotApproved', whereValues: {} };
    case 'draftSentences':
      if (p.sentences && u.sentencePlan)
        return {
          where: 'sentencesShort',
          whereValues: { count: p.sentences, target: u.sentencePlan.target },
          next: 'draftSentences',
        };
      return { where: 'itemsApproved', whereValues: { count: p.items }, next: 'draftSentences' };
    case 'reviewText':
      return {
        where: `${reviewing(u)}InReview`,
        whereValues: v,
        next: 'reviewText',
      };
    case 'redoText':
      return {
        where:
          u.counts.items.changesRequested + u.counts.items.drafted > 0
            ? 'itemsSentBack'
            : 'sentencesSentBack',
        whereValues: v,
        next: 'redoText',
      };
    case 'voice':
      return { where: 'textApproved', whereValues: v, next: 'voice' };
    case 'reviewAudio':
      return { where: 'clipsInReview', whereValues: v, next: 'reviewAudio' };
    case 'systemFault':
      return { where: 'heldBack', whereValues: v, next: 'systemFault' };
    case 'makeLessons':
      return {
        where:
          u.lessons === 'outOfDate' ? 'lessonsStale' : hasAudio ? 'allApproved' : 'textAllApproved',
        whereValues: {},
        next: 'makeLessons',
      };
    case 'preview':
      return { where: 'ready', whereValues: {}, next: 'preview' };
    case 'spotCheck':
      return {
        where: u.spotCheck.at ? 'spotStale' : hasAudio ? 'allApproved' : 'textAllApproved',
        whereValues: {},
        next: 'spotCheck',
      };
    case 'release':
      return { where: 'ready', whereValues: {}, next: 'release' };
    case 'notReady':
      return { where: 'notReady', whereValues: {} };
    case 'released':
      return {
        where: u.released.packVersion !== undefined ? 'releasedVersion' : 'released',
        whereValues: { version: u.released.packVersion ?? 0 },
      };
  }
}

/** What a finished screen says it finished (`console.done.*`), from the unit's status now. */
export type Finished =
  /** `kind`: what the queue held; without it (an empty queue), the unit's furthest text. */
  | { screen: 'text'; kind?: 'learningItem' | 'sentence' }
  | { screen: 'audio' }
  | { screen: 'spot' }
  | { screen: 'draft'; step: StepId }
  | { screen: 'release'; packs: number };

export function finishedWords(
  f: Finished,
  u: UnitStatus | undefined,
  n: number,
): { key: string; values: Record<string, number> } {
  const values = { n };
  switch (f.screen) {
    case 'text': {
      const sentences =
        f.kind === 'sentence' ||
        (!f.kind && !!u && Object.values(u.counts.sentences).some((x) => x > 0));
      const c = sentences ? u?.counts.sentences : u?.counts.items;
      const which = sentences ? 'Sentences' : 'Items';
      if (!c) return { key: 'textEmpty', values };
      const back = c.changesRequested + c.drafted;
      const v = { n, approved: ok(c), back, waiting: c.inReview };
      if (c.inReview > 0) return { key: `text${which}Others`, values: v };
      if (!v.approved && !back) return { key: 'textEmpty', values };
      return { key: back ? `text${which}SentBack` : `text${which}`, values: v };
    }
    case 'audio': {
      const c = u?.counts.clips;
      const v = { n, approved: c ? c.approved + c.released : 0, back: c?.changesRequested ?? 0 };
      if (!v.approved && !v.back) return { key: 'audioEmpty', values };
      return { key: v.back ? 'audioSentBack' : 'audio', values: v };
    }
    case 'spot':
      return { key: 'spot', values };
    case 'release':
      return { key: 'release', values: { packs: f.packs } };
    case 'draft': {
      const waiting =
        f.step === 'items'
          ? (u?.counts.items.inReview ?? 0)
          : f.step === 'sentences'
            ? (u?.counts.sentences.inReview ?? 0)
            : (u?.counts.clips.inReview ?? 0);
      return { key: `draft.${f.step}`, values: { n, waiting } };
    }
  }
}
