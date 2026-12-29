// The unit's checklist (2026-12-29): the whole journey, each step done, waiting, next or not yet, by
// the same rules as the dashboard; and the unit's page and "you are here" line that show it.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { ConsoleDataProvider } from '../src/data/ConsoleData.tsx';
import type { StateCounts, UnitStatus } from '../src/gateway/types.ts';
import { unitChecklist } from '../src/unit/checklist.ts';
import { UnitOverview } from '../src/unit/UnitOverview.tsx';
import { UnitSteps } from '../src/unit/UnitSteps.tsx';
import {
  CONFIG,
  fakeAuthClient,
  fakeBridge,
  ok,
  refused,
  renderWith,
  REVIEWER,
  withConsoleToken,
} from './helpers.tsx';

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
const VOICED = {
  items: { voiced: 3 },
  sentences: { voiced: 2 },
  clips: { approved: 5 },
} as const;
const states = (u: UnitStatus, previewed = false) =>
  unitChecklist(u, { previewed })
    .map((s) => `${s.id}:${s.state}`)
    .join(' ');

describe('the unit’s checklist', () => {
  it('from nothing drafted to released', () => {
    expect(states(unit())).toBe(
      'items:next sentences:notYet audio:notYet lessons:done spot:notYet preview:notYet release:notYet',
    );
    expect(states(unit({ items: { inReview: 4 }, lessons: 'none' }))).toMatch(
      /^items:waiting sentences:notYet audio:notYet lessons:notYet/,
    );
    expect(states(unit({ items: { approved: 4 }, lessons: 'none' }))).toMatch(
      /^items:done sentences:next/,
    );
    expect(states(unit({ ...VOICED, lessons: 'none' }))).toMatch(
      /audio:done lessons:next spot:notYet/,
    );
    expect(states(unit({ ...VOICED, lessons: 'made' }))).toMatch(/lessons:done spot:next/);
    const checked = { ...VOICED, spotCheck: { coversCurrentScope: true }, ready: true };
    expect(states(unit(checked))).toMatch(/spot:done preview:next release:notYet$/);
    expect(states(unit(checked), true)).toMatch(/preview:done release:next$/);
    expect(
      states(
        unit({
          items: { released: 3 },
          sentences: { released: 2 },
          clips: { released: 5 },
          spotCheck: { coversCurrentScope: true },
          released: { packVersion: 1 },
        }),
      ),
    ).toBe('items:done sentences:done audio:done lessons:done spot:done preview:done release:done');
  });

  it('exactly one step is next, and none while something waits', () => {
    for (const u of [unit(), unit({ items: { approved: 2 } }), unit(VOICED)])
      expect(unitChecklist(u).filter((s) => s.state === 'next')).toHaveLength(1);
    expect(
      unitChecklist(unit({ items: { inReview: 2 } })).filter((s) => s.state === 'next'),
    ).toHaveLength(0);
  });

  it('what a system fault holds back is a fault, never something waiting for review', () => {
    const steps = unitChecklist(
      unit({
        items: { approved: 3 },
        sentences: { approved: 2 },
        clips: {},
        heldBack: { items: 0, sentences: 0, clips: 4 },
      }),
    );
    expect(steps.find((s) => s.id === 'audio')).toMatchObject({
      state: 'fault',
      detail: 'audio.held',
      values: { count: 4 },
    });
  });

  it('a redraft beside approved work waits for review, and says what stays approved', () => {
    expect(unitChecklist(unit({ items: { approved: 12 }, redrafts: 2 }))[0]).toMatchObject({
      state: 'waiting',
      detail: 'items.redrafts',
      values: { count: 2, done: 12 },
    });
  });
});

