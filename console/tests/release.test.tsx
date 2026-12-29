// Spec 002 T093 (US9; FR-033, FR-034): the release screen shows the plan, the refused units with
// their issues, and publishes only after its own confirmation, every time.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { OwnerProvider } from '../src/owner/context.tsx';
import { Release } from '../src/owner/release/Release.tsx';
import {
  CONFIG,
  fakeAuthClient,
  fakeBridge,
  ok,
  renderWith,
  REVIEWER,
  withConsoleToken,
  type BridgeCall,
} from './helpers.tsx';

const PLAN = {
  buildId: 'build-1',
  expiresAt: '2026-12-27T12:30:00.000Z',
  packs: [
    {
      packId: 'zz-synthetic-dev.u3.l5',
      unitId: 'u3',
      fromVersion: 1,
      toVersion: 2,
      items: 9,
      clips: 3,
    },
  ],
  refused: [],
};

const zero = { drafted: 0, inReview: 0, changesRequested: 0, approved: 0, voiced: 0, released: 0 };
const unitStatus = (unitId: string, ready: boolean) => ({
  unitId,
  title: `can-do ${unitId}`,
  sectionId: 's1',
  sectionApproved: true,
  counts: {
    items: ready ? { ...zero, voiced: 3 } : zero,
    sentences: ready ? { ...zero, voiced: 2 } : zero,
    clips: ready ? { ...zero, approved: 5 } : zero,
  },
  spotCheck: { coversCurrentScope: ready },
  released: {},
  ready,
  generated: true,
});

function show(routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {}) {
  withConsoleToken();
  let builds = 0;
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    'GET /courses/zz-synthetic-dev/status': ok({
      courseId: 'zz-synthetic-dev',
      languageCode: 'zz-synthetic',
      units: [unitStatus('u3', true), unitStatus('u1', false)],
    }),
    'POST /releases/build': () => ok({ ...PLAN, buildId: `build-${++builds}` }),
    'POST /releases/publish': ok({ published: 1 }),
    ...routes,
  });
  renderWith(
    <Guard>
      <OwnerProvider>
        <Release courseId="zz-synthetic-dev" />
      </OwnerProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[], p: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === p).map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('release screen', () => {
  it('lists the ready units and, after a build, what will be released', async () => {
    show();
    expect(await screen.findByText('Ready units: u3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Build and check' }));
    const plan = await screen.findByRole('region', { name: 'What will be released' });
    expect(
      within(plan).getByText('zz-synthetic-dev.u3.l5: version 1 → 2, 9 items, 3 clips'),
    ).toBeTruthy();
  });

  it('publishes only after the confirmation, with that build; each publish needs a new build', async () => {
    const bridge = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Build and check' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = screen.getByRole('dialog', { name: 'Publish this release?' });
    expect(posts(bridge.calls, '/releases/publish')).toEqual([]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish 1 pack' }));
    await waitFor(() =>
      expect(posts(bridge.calls, '/releases/publish')).toEqual([
        { buildId: 'build-1', confirmed: true },
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    // The step's completion state, with the next step.
    const done = await screen.findByTestId('step-done');
    expect(within(done).getByText('Released: 1 pack published')).toBeTruthy();
    expect(within(done).getByRole('link', { name: 'Back to the dashboard' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Build and check' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish 1 pack' }),
    );
    await waitFor(() =>
      expect(posts(bridge.calls, '/releases/publish')).toEqual([
        { buildId: 'build-1', confirmed: true },
        { buildId: 'build-2', confirmed: true },
      ]),
    );
  });

  it('a refused build shows the refused units and their issues, and offers no Publish', async () => {
    show({
      'POST /releases/build': {
        outcome: {
          ok: false,
          data: {
            packs: [],
            refused: [
              {
                unitId: 'u2',
                issues: [{ code: 'SPOT_CHECK_STALE', message: 'not checked: li.wG' }],
              },
            ],
          },
          errors: [{ code: 'SPOT_CHECK_STALE', unitId: 'u2' }],
          warnings: [],
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Build and check' }));
    const refused = await screen.findByRole('group', { name: 'Not released: unit u2' });
    expect(within(refused).getByText('SPOT_CHECK_STALE: not checked: li.wG')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(
      /nothing can be published: SPOT_CHECK_STALE/,
    );
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });
});
