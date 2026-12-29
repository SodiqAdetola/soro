// Spec 002 T075 (US5; FR-025, FR-026): the spot-check screen shows the covered content, marks what
// was added or corrected since, and records the result as the signed-in reviewer.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { SpotCheck } from '../src/review/spot-check/SpotCheck.tsx';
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

const STATUS = {
  unitId: 'u3',
  scope: { learningItemIds: ['li.wH'], sentenceIds: ['s.p5'], audioItemIds: ['zz.aH'] },
  last: {
    unitId: 'u3',
    reviewerId: 'rev-zz-02',
    at: '2026-12-21T12:00:00Z',
    learningItemIds: ['li.wH'],
    sentenceIds: [],
    audioItemIds: ['zz.aH'],
    result: 'passed',
    sameAsApprover: false,
  },
  addedSince: ['s.p5'],
  correctedSince: ['li.wH'],
  sameAsApprover: true,
  content: {
    learningItems: [{ learningItemId: 'li.wH', forms: ['כּפּ'], meaning: 'test word H' }],
    sentences: [{ sentenceId: 's.p5', text: 'כּפּ בָּכ', translation: 'test phrase H' }],
    clips: [{ itemId: 'zz.aH', version: 1, text: 'כּפּ' }],
  },
};
const PATH = '/courses/zz-synthetic-dev/units/u3/spot-check';

const zero = { drafted: 0, inReview: 0, changesRequested: 0, approved: 0, voiced: 0, released: 0 };
/** u3 just spot-checked, so ready; u1 released. */
const unitStatus = (unitId: string, ready: boolean) => ({
  unitId,
  title: `can-do ${unitId}`,
  sectionId: 's1',
  sectionApproved: true,
  counts: {
    items: ready ? { ...zero, voiced: 1 } : { ...zero, released: 1 },
    sentences: ready ? { ...zero, voiced: 1 } : { ...zero, released: 1 },
    clips: { ...zero, approved: 1 },
  },
  spotCheck: { coversCurrentScope: true },
  released: ready ? {} : { packVersion: 1 },
  ready,
  generated: true,
});

function show() {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok(REVIEWER),
    [`GET ${PATH}`]: ok(STATUS),
    [`POST ${PATH}`]: ok({ ...STATUS.last, at: '2026-12-27T12:00:00Z', reviewerId: 'rev-zz-01' }),
    'GET /courses/zz-synthetic-dev/status': ok({
      courseId: 'zz-synthetic-dev',
      languageCode: 'zz-synthetic',
      units: [unitStatus('u1', false), unitStatus('u3', true)],
    }),
  });
  renderWith(
    <Guard>
      <SpotCheck courseId="zz-synthetic-dev" unitId="u3" />
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[]) =>
  calls.filter((c) => c.method === 'POST' && c.path === PATH).map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('spot-check screen', () => {
  it('shows the covered content as stored, marking what was added and corrected since', async () => {
    show();
    expect(await screen.findByText('Last checked 2026-12-21 by rev-zz-02: Passed')).toBeTruthy();
    expect(
      within(screen.getByTestId('spot-li.wH')).getByText('Corrected since the last check'),
    ).toBeTruthy();
    expect(
      within(screen.getByTestId('spot-s.p5')).getByText('Added since the last check'),
    ).toBeTruthy();
    expect(within(screen.getByTestId('spot-li.wH')).getByText('כּפּ: test word H')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Play the clip for כּפּ' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toMatch(/You approved some of this content/);
  });

  it('records the result and note; no reviewer is sent (the bridge uses the session’s)', async () => {
    const bridge = show();
    const record = await screen.findByRole('button', { name: 'Record the spot check' });
    expect(record.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Problems found and fixed' }));
    fireEvent.change(screen.getByLabelText('Note (optional, no personal details)'), {
      target: { value: 'one clip redone' },
    });
    fireEvent.click(record);
    await waitFor(() =>
      expect(posts(bridge.calls)).toEqual([{ result: 'problemsFixed', note: 'one clip redone' }]),
    );
    expect(await screen.findByText('Spot check recorded for u3')).toBeTruthy();
    // The step's completion state: the preview comes next, and a reviewer may do it.
    const done = await screen.findByTestId('step-done');
    expect(await within(done).findByText('Spot check recorded for Unit 2')).toBeTruthy();
    expect(
      within(done).getByRole('link', { name: 'Preview Unit 2 as a learner' }).getAttribute('href'),
    ).toBe('/c/zz-synthetic-dev/preview');
    expect(within(done).getByRole('link', { name: 'Back to the dashboard' })).toBeTruthy();
  });
});
