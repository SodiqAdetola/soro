// Spec 002 T078 (FR-027, FR-028, FR-028a), written first: the reports screen shows each group's
// count, reasons and typed answers, and nothing identifying; accept-answer pre-fills the typed
// answer and lets the reviewer add marks; its checks show on the same screen; Approve is offered
// only when no check failed or errored; with a failed check the answer is queued and the reports
// stay open; withdraw and dismiss need a reason or note.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import { Reports } from '../src/review/reports/Reports.tsx';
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

const R1 = '3f0c9a52-6d1e-4b7a-9c2e-0a1b2c3d4e5f';
const R2 = '9b1d2e3f-4a5b-4c6d-8e7f-a1b2c3d4e5f6';
const GROUPS = [
  {
    exerciseId: 'l1.e03',
    languageCode: 'zz-synthetic',
    courseId: 'zz-synthetic-dev',
    lessonId: 'l1',
    reportIds: [R1, R2],
    reasons: { correctRejected: 1, other: 1 },
    answers: [{ typedAnswer: 'בכ', reason: 'correctRejected' }],
    itemIds: ['en.wA', 'zz.wA'],
    exercise: {
      type: 'typeTranslation',
      direction: 'baseToTarget',
      prompt: ['test word A'],
      expected: ['בָּכ'],
    },
  },
];
const accepted = (verdict: string) =>
  ok({
    itemId: 'zz-synthetic-dev.acc.li.wA.baseToTarget.1234abcd',
    version: 1,
    exerciseId: 'l1.e03',
    reportIds: [R1, R2],
    status: 'in_review',
    validation: {
      score: verdict === 'fail' ? 0.2 : 1,
      verdict: verdict === 'fail' ? 'review' : 'approve',
      checks: [{ checkId: 'script', verdict, score: verdict === 'fail' ? 0 : 1 }],
    },
  });

function show(
  maintainer = true,
  routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {},
) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: maintainer }),
    'GET /reports': ok(GROUPS),
    'POST /reports/accept-answer': accepted('pass'),
    'POST /decisions': ok({ item: {}, decision: 'approve' }),
    'POST /reports/resolve': ok({ resolved: 2 }),
    'POST /content/withdraw': ok({ itemId: 'zz.wA', withdrawn: true }),
    ...routes,
  });
  renderWith(
    <Guard>
      <Reports />
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[], p: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === p).map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('reports screen', () => {
  it('shows the count, reasons and typed answers, and nothing identifying', async () => {
    show(false);
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    expect(within(group).getByText('2 reports')).toBeTruthy();
    expect(within(group).getByText('A correct answer was marked wrong: 1')).toBeTruthy();
    expect(within(group).getByText('Something else: 1')).toBeTruthy();
    expect(within(group).getByText('בכ')).toBeTruthy();
    expect(within(group).getByText('Expected: בָּכ')).toBeTruthy();
    expect(group.textContent).not.toMatch(/user|device|@|3f0c9a52/);
  });

  it('a reviewer who is not the maintainer can dismiss but not accept, correct or withdraw', async () => {
    show(false);
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    expect(within(group).getByRole('button', { name: 'Dismiss' })).toBeTruthy();
    expect(within(group).queryByRole('button', { name: 'Accept an answer' })).toBeNull();
    expect(within(group).queryByRole('button', { name: 'Withdraw an item' })).toBeNull();
  });

  it('accept-answer pre-fills the typed answer, lets the reviewer add marks, and shows the checks', async () => {
    const bridge = show();
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    fireEvent.click(within(group).getByRole('button', { name: 'Accept an answer' }));
    const field = within(group).getByLabelText(
      'Answer to accept (add the marks it should have)',
    ) as HTMLTextAreaElement;
    expect(field.value).toBe('בכ');
    fireEvent.change(field, { target: { value: 'בָּכָ' } });
    fireEvent.click(within(group).getByRole('button', { name: 'Submit and check' }));
    expect(await within(group).findByText(/^Checks on zz-synthetic-dev\.acc/)).toBeTruthy();
    expect(posts(bridge.calls, '/reports/accept-answer')).toEqual([
      { courseId: 'zz-synthetic-dev', exerciseId: 'l1.e03', reportIds: [R1, R2], answer: 'בָּכָ' },
    ]);
    fireEvent.click(within(group).getByRole('button', { name: 'Approve the answer' }));
    await waitFor(() =>
      expect(posts(bridge.calls, '/decisions')).toEqual([
        {
          courseId: 'zz-synthetic-dev',
          target: { item: 'zz-synthetic-dev.acc.li.wA.baseToTarget.1234abcd' },
          version: 1,
          pass: 'text',
          decision: 'approve',
        },
      ]),
    );
    expect(await screen.findByText('Answer approved; its reports are resolved.')).toBeTruthy();
  });

  it('with a failed check there is no Approve: the answer is queued and the reports stay open', async () => {
    const bridge = show(true, { 'POST /reports/accept-answer': accepted('fail') });
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    fireEvent.click(within(group).getByRole('button', { name: 'Accept an answer' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Submit and check' }));
    expect(
      await within(group).findByText(
        'A check failed, so the answer is in the review queue and the reports stay open until it is approved.',
      ),
    ).toBeTruthy();
    expect(within(group).queryByRole('button', { name: 'Approve the answer' })).toBeNull();
    expect(posts(bridge.calls, '/decisions')).toEqual([]);
    expect(posts(bridge.calls, '/reports/resolve')).toEqual([]);
  });

  it('dismiss needs a note', async () => {
    const bridge = show(false);
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    fireEvent.click(within(group).getByRole('button', { name: 'Dismiss' }));
    const dialog = screen.getByRole('dialog', { name: 'Dismiss the reports on l1.e03' });
    expect(
      within(dialog).getByRole('button', { name: 'Dismiss' }).getAttribute('aria-disabled'),
    ).toBe('true');
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), {
      target: { value: 'the answer was wrong' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(posts(bridge.calls, '/reports/resolve')).toEqual([
        {
          exerciseId: 'l1.e03',
          reportIds: [R1, R2],
          resolution: 'noAction',
          note: 'the answer was wrong',
        },
      ]),
    );
  });

  it('withdraw needs a reason, and resolves the reports with it', async () => {
    const bridge = show();
    const group = await screen.findByRole('region', { name: 'Exercise l1.e03' });
    fireEvent.click(within(group).getByRole('button', { name: 'Withdraw an item' }));
    const dialog = screen.getByRole('dialog', { name: 'Withdraw an item of l1.e03' });
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(save.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), {
      target: { value: 'unsafe' },
    });
    fireEvent.click(save);
    await waitFor(() =>
      expect(posts(bridge.calls, '/content/withdraw')).toEqual([
        { itemId: 'en.wA', reason: 'unsafe', exerciseId: 'l1.e03', reportIds: [R1, R2] },
      ]),
    );
  });

  it('no open reports says so', async () => {
    show(false, { 'GET /reports': ok([]) });
    expect(await screen.findByText('No open problem reports in your languages.')).toBeTruthy();
  });
});
