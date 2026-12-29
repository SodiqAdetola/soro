// The whole journey of a unit as one checklist (added 2026-12-29): words and phrases, sentences,
// audio, lessons, spot check, preview, release, each done, waiting for someone, next, or not yet.
// Worked out from the bridge's real status only, by the same rules as the dashboard (progress.ts,
// steps.ts), so the two never disagree about what comes next. Pure, so the rules are tested on
// their own (tests/checklist.test.ts).
import type { StateCounts, UnitStatus } from '../gateway/types.ts';
import { needsSentences, unitProgress, type Need } from '../dashboard/progress.ts';

export const CHECK_IDS = [
  'items',
  'sentences',
  'audio',
  'lessons',
  'spot',
  'preview',
  'release',
] as const;
export type CheckId = (typeof CHECK_IDS)[number];

export type CheckState =
  | 'done'
  /** In review, or sent back: `count` wait. */
  | 'waiting'
  /** The one thing to start now. */
  | 'next'
  | 'notYet'
  /** Held back by a fault of the system, not by the content. */
  | 'fault';

export type CheckStep = {
  id: CheckId;
  state: CheckState;
  /** The words of its line (`console.check.detail.<detail>`), with these values. */
  detail: string;
  values: Record<string, number | string>;
};

const total = (c: StateCounts) =>
  c.drafted + c.inReview + c.changesRequested + c.approved + c.voiced + c.released;
const ok = (c: StateCounts) => c.approved + c.voiced + c.released;

/** The step a need belongs to. */
export function checkOf(u: UnitStatus, need: Need): CheckId {
  switch (need) {
    case 'draftItems':
      return 'items';
    case 'draftSentences':
      return 'sentences';
    case 'reviewText':
      return u.counts.items.inReview + (u.redrafts ?? 0) > 0
        ? 'items'
        : u.counts.sentences.inReview > 0
          ? 'sentences'
          : 'lessons';
    case 'redoText':
      return u.counts.items.changesRequested + u.counts.items.drafted > 0 ? 'items' : 'sentences';
    case 'systemFault':
      return u.heldBack?.items ? 'items' : u.heldBack?.sentences ? 'sentences' : 'audio';
    case 'voice':
    case 'reviewAudio':
      return 'audio';
    case 'makeLessons':
      return 'lessons';
    case 'spotCheck':
      return 'spot';
    case 'preview':
      return 'preview';
    case 'release':
    case 'notReady':
    case 'released':
      return 'release';
  }
}

export function unitChecklist(
  u: UnitStatus,
  opts: { hasAudio?: boolean; previewed?: boolean } = {},
): CheckStep[] {
  const { hasAudio = true, previewed = false } = opts;
  const { items, sentences, clips } = u.counts;
  const held = u.heldBack ?? { items: 0, sentences: 0, clips: 0 };
  const released = u.released.packVersion !== undefined;

  const text = (id: 'items' | 'sentences', c: StateCounts, extra = 0): CheckStep => {
    const step = (state: CheckState, detail: string, values = {}): CheckStep => ({
      id,
      state,
      detail: `${id}.${detail}`,
      values,
    });
    if (c.inReview + extra > 0) {
      return step('waiting', extra && !c.inReview ? 'redrafts' : 'review', {
        count: c.inReview + extra,
        done: ok(c),
      });
    }
    if (c.changesRequested + c.drafted > 0)
      return step('waiting', 'back', { count: c.changesRequested + c.drafted });
    if (held[id]) return step('fault', 'held', { count: held[id] });
    if (total(c) === 0) return step('notYet', 'none');
    if (id === 'sentences' && needsSentences(u))
      return step('notYet', 'short', { count: ok(c), target: u.sentencePlan!.target });
    return step('done', 'done', { count: ok(c) });
  };

  const words = text('items', items, u.redrafts ?? 0);
  if (words.detail === 'items.none' && !u.sectionApproved) words.detail = 'items.design';
  const lines = text('sentences', sentences);
  const textDone = words.state === 'done' && lines.state === 'done';

  const audio = (): CheckStep => {
    const step = (state: CheckState, detail: string, values = {}): CheckStep => ({
      id: 'audio',
      state,
      detail: `audio.${detail}`,
      values,
    });
    const heard = clips.approved + clips.released;
    if (clips.inReview) return step('waiting', 'review', { count: clips.inReview, done: heard });
    if (held.clips) return step('fault', 'held', { count: held.clips });
    if (clips.changesRequested) return step('waiting', 'back', { count: clips.changesRequested });
    const left = items.approved + sentences.approved;
    if (left) return step('notYet', heard ? 'more' : 'none', { count: left, done: heard });
    return textDone ? step('done', 'done', { count: heard }) : step('notYet', 'none', { count: 0 });
  };
  const sound = hasAudio ? audio() : undefined;
  const contentDone = textDone && (!sound || sound.state === 'done');

  const lessons = (): CheckStep => {
    const step = (state: CheckState, detail: string): CheckStep => ({
      id: 'lessons',
      state,
      detail: `lessons.${detail}`,
      values: {},
    });
    if (u.texts === 'inReview') return step('waiting', 'texts');
    if (u.lessons === 'outOfDate') return step('notYet', 'stale');
    if (u.lessons === 'none' || !u.generated) return step('notYet', 'none');
    return step('done', 'done');
  };
  const made = lessons();
  const plain = (id: CheckId, done: boolean, details: [string, string]): CheckStep => ({
    id,
    state: done ? 'done' : 'notYet',
    detail: `${id}.${details[done ? 0 : 1]}`,
    values: {},
  });
  const spotDone = contentDone && made.state === 'done' && u.spotCheck.coversCurrentScope;
  const steps: CheckStep[] = [
    words,
    lines,
    ...(sound ? [sound] : []),
    made,
    plain('spot', spotDone, ['done', u.spotCheck.at ? 'stale' : 'none']),
    plain('preview', spotDone && (previewed || released), ['done', 'none']),
    released && spotDone
      ? {
          id: 'release',
          state: 'done',
          detail: 'release.done',
          values: { version: u.released.packVersion! },
        }
      : {
          id: 'release',
          state: 'notYet',
          detail: u.ready ? 'release.ready' : 'release.none',
          values: {},
        },
  ];

  // The step the dashboard says comes next, unless it already says what it waits for.
  const { need } = unitProgress(u, hasAudio, previewed);
  if (need !== 'released' && need !== 'notReady') {
    const at = steps.find((s) => s.id === checkOf(u, need));
    if (at && at.state === 'notYet') at.state = 'next';
  }
  return steps;
}
