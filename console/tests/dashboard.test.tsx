// Spec 002 T061 (US3; FR-010, FR-011; docs/design/console/Main.dc.html): the dashboard's units by
// section, each with its step and next action worked out from the real status, the "Next up" card
// and, for the maintainer, this month's spend.
import { fireEvent, screen, within } from '@testing-library/react';
import Dashboard from '../app/index.tsx';
import { markPreviewed } from '../src/preview/previewed.ts';
import { Guard } from '../src/auth/Guard.tsx';
import type { UnitStatus } from '../src/gateway/types.ts';
import { ownerLinksShown } from '../src/ui/owner-links.ts';
import {
  CONFIG,
  fakeAuthClient,
  fakeBridge,
  ok,
  renderWith,
  REVIEWER,
  withConsoleToken,
} from './helpers.tsx';

jest.mock('expo-router', () => ({
  Link: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ push: jest.fn() }),
}));

const counts = (o: Partial<Record<string, number>> = {}) => ({
  drafted: 0,
  inReview: 0,
  changesRequested: 0,
  approved: 0,
  voiced: 0,
  released: 0,
  ...o,
});
const unit = (unitId: string, o: Partial<UnitStatus> = {}): UnitStatus => ({
  unitId,
  title: `can-do ${unitId}`,
  sectionId: 'a1',
  sectionApproved: true,
  counts: { items: counts(), sentences: counts(), clips: counts() },
  spotCheck: { coversCurrentScope: false },
  released: {},
  ready: false,
  generated: true,
  ...o,
});
const STATUS = {
  courseId: 'zz-synthetic-dev',
  languageCode: 'zz-synthetic',
  units: [
    unit('u1', {
      counts: {
        items: counts({ inReview: 3, changesRequested: 1, drafted: 2 }),
        sentences: counts({ inReview: 2 }),
        clips: counts(),
      },
    }),
    unit('u3', {
      counts: {
        items: counts({ voiced: 1 }),
        sentences: counts({ voiced: 1 }),
        clips: counts({ approved: 2 }),
      },
      spotCheck: { at: '2026-12-21T12:00:00Z', coversCurrentScope: true },
      ready: true,
    }),
  ],
};
const BUDGET = {
  month: '2027-01',
  caps: [
    { tasks: ['tts.synthesize'], limitUsd: 5, spentUsd: 5, leftUsd: 0, reached: true },
    {
      tasks: ['draft.item', 'draft.sentence', 'draft.alternatives'],
      limitUsd: 15,
      spentUsd: 3.623457,
      leftUsd: 11.376543,
      reached: false,
    },
  ],
};

function show(session = REVIEWER, status: typeof STATUS = STATUS) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok(session),
    'GET /courses': ok([
      {
        courseId: 'zz-synthetic-dev',
        targetLanguage: 'zz-synthetic',
        baseLanguage: 'en',
        version: '1',
      },
    ]),
    'GET /courses/zz-synthetic-dev/status': ok(status),
    'GET /budget': ok(BUDGET),
  });
  renderWith(
    <Guard>
      <Dashboard />
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});

const row = (unitId: string) => screen.getByTestId(`unit-${unitId}`);
async function openMenu(unitId: string, n: number) {
  fireEvent.click(within(row(unitId)).getByRole('button', { name: `More actions for Unit ${n}` }));
  return within(row(unitId)).getByRole('menu');
}

