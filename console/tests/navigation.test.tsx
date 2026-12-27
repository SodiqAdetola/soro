// The main navigation (spec 002 T034; contracts/console-ui.md "Routes"): everyone gets the
// dashboard and problem reports; the maintainer also gets Design approvals (`/owner/design`).
import { screen, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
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
  useRouter: () => ({ push: jest.fn() }),
}));

async function nav(session = REVIEWER) {
  withConsoleToken();
  const bridge = fakeBridge({ 'GET /config': CONFIG, 'GET /session': ok(session) });
  renderWith(
    <Guard>
      <Shell>
        <p>page</p>
      </Shell>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  await screen.findByText('page');
  return screen.getByRole('navigation', { name: 'Main' });
}

beforeEach(() => window.sessionStorage.clear());

describe('navigation', () => {
  it('gives the maintainer Design approvals beside the dashboard and reports', async () => {
    const n = await nav({ ...REVIEWER, isMaintainer: true });
    expect(
      within(n)
        .getAllByRole('link')
        .map((l) => [l.textContent, l.getAttribute('href')]),
    ).toEqual([
      ['Dashboard', '/'],
      ['Problem reports', '/reports'],
      ['Design approvals', '/owner/design'],
    ]);
  });

  it('gives a reviewer no owner link', async () => {
    const n = await nav();
    expect(within(n).queryByRole('link', { name: 'Design approvals' })).toBeNull();
  });
});
