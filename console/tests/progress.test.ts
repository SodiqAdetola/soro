// The dashboard's six-step tracker and "Next up" (docs/design/console/Main.dc.html), from the
// bridge's real unit status only.
import {
  canAct,
  courseProgress,
  nextUpIndex,
  unitProgress,
  type UnitProgress,
} from '../src/dashboard/progress.ts';
import type { StateCounts, UnitStatus } from '../src/gateway/types.ts';

const c = (o: Partial<StateCounts> = {}): StateCounts => ({
  drafted: 0,
  inReview: 0,
  changesRequested: 0,
  approved: 0,
  voiced: 0,
  released: 0,
  ...o,
});
const unit = (
  o: Partial<Omit<UnitStatus, 'counts'>> & {
    items?: Partial<StateCounts>;
    sentences?: Partial<StateCounts>;
    clips?: Partial<StateCounts>;
  } = {},
): UnitStatus => {
  const { items, sentences, clips, ...rest } = o;
  return {
    unitId: 'u1',
    title: 't',
    sectionId: 's1',
    sectionApproved: true,
    counts: { items: c(items), sentences: c(sentences), clips: c(clips) },
    spotCheck: { coversCurrentScope: false },
    released: {},
    ready: false,
    generated: true,
    ...rest,
  };
};
const at = (u: UnitStatus, audio = true) => {
  const p = unitProgress(u, audio);
  return [p.stage, p.need, p.count];
};

describe('unit progress', () => {
  it('a plan unit not generated, or with nothing drafted, is at Draft', () => {
    expect(at(unit({ generated: false }))).toEqual([0, 'draftItems', 0]);
    expect(at(unit())).toEqual([0, 'draftItems', 0]);
    expect(unitProgress(unit()).started).toBe(false);
  });

  it('a plan unit not generated yet, with drafts in review, is at Review text', () => {
    expect(at(unit({ generated: false, items: { inReview: 13 } }))).toEqual([1, 'reviewText', 13]);
  });

  it('text waiting for a reviewer is Review text, counting items and sentences together', () => {
    expect(at(unit({ items: { inReview: 3, approved: 2 }, sentences: { inReview: 1 } }))).toEqual([
      1,
      'reviewText',
      4,
    ]);
  });

  it('text sent back, or drafted and not yet checked, is redone before anything else', () => {
    expect(at(unit({ items: { changesRequested: 1, drafted: 1, approved: 3 } }))).toEqual([
      1,
      'redoText',
      2,
    ]);
  });

  it('approved words and phrases with no sentences yet need their sentences drafted', () => {
    const p = unitProgress(unit({ items: { approved: 5 } }));
    expect([p.stage, p.need, p.started]).toEqual([0, 'draftSentences', true]);
  });

  it('approved text is voiced, then its clips reviewed; a language with no voice skips audio', () => {
    expect(at(unit({ items: { approved: 2, voiced: 1 }, sentences: { approved: 1 } }))).toEqual([
      2,
      'voice',
      3,
    ]);
    expect(
      at(unit({ items: { approved: 2 }, sentences: { approved: 1 }, clips: { inReview: 2 } })),
    ).toEqual([2, 'reviewAudio', 2]);
    expect(at(unit({ items: { approved: 2 }, sentences: { approved: 1 } }), false)).toEqual([
      3,
      'spotCheck',
      0,
    ]);
  });

  it('voiced text needs a spot check, then is ready, then released', () => {
    const voiced = { items: { voiced: 2 }, sentences: { voiced: 1 } };
    expect(at(unit(voiced))).toEqual([3, 'spotCheck', 0]);
    const checked = { ...voiced, spotCheck: { coversCurrentScope: true } };
    expect(at(unit({ ...checked, ready: true }))).toEqual([4, 'release', 0]);
    expect(at(unit(checked))).toEqual([4, 'notReady', 0]);
    expect(at(unit({ items: { released: 2 }, sentences: { released: 1 } }))).toEqual([
      6,
      'released',
      0,
    ]);
  });
});

describe('next up', () => {
  const p = (need: UnitProgress['need'], started = true): UnitProgress => ({
    stage: 0,
    need,
    started,
    count: 0,
    items: 0,
    sentences: 0,
  });

  it('is the first unit, in plan order, this person can act on', () => {
    const list = [p('released'), p('draftItems', false), p('reviewText')];
    expect(nextUpIndex(list, true)).toBe(1);
    expect(nextUpIndex(list, false)).toBe(2);
    expect(nextUpIndex([p('released'), p('notReady')], true)).toBe(-1);
  });

  it('reviewers act on review and spot checks only', () => {
    for (const need of ['reviewText', 'reviewAudio', 'spotCheck'] as const)
      expect(canAct(need, false)).toBe(true);
    for (const need of ['draftItems', 'voice', 'release', 'redoText'] as const)
      expect(canAct(need, false)).toBe(false);
  });

  it('counts released and in-progress units', () => {
    expect(courseProgress([p('released'), p('reviewText'), p('draftItems', false)])).toEqual({
      released: 1,
      inProgress: 1,
      total: 3,
    });
  });
});