describe('dashboard', () => {
  it('shows each unit’s step and its one next action, from the real status', async () => {
    show();
    const u1 = await screen.findByTestId('unit-u1');
    expect(within(u1).getByText('can-do u1')).toBeTruthy();
    expect(within(u1).getByText('u1 · 6 words and phrases · 2 sentences')).toBeTruthy();
    // Items and sentences in review together: 3 + 2.
    expect(
      within(u1).getByRole('img', {
        name: 'Unit 1: Review text, Words and phrases in review · 5 waiting · Next: review them',
      }),
    ).toBeTruthy();
    // The unit's current step, in words, on its row.
    expect(within(u1).getByTestId('where-u1').textContent).toBe(
      'Words and phrases in review · 5 waitingNext: review them',
    );
    expect(within(u1).getByRole('link', { name: 'Review: Unit 1' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u1/text',
    );
    const u3 = row('u3');
    expect(
      within(u3).getByRole('img', { name: 'Unit 2: Ready, Ready for release · Next: preview' }),
    ).toBeTruthy();
    // Looking at it as a learner comes before its release, for a reviewer too.
    expect(within(u3).getByRole('link', { name: 'Preview: Unit 2' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/preview',
    );
    // Releasing is the maintainer's: a reviewer has no action on a ready unit.
    expect(within(u3).queryByRole('link', { name: /^Release/ })).toBeNull();
  });

  it('keeps every unit’s review screens in its menu', async () => {
    show();
    await screen.findByTestId('unit-u1');
    const menu = await openMenu('u1', 1);
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((l) => [l.getAttribute('aria-label'), l.getAttribute('href')]),
    ).toEqual([
      ['Text review of u1', '/c/zz-synthetic-dev/u/u1/text'],
      ['Audio review of u1', '/c/zz-synthetic-dev/u/u1/audio'],
      ['Spot check of u1', '/c/zz-synthetic-dev/u/u1/spot-check'],
    ]);
  });

  it('says what to do next, with the first unit a reviewer can act on', async () => {
    show();
    const next = await screen.findByTestId('next-up');
    expect(
      within(next).getByRole('heading', { name: 'Finish reviewing Unit 1’s words and phrases' }),
    ).toBeTruthy();
    expect(within(next).getByText('5 of 8 are waiting for you.')).toBeTruthy();
    expect(
      within(next)
        .getByRole('link', { name: 'Review Unit 1’s words and phrases' })
        .getAttribute('href'),
    ).toBe('/c/zz-synthetic-dev/u/u1/text');
    expect(
      screen.getByRole('img', { name: /^Course progress: 0 of 2 units released/ }),
    ).toBeTruthy();
  });

  it('shows no budget to a reviewer, and does not ask for it', async () => {
    const bridge = show();
    await screen.findByTestId('next-up');
    expect(screen.queryByTestId('budget')).toBeNull();
    expect(bridge.calls.some((c) => c.path === '/budget')).toBe(false);
  });

  it('shows the maintainer this month’s spend against each cap', async () => {
    show({ ...REVIEWER, isMaintainer: true });
    const budget = await screen.findByTestId('budget');
    expect(within(budget).getByRole('heading', { name: 'Spend this month' })).toBeTruthy();
    expect(within(budget).getByText('January 2027')).toBeTruthy();
    const caps = within(budget)
      .getAllByTestId('spend-cap')
      .map((c) => c.textContent);
    expect(caps).toEqual([
      'Voice audioCap reached: $5.00 of $5.00',
      'Drafting text$3.62 of $15.00',
    ]);
  });

  it('gives the maintainer Draft in each unit’s menu and the owner actions', async () => {
    markPreviewed('zz-synthetic-dev', 'u3');
    show({ ...REVIEWER, isMaintainer: true });
    await screen.findByTestId('unit-u1');
    for (const [id, n] of [
      ['u1', 1],
      ['u3', 2],
    ] as const) {
      const menu = await openMenu(id, n);
      expect(
        within(menu)
          .getByRole('menuitem', { name: `Draft ${id}` })
          .getAttribute('href'),
      ).toBe(`/owner/c/zz-synthetic-dev/u/${id}/draft`);
      fireEvent.keyDown(menu, { key: 'Escape' });
    }
    expect(
      within(row('u3')).getByRole('link', { name: 'Release: Unit 2' }).getAttribute('href'),
    ).toBe('/owner/c/zz-synthetic-dev/release');
  });

  it('gives a reviewer no Draft or Release link', async () => {
    show();
    await screen.findByTestId('unit-u1');
    const menu = await openMenu('u1', 1);
    expect(within(menu).queryByRole('menuitem', { name: /^Draft / })).toBeNull();
    expect(screen.queryByRole('link', { name: /^(Release|Draft)/ })).toBeNull();
  });

  it('lists units not generated yet from the plan, marked as such, ready to draft', async () => {
    show(
      { ...REVIEWER, isMaintainer: true },
      {
        ...STATUS,
        units: [
          unit('u01', { title: 'I can greet people.', generated: false }),
          unit('u02', { title: 'I can say my name.', generated: false }),
          unit('u05', {
            title: 'I can order food.',
            generated: false,
            sectionApproved: false,
            sectionId: 'a2',
          }),
        ],
      },
    );
    const u01 = await screen.findByTestId('unit-u01');
    expect(within(u01).getByText('I can greet people.')).toBeTruthy();
    expect(within(u01).getByText('u01 · not drafted yet')).toBeTruthy();
    expect(within(u01).queryByText('Section design not approved')).toBeNull();
    expect(within(u01).getByRole('link', { name: 'Draft: Unit 1' }).getAttribute('href')).toBe(
      '/owner/c/zz-synthetic-dev/u/u01/draft?step=items',
    );
    expect(
      within(row('u02')).getByRole('img', {
        name: 'Unit 2: Up next, Not started · Next: draft words and phrases',
      }),
    ).toBeTruthy();
    expect(within(row('u05')).getByTestId('where-u05').textContent).toBe(
      'Not started · design not approved',
    );
    expect(within(row('u05')).getByText('Section design not approved')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Section 2' })).toBeTruthy();
    const next = screen.getByTestId('next-up');
    expect(
      within(next).getByRole('heading', { name: 'Draft Unit 1’s words and phrases' }),
    ).toBeTruthy();
    expect(
      within(next)
        .getByRole('link', { name: 'Draft Unit 1’s words and phrases' })
        .getAttribute('href'),
    ).toBe('/owner/c/zz-synthetic-dev/u/u01/draft?step=items');
  });

  // The case drafted again by mistake (2026-12-27): once a unit's words and phrases are approved,
  // Next up and the unit's row point at its sentences, opening the draft page on that step.
  it('after a unit’s words and phrases are approved, points at drafting its sentences', async () => {
    show(
      { ...REVIEWER, isMaintainer: true },
      {
        ...STATUS,
        units: [
          unit('u01', {
            title: 'I can greet people.',
            counts: {
              items: counts({ approved: 13 }),
              sentences: counts(),
              clips: counts(),
            },
          }),
          unit('u02', { title: 'I can say my name.', generated: false }),
        ],
      },
    );
    const next = await screen.findByTestId('next-up');
    expect(within(next).getByRole('heading', { name: 'Draft Unit 1’s sentences' })).toBeTruthy();
    expect(
      within(next).getByRole('link', { name: 'Draft Unit 1’s sentences' }).getAttribute('href'),
    ).toBe('/owner/c/zz-synthetic-dev/u/u01/draft?step=sentences');
    const u01 = row('u01');
    expect(within(u01).getByTestId('where-u01').textContent).toBe(
      '13 words and phrases approvedNext: draft sentences',
    );
    expect(
      within(u01).getByRole('img', {
        name: 'Unit 1: Draft, 13 words and phrases approved · Next: draft sentences',
      }),
    ).toBeTruthy();
    expect(within(u01).getByRole('link', { name: 'Draft: Unit 1' }).getAttribute('href')).toBe(
      '/owner/c/zz-synthetic-dev/u/u01/draft?step=sentences',
    );
  });
});

describe('owner links', () => {
  const maintainer = { ...REVIEWER, isMaintainer: true };
  it('are shown to the maintainer only, and only where the owner screens are in the build', () => {
    expect(ownerLinksShown(maintainer, { ownerScreens: true })).toBe(true);
    expect(ownerLinksShown(REVIEWER, { ownerScreens: true })).toBe(false);
    // A hosted build leaves the owner screens out (research D3).
    expect(ownerLinksShown(maintainer, {})).toBe(false);
    expect(ownerLinksShown(undefined, { ownerScreens: true })).toBe(false);
  });
});
