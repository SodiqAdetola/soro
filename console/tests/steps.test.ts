// A unit's workflow in steps (added 2026-12-27): the draft page's ordered steps and their states,
// the step a link pre-selects, each unit's current step in words, and each finished screen's words.
import {
  finishedWords,
  goKey,
  preselect,
  stepForNeed,
  unitSteps,
  unitWhere,
  type UnitStep,
} from '../src/dashboard/steps.ts';
import { actionHref } from '../src/dashboard/UnitsTable.tsx';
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
    unitId: 'u01',
    title: 'Greet someone',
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
const brief = (steps: UnitStep[]) =>
  steps.map((s) => `${s.id}:${s.state}${s.next ? '*' : ''}:${s.count}${s.waitingFor ?? ''}`);

describe('the draft page’s steps', () => {
  it('a new unit: words and phrases next; the rest wait for them; nothing to redo', () => {
    expect(brief(unitSteps(unit()))).toEqual([
      'items:todo*:0',
      'sentences:waiting:0items',
      'voice:waiting:0items',
      'redo:nothing:0',
    ]);
  });

  it('a section whose design is not approved waits for it, and nothing is next', () => {
    const steps = unitSteps(unit({ sectionApproved: false }));
    expect(brief(steps)[0]).toBe('items:waiting:0design');
    expect(steps.some((s) => s.next)).toBe(false);
  });

  it('words and phrases approved (the case drafted again by mistake): done, sentences next', () => {
    const steps = unitSteps(unit({ items: { approved: 13 } }));
    expect(brief(steps)).toEqual([
      'items:done:13',
      'sentences:todo*:0',
      'voice:waiting:0sentences',
      'redo:nothing:0',
    ]);
    expect(preselect(steps)).toBe('sentences');
    // A link may not pre-select a finished step: the page opens on the real next step.
    expect(preselect(steps, 'items')).toBe('sentences');
  });

  it('in review: says how many wait, and nothing after it is next', () => {
    const steps = unitSteps(unit({ items: { inReview: 4, approved: 9 } }));
    expect(brief(steps).slice(0, 2)).toEqual(['items:review:4', 'sentences:waiting:0items']);
    expect(preselect(steps)).toBeUndefined();
  });

  it('sent back for changes: can be drafted again, and is pre-selected', () => {
    const steps = unitSteps(unit({ items: { approved: 10, changesRequested: 3 } }));
    expect(brief(steps)[0]).toBe('items:changes:3');
    expect(preselect(steps)).toBe('items');
  });

  it('text approved: voice next with how many; then clips in review; then done', () => {
    expect(brief(unitSteps(unit({ items: { approved: 13 }, sentences: { approved: 7 } })))).toEqual(
      ['items:done:13', 'sentences:done:7', 'voice:todo*:20', 'redo:nothing:0'],
    );
    expect(
      brief(
        unitSteps(
          unit({ items: { approved: 13 }, sentences: { approved: 7 }, clips: { inReview: 20 } }),
        ),
      )[2],
    ).toBe('voice:review:20');
    expect(
      brief(
        unitSteps(
          unit({ items: { voiced: 13 }, sentences: { voiced: 7 }, clips: { approved: 20 } }),
        ),
      ),
    ).toEqual(['items:done:13', 'sentences:done:7', 'voice:done:20', 'redo:nothing:0']);
  });

  it('takes sent back: redo is next once everything else is voiced; else ready after voicing', () => {
    const redoOnly = unitSteps(
      unit({
        items: { voiced: 13 },
        sentences: { voiced: 5, approved: 2 },
        clips: { approved: 18, changesRequested: 2 },
      }),
    );
    expect(brief(redoOnly).slice(2)).toEqual(['voice:done:18', 'redo:todo*:2']);
    const both = unitSteps(
      unit({ items: { approved: 13 }, sentences: { approved: 7 }, clips: { changesRequested: 2 } }),
    );
    expect(brief(both).slice(2)).toEqual(['voice:todo*:18', 'redo:todo:2']);
    expect(preselect(both, 'redo')).toBe('redo');
  });

  it('a language with no voice has no audio steps', () => {
    expect(unitSteps(unit({ items: { approved: 3 } }), false).map((s) => s.id)).toEqual([
      'items',
      'sentences',
    ]);
  });
});

describe('links to the next step', () => {
  it('Next up after approved words and phrases opens the draft page on sentences', () => {
    const u = unit({ items: { approved: 13 } });
    expect(
      actionHref('yo-from-en', 'u01', 'draftSentences', stepForNeed(u, 'draftSentences')),
    ).toBe('/owner/c/yo-from-en/u/u01/draft?step=sentences');
    expect(goKey(u, 'draftSentences')).toBe('console.flow.go.draftSentences');
  });

  it('each draft need names its step; review needs name what is in review', () => {
    expect(stepForNeed(unit(), 'draftItems')).toBe('items');
    expect(stepForNeed(unit({ sentences: { changesRequested: 2 } }), 'redoText')).toBe('sentences');
    expect(stepForNeed(unit({ items: { changesRequested: 2 } }), 'redoText')).toBe('items');
    expect(
      stepForNeed(unit({ items: { approved: 2 }, clips: { changesRequested: 2 } }), 'voice'),
    ).toBe('redo');
    expect(stepForNeed(unit(), 'reviewText')).toBeUndefined();
    expect(goKey(unit({ items: { inReview: 1 } }), 'reviewText')).toBe(
      'console.flow.go.reviewItems',
    );
    expect(goKey(unit({ sentences: { inReview: 1 } }), 'reviewText')).toBe(
      'console.flow.go.reviewSentences',
    );
  });
});

