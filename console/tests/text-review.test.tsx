// Spec 002 T041, T046 (US1; FR-015 to FR-019; contracts/console-ui.md): the text review screen.
// Every part with its checks side by side; j/k, a, e, r, Mod+Enter and Esc, inactive while typing;
// reject needs a reason; focus moves to the next undecided entry; a partial failure lists decided
// and undecided parts; a decision made elsewhere first is said and the entry refreshed; target text
// is rendered exactly as stored, with its lang and direction.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import type { TextReviewEntry } from '../src/gateway/types.ts';
import { TextReview } from '../src/review/text/TextReview.tsx';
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

const marked = 'בָּכ'; // as stored: NFC, fully marked

const check = (checkId: string, verdict = 'pass') => ({
  checkId,
  verdict,
  score: verdict === 'pass' ? 1 : 0,
});
const part = (over: Partial<TextReviewEntry['parts'][number]>) => ({
  role: 'form' as const,
  itemId: 'zz.wA',
  version: 1,
  text: marked,
  languageCode: 'zz-synthetic',
  writingDirection: 'rtl' as const,
  lang: 'und',
  status: 'in_review',
  validation: { score: 1, verdict: 'approve', checks: [check('nfc'), check('marks')] },
  ...over,
});
const entry = (id: string, over: Partial<TextReviewEntry> = {}): TextReviewEntry => ({
  kind: 'learningItem',
  id,
  unitId: 'u1',
  languageCode: 'zz-synthetic',
  parts: [
    part({ itemId: `zz.${id}` }),
    part({
      role: 'meaning',
      itemId: `en.${id}`,
      text: `test word ${id}`,
      languageCode: 'en',
      writingDirection: 'ltr',
      lang: 'en',
    }),
  ],
  validation: { score: 1, verdict: 'approve', failedChecks: [] },
  allPartsInReview: true,
  ...over,
});

const ENTRIES = [
  entry('li.wA'),
  entry('s.p1', {
    kind: 'sentence',
    parts: [
      part({ role: 'sentence', itemId: 'zz.p1' }),
      part({
        role: 'translation',
        itemId: 'en.p1',
        text: 'test phrase',
        languageCode: 'en',
        writingDirection: 'ltr',
        lang: 'en',
      }),
      part({
        role: 'acceptedAnswer',
        direction: 'targetToBase',
        itemId: 'en.p1b',
        text: 'test phrase too',
        languageCode: 'en',
        writingDirection: 'ltr',
        lang: 'en',
        validation: { score: 0.4, verdict: 'review', checks: [check('spelling', 'fail')] },
      }),
      part({ role: 'tile', direction: 'baseToTarget', itemId: 'zz.wB' }),
    ],
    validation: { score: 0.4, verdict: 'review', failedChecks: ['spelling'] },
  }),
  entry('li.wB'),
];

const LIST = `GET /courses/zz-synthetic-dev/units/u1/review`;

function setup(
  routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {},
  session = REVIEWER,
  /** Undo is tested on its own; elsewhere a decision is sent at once. */
  undoMs = 0,
) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok(session),
    [LIST]: ok(ENTRIES),
    'POST /decisions': ok({ pass: 'text', decision: 'approve', decided: [], undecided: [] }),
    ...routes,
  });
  renderWith(
    <Guard>
      <TextReview courseId="zz-synthetic-dev" unitId="u1" undoMs={undoMs} />
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}

const key = (
  k: string,
  opts: Partial<KeyboardEventInit> = {},
  target: Element | Document = document.body,
) =>
  act(() => {
    fireEvent.keyDown(target, { key: k, ...opts });
  });
const decisions = (calls: BridgeCall[]) =>
  calls.filter((c) => c.path === '/decisions').map((c) => c.body);
const current = () => screen.getByRole('region', { name: /^(Learning item|Sentence) / });

beforeEach(() => {
  window.sessionStorage.clear();
});