const COURSE = {
  courseId: 'zz-synthetic-dev',
  languageCode: 'zz-synthetic',
  baseLanguage: 'en',
  hasAudio: true,
};
function show(ui: React.ReactNode, u: UnitStatus, over: object = {}, course: object = {}) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    'GET /courses': ok([COURSE]),
    'GET /courses/zz-synthetic-dev/status': ok({
      courseId: 'zz-synthetic-dev',
      languageCode: 'zz-synthetic',
      units: [u],
      ...course,
    }),
    ...over,
  });
  renderWith(
    <Guard>
      <ConsoleDataProvider>{ui}</ConsoleDataProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const overview = <UnitOverview courseId="zz-synthetic-dev" unitId="u1" />;

describe('the unit’s page', () => {
  it('shows every step and one button for the next action', async () => {
    show(
      overview,
      unit({ items: { approved: 3 }, clips: { inReview: 4 }, sentences: { approved: 2 } }),
    );
    expect((await screen.findByTestId('unit-next')).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u1/audio',
    );
    const audio = screen.getByTestId('check-audio');
    expect(within(audio).getByText('4 clips to listen to, 0 approved')).toBeTruthy();
    expect(within(audio).getByText('Waiting for you')).toBeTruthy();
    expect(within(screen.getByTestId('check-items')).getByText('Done')).toBeTruthy();
  });

  it('drafting approved work again says what it does before anything runs', async () => {
    show(overview, unit({ items: { approved: 3 } }));
    const again = await screen.findByTestId('unit-redraft');
    expect(again.textContent).toContain('replaced only once you approve the new one');
    expect(
      within(again)
        .getByRole('link', { name: 'Draft the words and phrases again…' })
        .getAttribute('href'),
    ).toBe('/owner/c/zz-synthetic-dev/u/u1/draft?again=items');
  });

  it('makes the lessons, and says why when there is not enough content', async () => {
    const path = 'POST /courses/zz-synthetic-dev/units/u1/lessons';
    const bridge = show(overview, unit({ ...VOICED, lessons: 'none' }), {
      [path]: refused(200, 'NOT_ENOUGH_SOURCES'),
    });
    fireEvent.click(await screen.findByTestId('unit-next'));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('isn’t enough approved content'),
    );
    expect(bridge.calls.filter((x) => x.method === 'POST')).toHaveLength(1);
  });

  it('with no exercise template approved, gives the command instead of a button', async () => {
    show(overview, unit({ ...VOICED, lessons: 'none' }), {}, { lessonsBlocked: 'templates' });
    expect(
      await screen.findByText('pnpm soro templates approve --reviewer rev-zz-01'),
    ).toBeTruthy();
    expect(screen.queryByTestId('unit-next')).toBeNull();
  });
});

describe('“you are here”', () => {
  it('marks this screen, says each step’s state, and links to the unit’s page', async () => {
    show(
      <UnitSteps courseId="zz-synthetic-dev" unitId="u1" here="audio" />,
      unit({ items: { inReview: 2, approved: 3 } }),
    );
    const bar = await screen.findByRole('navigation', { name: 'Unit 1’s steps' });
    expect(within(bar).getByRole('link', { name: 'Unit 1' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u1',
    );
    const here = within(bar).getByTestId('step-now-audio');
    expect(here.getAttribute('aria-current')).toBe('step');
    expect(here.textContent).toBe('AudioYou are here');
    expect(within(bar).getByTestId('step-now-items').textContent).toBe(
      'Words and phrasesWaiting for you',
    );
    expect(within(bar).getByText('Next: Words and phrases')).toBeTruthy();
  });

  it('text review holding words and sentences marks both', async () => {
    show(
      <UnitSteps courseId="zz-synthetic-dev" unitId="u1" here="text" />,
      unit({ items: { inReview: 2 }, sentences: { inReview: 1 } }),
    );
    const bar = await screen.findByRole('navigation', { name: 'Unit 1’s steps' });
    for (const [id, here] of [
      ['items', 'step'],
      ['sentences', 'step'],
      ['audio', null],
    ] as const)
      expect(within(bar).getByTestId(`step-now-${id}`).getAttribute('aria-current')).toBe(here);
  });
});