describe('each unit’s current step, in words', () => {
  const where = (u: UnitStatus) => {
    const w = unitWhere(u);
    return [w.where, w.next];
  };
  it('from not started to released', () => {
    expect(where(unit())).toEqual(['notStarted', 'draftItems']);
    expect(where(unit({ sectionApproved: false }))).toEqual(['designNotApproved', undefined]);
    expect(where(unit({ items: { inReview: 4 } }))).toEqual(['itemsInReview', 'reviewText']);
    expect(where(unit({ items: { approved: 13 } }))).toEqual(['itemsApproved', 'draftSentences']);
    expect(unitWhere(unit({ items: { approved: 13 } })).whereValues).toEqual({ count: 13 });
    expect(where(unit({ items: { approved: 13 }, sentences: { inReview: 2 } }))).toEqual([
      'sentencesInReview',
      'reviewText',
    ]);
    expect(where(unit({ items: { approved: 3 }, sentences: { changesRequested: 2 } }))).toEqual([
      'sentencesSentBack',
      'redoText',
    ]);
    expect(where(unit({ items: { approved: 3 }, sentences: { approved: 2 } }))).toEqual([
      'textApproved',
      'voice',
    ]);
    expect(
      where(unit({ items: { approved: 3 }, sentences: { approved: 2 }, clips: { inReview: 5 } })),
    ).toEqual(['clipsInReview', 'reviewAudio']);
    expect(where(unit({ items: { voiced: 3 }, sentences: { voiced: 2 } }))).toEqual([
      'allApproved',
      'spotCheck',
    ]);
    expect(
      where(
        unit({
          items: { voiced: 3 },
          sentences: { voiced: 2 },
          spotCheck: { coversCurrentScope: true },
          ready: true,
        }),
      ),
    ).toEqual(['ready', 'release']);
    expect(
      where(
        unit({ items: { released: 3 }, sentences: { released: 2 }, released: { packVersion: 2 } }),
      ),
    ).toEqual(['releasedVersion', undefined]);
  });
});

describe('what a finished screen says', () => {
  it('text review: all approved, some sent back, others still reviewing, or nothing at all', () => {
    expect(
      finishedWords({ screen: 'text', kind: 'learningItem' }, unit({ items: { approved: 13 } }), 1),
    ).toEqual({ key: 'textItems', values: { n: 1, approved: 13, back: 0, waiting: 0 } });
    expect(
      finishedWords(
        { screen: 'text', kind: 'sentence' },
        unit({ items: { approved: 13 }, sentences: { approved: 6, changesRequested: 1 } }),
        1,
      ).key,
    ).toBe('textSentencesSentBack');
    expect(
      finishedWords({ screen: 'text', kind: 'learningItem' }, unit({ items: { inReview: 2 } }), 1)
        .key,
    ).toBe('textItemsOthers');
    // An empty queue on arrival: the unit's furthest text.
    expect(
      finishedWords(
        { screen: 'text' },
        unit({ items: { approved: 3 }, sentences: { approved: 4 } }),
        1,
      ).key,
    ).toBe('textSentences');
    expect(finishedWords({ screen: 'text' }, unit(), 1).key).toBe('textEmpty');
    expect(finishedWords({ screen: 'text' }, undefined, 0).key).toBe('textEmpty');
  });

  it('audio, spot check, draft runs and releases', () => {
    expect(finishedWords({ screen: 'audio' }, unit({ clips: { approved: 20 } }), 1)).toEqual({
      key: 'audio',
      values: { n: 1, approved: 20, back: 0 },
    });
    expect(
      finishedWords({ screen: 'audio' }, unit({ clips: { approved: 18, changesRequested: 2 } }), 1)
        .key,
    ).toBe('audioSentBack');
    expect(finishedWords({ screen: 'audio' }, unit(), 1).key).toBe('audioEmpty');
    expect(finishedWords({ screen: 'spot' }, unit(), 2)).toEqual({ key: 'spot', values: { n: 2 } });
    expect(
      finishedWords(
        { screen: 'draft', step: 'sentences' },
        unit({ sentences: { inReview: 6 } }),
        1,
      ),
    ).toEqual({ key: 'draft.sentences', values: { n: 1, waiting: 6 } });
    expect(finishedWords({ screen: 'release', packs: 3 }, undefined, 0)).toEqual({
      key: 'release',
      values: { packs: 3 },
    });
  });
});

describe('a unit with fewer sentences than its plan wants (2026-12-28)', () => {
  const sentencePlan = { target: 24, enough: 22 };
  const at = (sentences: Partial<StateCounts>) =>
    unit({ items: { approved: 13 }, sentences, sentencePlan });

  it('adding more is next once they are approved, and possible while they are in review', () => {
    const approved = unitSteps(at({ approved: 5 }));
    expect(brief(approved).slice(1, 3)).toEqual(['sentences:todo*:5', 'voice:todo:18']);
    expect(approved[1]!.add).toEqual({ have: 5, target: 24 });
    const inReview = unitSteps(at({ inReview: 5 }));
    expect(brief(inReview)[1]).toBe('sentences:review:5');
    expect(preselect(inReview)).toBe('sentences');
    expect(unitWhere(at({ approved: 5 }))).toEqual({
      where: 'sentencesShort',
      whereValues: { count: 5, target: 24 },
      next: 'draftSentences',
    });
  });

  it('about the target is enough', () => {
    expect(unitSteps(at({ approved: 22 }))[1]).toMatchObject({ state: 'done' });
    expect(unitWhere(at({ approved: 22 })).where).toBe('textApproved');
  });
});