describe('text review screen', () => {
  it('shows every part of an entry with its checks, target text as stored with lang and direction', async () => {
    setup();
    const region = await screen.findByRole('region', { name: 'Learning item li.wA' });
    const form = within(region).getByText(marked);
    expect(form.textContent).toBe(marked);
    expect(form.getAttribute('lang')).toBe('und');
    expect(form.getAttribute('dir')).toBe('rtl');
    expect(within(region).getByText('test word li.wA').getAttribute('dir')).toBe('ltr');
    // The checks once, as one line; the list opens on request, each check once, in plain words.
    expect(within(region).getByTestId('checks-summary').textContent).toBe('All 2 checks passed');
    expect(within(region).queryByText('Marks and spelling are valid')).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Show checks' }));
    expect(within(region).getAllByText('Marks and spelling are valid')).toHaveLength(1);
    // Internal IDs only under Details.
    expect(within(region).queryByText(/zz\.li\.wA/)).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Details' }));
    expect(within(region).getByText('zz.li.wA · version 1')).toBeTruthy();
    expect(within(region).getAllByText('Checks: score 1, approve')).toHaveLength(2);
  });

  it('a sentence shows its translation, accepted answers by direction, tiles and failed checks', async () => {
    setup();
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('j');
    const region = screen.getByRole('region', { name: 'Sentence s.p1' });
    // The failure stands out without opening anything, beside the text it is about.
    expect(within(region).getByTestId('checks-summary').textContent).toBe('1 check needs your eye');
    expect(within(region).getByText('Failed: spelling — in “test phrase too”')).toBeTruthy();
    fireEvent.click(within(region).getByRole('button', { name: 'Details' }));
    for (const label of ['Sentence', 'Translation', 'Accepted answer', 'Tile']) {
      expect(within(region).getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(within(region).getByText('Target to base')).toBeTruthy();
    expect(within(region).getByText('Base to target')).toBeTruthy();
    expect(within(region).getByText('Failed: spelling')).toBeTruthy();
  });

  it('names each check in plain words, and a check with no label by its ID', async () => {
    setup({
      [LIST]: ok([
        entry('li.wA', {
          parts: [
            part({
              itemId: 'zz.li.wA',
              validation: {
                score: 0.5,
                verdict: 'review',
                checks: [
                  check('plan-form'),
                  check('sentence-words', 'fail'),
                  check('stub-substring', 'flag'),
                  { checkId: 'new-check', verdict: 'pass', score: 1 },
                ],
              },
            }),
          ],
        }),
      ]),
    });
    const region = await screen.findByRole('region', { name: 'Learning item li.wA' });
    fireEvent.click(within(region).getByRole('button', { name: 'Show checks' }));
    for (const line of [
      'Matches the plan’s form',
      'Failed: Uses only taught words',
      'Flagged: stub-substring',
      'new-check',
    ]) {
      expect(within(region).getByText(line)).toBeTruthy();
    }
  });

  it('j/k move between entries; a approves and focus moves to the next undecided entry', async () => {
    const bridge = setup();
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('j');
    expect(current().getAttribute('aria-label')).toBe('Sentence s.p1');
    await key('k');
    expect(current().getAttribute('aria-label')).toBe('Learning item li.wA');
    await key('a');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Sentence s.p1'));
    expect(decisions(bridge.calls)).toEqual([
      {
        courseId: 'zz-synthetic-dev',
        target: { learningItem: 'li.wA' },
        pass: 'text',
        decision: 'approve',
      },
    ]);
    expect(document.activeElement).toBe(current());
    expect(screen.getByTestId('live-region').textContent).toBe(`Approved “${marked}”`);
    // Decided entries are skipped when moving: with li.wA and s.p1 decided, k stays on li.wB.
    await key('a');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Learning item li.wB'));
    await key('k');
    expect(current().getAttribute('aria-label')).toBe('Learning item li.wB');
  });

  it('r asks for a reason: no reason, no decision; with one, changes are requested', async () => {
    const bridge = setup();
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('r');
    const dialog = screen.getByRole('dialog', { name: `Request changes on “${marked}”` });
    const confirm = within(dialog).getByRole('button', { name: 'Request changes' });
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    const reason = within(dialog).getByLabelText('Reason (required)');
    // Shortcuts are off while typing: `a` here is text, not Approve.
    await key('a', {}, reason);
    expect(decisions(bridge.calls)).toEqual([]);
    fireEvent.change(reason, { target: { value: 'wrong marks' } });
    await key('Enter', { metaKey: true }, reason);
    await waitFor(() =>
      expect(decisions(bridge.calls)).toEqual([
        {
          courseId: 'zz-synthetic-dev',
          target: { learningItem: 'li.wA' },
          pass: 'text',
          decision: 'requestChanges',
          note: 'wrong marks',
        },
      ]),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc closes the reason dialog without deciding', async () => {
    const bridge = setup();
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('r');
    await key('Escape', {}, screen.getByLabelText('Reason (required)'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(decisions(bridge.calls)).toEqual([]);
  });

  it('a partial failure lists decided and undecided parts, and nothing undecided shows as approved', async () => {
    setup({
      'POST /decisions': {
        outcome: {
          ok: false,
          data: { decided: ['zz.li.wA'], failed: 'en.li.wA', undone: [] },
          errors: [{ code: 'CONFLICT', itemId: 'en.li.wA' }],
          warnings: [],
        },
      },
    });
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    const partial = await screen.findByTestId('state-partial');
    expect(within(partial).getByText(`Form · ${marked}`).nextSibling?.textContent).toBe('Recorded');
    expect(within(partial).getByText('Meaning · test word li.wA').nextSibling?.textContent).toBe(
      'Not recorded',
    );
    expect(current().getAttribute('aria-label')).toBe('Learning item li.wA');
  });

  it('POLICY_MISMATCH is explained in plain words, with what to do', async () => {
    setup({
      'POST /decisions': {
        outcome: {
          ok: false,
          data: { decided: [], failed: 'zz.li.wA', undone: ['en.li.wA'] },
          errors: [{ code: 'POLICY_MISMATCH', itemId: 'zz.li.wA' }],
          warnings: [],
        },
      },
    });
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    const partial = await screen.findByTestId('state-partial');
    expect(within(partial).getByText(`Form · ${marked}`).nextSibling?.textContent).toBe(
      'Not recorded',
    );
    expect(within(partial).getByTestId('partial-reason-POLICY_MISMATCH').textContent).toMatch(
      /^Nothing was recorded: the backend has no approval policy for this language yet.*soro policy publish --language/,
    );
  });

  it('a decision refused because it was decided elsewhere says so and refreshes the entry', async () => {
    let lists = 0;
    const bridge = setup({
      'POST /decisions': refusedConflict(),
      [LIST]: () => {
        lists++;
        return ok(lists === 1 ? ENTRIES : ENTRIES.slice(1));
      },
    });
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    expect(
      await screen.findByText(
        `“${marked}” was decided elsewhere first. Its entry has been refreshed.`,
      ),
    ).toBeTruthy();
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Sentence s.p1'));
    expect(bridge.calls.filter((c) => c.path.startsWith('/courses/')).length).toBe(2);
  });

  it('edit is offered to the maintainer only; the new checks show before Approve is enabled', async () => {
    setup();
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('e');
    expect(
      screen.getByText(
        'Only the maintainer can correct text here. Request changes with a reason instead.',
      ),
    ).toBeTruthy();
  });

  it('the maintainer corrects a part: confirm, re-check, then approve', async () => {
    const bridge = setup(
      {
        'POST /corrections': ok({
          itemId: 'zz.li.wA',
          version: 2,
          editedFrom: 1,
          status: 'in_review',
          validation: { score: 0.9, verdict: 'approve', checks: [check('nfc'), check('marks')] },
        }),
      },
      { ...REVIEWER, isMaintainer: true },
    );
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('e');
    const field = screen.getByLabelText('Corrected text');
    fireEvent.change(field, { target: { value: 'בָּכָ' } });
    expect(screen.getByRole('button', { name: 'Approve' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await key('Enter', { ctrlKey: true }, field);
    const dialog = screen.getByRole('dialog', { name: 'Save this correction?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(
        'Saved as version 2 and re-checked. Look at the new checks, then approve.',
      ),
    ).toBeTruthy();
    expect(bridge.calls.find((c) => c.path === '/corrections')!.body).toEqual({
      courseId: 'zz-synthetic-dev',
      itemId: 'zz.li.wA',
      text: 'בָּכָ',
    });
    fireEvent.click(within(current()).getByRole('button', { name: 'Details' }));
    expect(within(current()).getByText('Checks: score 0.9, approve')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' }).getAttribute('aria-disabled')).not.toBe(
      'true',
    );
  });

  it('holds a decision for Undo: undone, nothing is recorded and the entry comes back', async () => {
    const bridge = setup({}, REVIEWER, 300);
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    // The next entry is shown at once; the decision is held, not sent.
    expect(current().getAttribute('aria-label')).toBe('Sentence s.p1');
    expect(screen.getByTestId('undo-bar').textContent).toContain(`Approving “${marked}”.`);
    expect(decisions(bridge.calls)).toEqual([]);
    await key('u');
    expect(current().getAttribute('aria-label')).toBe('Learning item li.wA');
    expect(screen.queryByTestId('undo-bar')).toBeNull();
    expect(screen.getByTestId('live-region').textContent).toBe(
      `Undone: nothing was recorded for “${marked}”.`,
    );
    await new Promise((r) => setTimeout(r, 400));
    expect(decisions(bridge.calls)).toEqual([]);
  });

  it('sends a held decision when the time runs out, then says it was recorded', async () => {
    const bridge = setup({}, REVIEWER, 100);
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    expect(decisions(bridge.calls)).toEqual([]);
    await waitFor(() => expect(decisions(bridge.calls)).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId('live-region').textContent).toBe(`Approved “${marked}”`),
    );
    expect(screen.queryByTestId('undo-bar')).toBeNull();
  });

  it('a second decision sends the held one first', async () => {
    const bridge = setup({}, REVIEWER, 10_000);
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    await key('a');
    await waitFor(() =>
      expect(decisions(bridge.calls).map((d) => (d as { target: unknown }).target)).toEqual([
        { learningItem: 'li.wA' },
      ]),
    );
    expect(screen.getByTestId('undo-bar').textContent).toContain(`Approving “${marked}”.`);
  });

  it('never goes back to an entry whose decision is still being recorded', async () => {
    let recorded = () => {};
    const slow = new Promise<ReturnType<typeof ok>>((resolve) => {
      recorded = () => resolve(ok({ decided: [], undecided: [] }));
    });
    setup({ [LIST]: ok(ENTRIES.slice(0, 2)), 'POST /decisions': () => slow }, REVIEWER, 10_000);
    await screen.findByRole('region', { name: 'Learning item li.wA' });
    await key('a');
    await key('a'); // the last entry: held, while the first is on its way
    expect(current().getAttribute('aria-label')).toBe('Sentence s.p1');
    await act(async () => recorded());
    expect(current().getAttribute('aria-label')).toBe('Sentence s.p1');
  });

  // Added 2026-12-27: a finished queue says so in plain words and offers the next step.
  it('when the last entry is decided: what was approved, and a button for the next step', async () => {
    const zero = {
      drafted: 0,
      inReview: 0,
      changesRequested: 0,
      approved: 0,
      voiced: 0,
      released: 0,
    };
    let approved = 0;
    setup(
      {
        [LIST]: ok([entry('li.wA'), entry('li.wB')]),
        'POST /decisions': () => {
          approved++;
          return ok({ pass: 'text', decision: 'approve', decided: [], undecided: [] });
        },
        'GET /courses/zz-synthetic-dev/status': () =>
          ok({
            courseId: 'zz-synthetic-dev',
            languageCode: 'zz-synthetic',
            units: [
              {
                unitId: 'u1',
                title: 'can-do u1',
                sectionId: 's1',
                sectionApproved: true,
                counts: {
                  items: { ...zero, approved, inReview: 2 - approved },
                  sentences: zero,
                  clips: zero,
                },
                spotCheck: { coversCurrentScope: false },
                released: {},
                ready: false,
                generated: true,
              },
            ],
          }),
      },
      { ...REVIEWER, isMaintainer: true },
    );
    await screen.findByRole('region', { name: /^Learning item li\.wA/ });
    await key('a');
    await screen.findByRole('region', { name: /^Learning item li\.wB/ });
    await key('a');
    const done = await screen.findByTestId('step-done');
    expect(await within(done).findByText('All 2 words and phrases approved')).toBeTruthy();
    expect(
      within(done).getByRole('link', { name: 'Draft Unit 1’s sentences' }).getAttribute('href'),
    ).toBe('/owner/c/zz-synthetic-dev/u/u1/draft?step=sentences');
    expect(within(done).getByRole('link', { name: 'Back to the dashboard' })).toBeTruthy();
  });

  it('an empty queue is never idle: it says where the unit stands and offers the next step', async () => {
    setup({ [LIST]: ok([]) });
    const done = await screen.findByTestId('step-done');
    expect(
      await within(done).findByText('Nothing is waiting for you in this unit’s text review'),
    ).toBeTruthy();
    expect(
      within(done).getByRole('link', { name: 'Back to the dashboard' }).getAttribute('href'),
    ).toBe('/');
  });
});

function refusedConflict() {
  return refused(200, 'CONFLICT');
}
