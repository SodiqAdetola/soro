// Spec 002 T061 (US3; FR-010, FR-011): the dashboard's units table and, for the maintainer, the
// budget panel.
import { screen, within } from '@testing-library/react';
import Dashboard from '../app/index.tsx';
import { Guard } from '../src/auth/Guard.tsx';
import type { UnitStatus } from '../src/gateway/types.ts';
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

function show(session = REVIEWER) {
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
    'GET /courses/zz-synthetic-dev/status': ok(STATUS),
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

beforeEach(() => window.sessionStorage.clear());

describe('dashboard', () => {
  it('lists each unit with its counts, spot check and readiness, linking to its review', async () => {
    show();
    const table = await screen.findByRole('table', { name: 'Units of zz-synthetic-dev' });
    const u1 = within(table).getByTestId('unit-u1');
    const cells = within(u1)
      .getAllByRole('cell')
      .map((c) => c.textContent);
    // In review, changes requested, drafted, approved, voiced, released (items and sentences).
    expect(cells.slice(0, 6)).toEqual(['5', '1', '2', '0', '0', '0']);
    expect(within(u1).getByText('Not checked')).toBeTruthy();
    expect(within(u1).getByText('Not ready')).toBeTruthy();
    expect(within(u1).getByRole('link', { name: 'Text review of u1' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u1/text',
    );
    expect(within(u1).getByRole('link', { name: 'Audio review of u1' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u1/audio',
    );
    const u3 = within(table).getByTestId('unit-u3');
    expect(within(u3).getByText('Covers it (checked 2026-12-21)')).toBeTruthy();
    expect(within(u3).getByText('Ready')).toBeTruthy();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toContain('Clips in review');
  });

  it('shows no budget to a reviewer, and does not ask for it', async () => {
    const bridge = show();
    await screen.findByRole('table');
    expect(screen.queryByTestId('budget')).toBeNull();
    expect(bridge.calls.some((c) => c.path === '/budget')).toBe(false);
  });

  it('shows the maintainer this month’s spend against each cap', async () => {
    show({ ...REVIEWER, isMaintainer: true });
    const budget = await screen.findByTestId('budget');
    expect(within(budget).getByText('Spend this month (2027-01)')).toBeTruthy();
    expect(
      within(budget).getByText('tts.synthesize: the $5.00 cap is reached ($5.00 spent)'),
    ).toBeTruthy();
    expect(
      within(budget).getByText(
        'draft.item, draft.sentence, draft.alternatives: $3.62 of $15.00 spent, $11.38 left',
      ),
    ).toBeTruthy();
  });
});
