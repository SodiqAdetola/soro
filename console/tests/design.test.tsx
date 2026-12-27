// Spec 002 T085 (US7; FR-030): the design screen shows each part's state in words, what changed
// since its approval, and approves as it stands, showing the command's refusal as it is.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { OwnerProvider } from '../src/owner/context.tsx';
import { Design } from '../src/owner/design/Design.tsx';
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

const view = (o: Record<string, unknown>) => ({
  hash: 'h',
  approvals: [],
  approvedAsItStands: false,
  content: {},
  ...o,
});
const SPINE = [
  view({
    kind: 'spineSection',
    id: 'zzsp.a1',
    approvedAsItStands: true,
    approvals: [{ contentHash: 'h', approvedBy: 'rev-owner', approvedAt: '2026-12-20' }],
  }),
  view({
    kind: 'spineSection',
    id: 'zzsp.a2',
    changedSince: [
      { path: 'units[0].canDo', before: 'Can greet.', after: 'Can greet a neighbour.' },
    ],
    approvals: [{ contentHash: 'old', approvedBy: 'rev-owner', approvedAt: '2026-12-20' }],
  }),
  view({ kind: 'spineSettings', id: 'settings' }),
];
const PLAN = [view({ kind: 'planSection', id: 's1' }), view({ kind: 'names', id: 'names' })];

function show(routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {}) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    'GET /design/spine': ok(SPINE),
    'GET /design/plans/zz-from-en-test': ok(PLAN),
    'POST /design/approve': ok({ file: 'x' }),
    ...routes,
  });
  renderWith(
    <Guard>
      <OwnerProvider>
        <Design courseIds={['zz-from-en-test']} />
      </OwnerProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[]) =>
  calls.filter((c) => c.method === 'POST' && c.path === '/design/approve').map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('design screen', () => {
  it('says whether each part is approved as it stands, changed since (and what), or never approved', async () => {
    show();
    const a1 = await screen.findByRole('region', { name: 'Spine section zzsp.a1' });
    expect(within(a1).getByText('Approved as it stands')).toBeTruthy();
    expect(within(a1).queryByRole('button')).toBeNull();
    const a2 = screen.getByRole('region', { name: 'Spine section zzsp.a2' });
    expect(within(a2).getByText('Changed since it was approved')).toBeTruthy();
    expect(
      within(a2).getByText('units[0].canDo: Can greet. → Can greet a neighbour.'),
    ).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Spine settings' })).getByText('Never approved'),
    ).toBeTruthy();
    expect(await screen.findByRole('region', { name: 'Personal names list' })).toBeTruthy();
  });

  it('approves a part as it stands, naming it; settings and names send no id', async () => {
    const bridge = show();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve Spine section zzsp.a2 as it stands' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve Spine settings as it stands' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve Personal names list as it stands' }),
    );
    await waitFor(() =>
      expect(posts(bridge.calls)).toEqual([
        { kind: 'spineSection', id: 'zzsp.a2' },
        { kind: 'spineSettings' },
        { kind: 'names', courseId: 'zz-from-en-test' },
      ]),
    );
  });

  it('shows the command’s refusal as it is', async () => {
    show({
      'POST /design/approve': {
        outcome: { ok: false, errors: [{ code: 'SPINE_NOT_APPROVED' }], warnings: [] },
      },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve Plan section s1 as it stands' }),
    );
    expect(await screen.findByText('Not approved: SPINE_NOT_APPROVED')).toBeTruthy();
  });
});
