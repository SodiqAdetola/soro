// The main navigation (spec 002 T034; contracts/console-ui.md "Routes"; docs/design/console):
// everyone gets the dashboard, the review screens (opening the first unit with something waiting,
// with its count) and problem reports; the maintainer also gets Design approvals and Release.
import { screen, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { ConsoleDataProvider } from '../src/data/ConsoleData.tsx';
import type { UnitStatus } from '../src/gateway/types.ts';
import { Shell } from '../src/ui/Shell.tsx';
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
  usePathname: () => '/',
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
const unit = (unitId: string, o: Partial<UnitStatus['counts']> = {}): UnitStatus => ({
  unitId,
  title: `can-do ${unitId}`,
  sectionId: 'a1',
  sectionApproved: true,
  counts: { items: counts(), sentences: counts(), clips: counts(), ...o },
  spotCheck: { coversCurrentScope: false },
  released: {},
  ready: false,
  generated: true,
});

async function nav(session = REVIEWER) {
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
    'GET /courses/zz-synthetic-dev/status': ok({
      courseId: 'zz-synthetic-dev',
      languageCode: 'zz-synthetic',
      units: [
        unit('u1', { items: counts({ approved: 3 }), sentences: counts({ approved: 1 }) }),
        unit('u2', { items: counts({ inReview: 2 }), sentences: counts({ inReview: 1 }) }),
        unit('u3', {
          items: counts({ approved: 2 }),
          sentences: counts({ approved: 1 }),
          clips: counts({ inReview: 4 }),
        }),
      ],
    }),
  });
  renderWith(
    <Guard>
      <ConsoleDataProvider>
        <Shell>
          <p>page</p>
        </Shell>
      </ConsoleDataProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  await screen.findByText('page');
  const n = screen.getByRole('navigation', { name: 'Console' });
  await within(n).findByRole('link', { name: /^Text review/ });
  return n;
}

beforeEach(() => window.sessionStorage.clear());

describe('navigation', () => {
  it('leads to the first unit with something waiting, with the counts, and marks the page', async () => {
    const n = await nav();
    expect(
      within(n)
        .getAllByRole('link')
        .map((l) => [l.textContent, l.getAttribute('href')]),
    ).toEqual([
      ['Dashboard', '/'],
      ['Text review3', '/c/zz-synthetic-dev/u/u2/text'],
      ['Audio review4', '/c/zz-synthetic-dev/u/u3/audio'],
      ['Spot checks', '/c/zz-synthetic-dev/u/u1/spot-check'],
      ['Problem reports', '/reports'],
    ]);
    expect(within(n).getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(within(n).getByText('rev-zz-01')).toBeTruthy();
  });

  it('gives the maintainer Design approvals and Release', async () => {
    const n = await nav({ ...REVIEWER, isMaintainer: true });
    const links = within(n)
      .getAllByRole('link')
      .map((l) => [l.textContent, l.getAttribute('href')]);
    expect(links.slice(-2)).toEqual([
      ['Design approvals', '/owner/design'],
      ['Release', '/owner/c/zz-synthetic-dev/release'],
    ]);
  });

  it('gives a reviewer no owner link', async () => {
    const n = await nav();
    expect(within(n).queryByRole('link', { name: 'Design approvals' })).toBeNull();
    expect(within(n).queryByRole('link', { name: 'Release' })).toBeNull();
  });
});
