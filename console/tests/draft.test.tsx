// Spec 002 T065 (FR-012 to FR-014; SC-006), written first: the run screen shows what will be
// produced, the estimate, the cap and what is left, and starts only after an explicit
// confirmation; there is no "don't ask again", every run needs a new estimate and confirmation,
// and an estimate that does not fit offers no Start button.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { DraftRun } from '../src/owner/draft/DraftRun.tsx';
import { OwnerProvider } from '../src/owner/context.tsx';
import {
  CONFIG,
  fakeAuthClient,
  fakeBridge,
  ok,
  refused,
  renderWith,
  REVIEWER,
  withConsoleToken,
  type BridgeCall,
} from './helpers.tsx';

const ESTIMATE = {
  estimateId: 'est-1',
  operation: 'draft.sentence',
  courseId: 'zz-synthetic-dev',
  unitId: 'u2',
  produces: { kinds: ['sentence'], count: 5 },
  calls: 1,
  estimateUsd: 0.123456,
  cap: {
    tasks: ['draft.item', 'draft.sentence', 'draft.alternatives'],
    limitUsd: 15,
    spentUsd: 3.5,
    leftUsd: 11.5,
  },
  fits: true,
  expiresAt: '2026-12-27T12:10:00.000Z',
};
const JOB = {
  jobId: 'job-1',
  operation: 'draft.sentence',
  state: 'succeeded',
  startedAt: '2026-12-27T12:00:00Z',
  progress: { done: 3, total: 3 },
  actualUsd: 0.05,
  outcome: { ok: true, errors: [] },
  result: { produced: 12, checked: 12, assigned: 12 },
};

function show(
  routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {},
  hasAudio = true,
) {
  withConsoleToken();
  let estimates = 0;
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    'POST /estimates': () => ok({ ...ESTIMATE, estimateId: `est-${++estimates}` }),
    'POST /jobs': ok({ ...JOB, state: 'running' }),
    'GET /jobs/job-1': ok(JOB),
    ...routes,
  });
  renderWith(
    <Guard>
      <OwnerProvider>
        <DraftRun courseId="zz-synthetic-dev" unitId="u2" hasAudio={hasAudio} pollMs={5} />
      </OwnerProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[], p: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === p).map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('draft and voice', () => {
  it('estimates first, then shows what it produces, the estimate, the cap and what is left', async () => {
    const bridge = show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start this run?' });
    expect(within(dialog).getByText('It will produce up to 5: sentence')).toBeTruthy();
    expect(within(dialog).getByText('Estimated cost, at most: $0.12')).toBeTruthy();
    expect(
      within(dialog).getByText(
        'Cap draft.item, draft.sentence, draft.alternatives: $15.00, spent $3.50, $11.50 left',
      ),
    ).toBeTruthy();
    expect(within(dialog).queryByText(/don.t ask again/i)).toBeNull();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(posts(bridge.calls, '/estimates')).toEqual([
      { operation: 'draft.sentence', courseId: 'zz-synthetic-dev', unitId: 'u2' },
    ]);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
  });

  it('starts only on the explicit confirmation, with that estimate, then shows the outcome and actual cost', async () => {
    const bridge = show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Spend up to $0.12 and start',
      }),
    );
    expect(
      await screen.findByText(
        'Done: 12 items drafted, checked and put in your review queue (12 assigned). Actual cost: $0.05.',
      ),
    ).toBeTruthy();
    expect(posts(bridge.calls, '/jobs')).toEqual([{ estimateId: 'est-1', confirmed: true }]);
  });

  it('a run that put nothing in review says what happened and what it cost, never “Done”', async () => {
    show({
      'GET /jobs/job-1': ok({
        ...JOB,
        state: 'failed',
        actualUsd: 0.066393,
        outcome: { ok: false, errors: [{ code: 'RUN_RECORD_MISSING' }] },
        result: { produced: 0, checked: 0, assigned: 0 },
      }),
    });
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Spend up to $0.12 and start',
      }),
    );
    const status = await screen.findByTestId('job-status');
    await waitFor(() => expect(status.textContent).toMatch(/its record wasn’t found/));
    expect(status.textContent).toMatch(/\$0\.07/);
    expect(status.textContent).not.toMatch(/Done/);
  });

  it('with an earlier draft not reviewed yet, starts only once replacing it is confirmed', async () => {
    const bridge = show({
      'POST /estimates': ok({
        ...ESTIMATE,
        estimateId: 'est-1',
        unreviewedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', undecided: 74 },
      }),
    });
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('unreviewed-draft').textContent).toMatch(
      /draft from 2026-12-27 20:04 UTC with 74 items not reviewed yet/,
    );
    const startButton = within(dialog).getByRole('button', { name: 'Spend up to $0.12 and start' });
    expect(startButton.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(startButton);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
    fireEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Draft again and replace the earlier draft' }),
    );
    fireEvent.click(startButton);
    await screen.findByText(/^Done:/);
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true, replaceUnreviewed: true },
    ]);
  });

  it('every run needs a new estimate and confirmation', async () => {
    const bridge = show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    for (let run = 1; run <= 2; run++) {
      fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
      fireEvent.click(
        within(await screen.findByRole('dialog')).getByRole('button', {
          name: 'Spend up to $0.12 and start',
        }),
      );
      await screen.findByText(/^Done:/);
    }
    expect(posts(bridge.calls, '/estimates')).toHaveLength(2);
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true },
      { estimateId: 'est-2', confirmed: true },
    ]);
  });

  it('cancelling sends nothing; the estimate is not reused', async () => {
    const bridge = show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
  });

  it('an estimate that does not fit offers no Start button', async () => {
    show({
      'POST /estimates': ok({ ...ESTIMATE, fits: false, cap: { ...ESTIMATE.cap, leftUsd: 0.01 } }),
    });
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('This does not fit under the cap, so it can’t start.'),
    ).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /start/i })).toBeNull();
  });

  it('a refused start (for example the estimate went stale) is said, and nothing shows as running', async () => {
    show({ 'POST /jobs': refused(409, 'ESTIMATE_STALE') });
    fireEvent.click(await screen.findByRole('radio', { name: 'Draft sentences for the unit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: 'Spend up to $0.12 and start',
      }),
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/^Running/)).toBeNull();
  });

  it('voicing is not offered for a language with no text-to-speech voice', async () => {
    show({}, false);
    await screen.findByRole('radio', { name: 'Draft sentences for the unit' });
    expect(screen.queryByRole('radio', { name: /^Voice/ })).toBeNull();
    expect(
      screen.getByText('This language has no text-to-speech voice, so nothing can be voiced.'),
    ).toBeTruthy();
  });

  it('voice requested takes asks for a synthesis estimate with redoRequested', async () => {
    const bridge = show();
    fireEvent.click(
      await screen.findByRole('radio', { name: 'Voice the takes a reviewer asked to redo' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Estimate the cost' }));
    await screen.findByRole('dialog');
    expect(posts(bridge.calls, '/estimates')).toEqual([
      { operation: 'synthesize', courseId: 'zz-synthetic-dev', unitId: 'u2', redoRequested: true },
    ]);
  });
});
