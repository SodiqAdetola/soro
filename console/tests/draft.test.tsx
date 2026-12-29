// Spec 002 T065 (FR-012 to FR-014; SC-006), written first, and the step list (2026-12-27): the
// draft page lists the unit's steps in order, each with its state in plain words; the next step
// is pre-selected and highlighted, with its estimate and Start directly under it; a finished step
// opens only behind "Draft again", with a warning and an explicit confirmation; steps that wait
// for an earlier one cannot be chosen. The estimate shows what will be produced, the cost, the cap
// and what is left, and a run starts only on its own Start: no "don't ask again", a new estimate
// every run, and no Start when it does not fit. A finished run shows its completion state with
// the next step.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import type { StateCounts, UnitStatus } from '../src/gateway/types.ts';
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

const COURSE = 'zz-synthetic-dev';
const ESTIMATE = {
  estimateId: 'est-1',
  operation: 'draft.sentence',
  courseId: COURSE,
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
const PULL = {
  file: 'items.json',
  added: 26,
  updated: 0,
  unchanged: 0,
  superseded: 0,
  records: { learningItems: 13, sentences: 0, alternatives: 0 },
};

const c = (o: Partial<StateCounts> = {}): StateCounts => ({
  drafted: 0,
  inReview: 0,
  changesRequested: 0,
  approved: 0,
  voiced: 0,
  released: 0,
  ...o,
});
const unit = (
  o: {
    items?: Partial<StateCounts>;
    sentences?: Partial<StateCounts>;
    clips?: Partial<StateCounts>;
    sentencePlan?: UnitStatus['sentencePlan'];
  } = {},
): UnitStatus => ({
  unitId: 'u2',
  title: 'Greet someone',
  sectionId: 's1',
  sectionApproved: true,
  counts: { items: c(o.items), sentences: c(o.sentences), clips: c(o.clips) },
  ...(o.sentencePlan ? { sentencePlan: o.sentencePlan } : {}),
  spotCheck: { coversCurrentScope: false },
  released: {},
  ready: false,
  generated: true,
});
const status = (...units: UnitStatus[]) =>
  ok({
    courseId: COURSE,
    languageCode: 'zz-synthetic',
    units: [{ ...unit(), unitId: 'u1' }, ...units],
  });

/** Words and phrases approved: sentences come next (the case drafted again by mistake). */
const ITEMS_APPROVED = unit({ items: { approved: 13 } });

function show({
  routes = {},
  hasAudio = true,
  units = [ITEMS_APPROVED],
  initialStep,
}: {
  routes?: Record<string, Parameters<typeof fakeBridge>[0][string]>;
  hasAudio?: boolean;
  units?: UnitStatus[] | (() => UnitStatus[]);
  initialStep?: string;
} = {}) {
  withConsoleToken();
  let estimates = 0;
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    [`GET /courses/${COURSE}/status`]: () =>
      status(...(typeof units === 'function' ? units() : units)),
    'POST /content/pull': ok(PULL),
    'POST /estimates': () => ok({ ...ESTIMATE, estimateId: `est-${++estimates}` }),
    'POST /jobs': ok({ ...JOB, state: 'running' }),
    'GET /jobs/job-1': ok(JOB),
    ...routes,
  });
  renderWith(
    <Guard>
      <OwnerProvider>
        <DraftRun
          courseId={COURSE}
          unitId="u2"
          hasAudio={hasAudio}
          pollMs={5}
          {...(initialStep ? { initialStep } : {})}
        />
      </OwnerProvider>
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return bridge;
}
const posts = (calls: BridgeCall[], p: string) =>
  calls.filter((x) => x.method === 'POST' && x.path === p).map((x) => x.body);
const UNDERSTAND = 'I want to replace approved work and review it all again';
const START_REPLACING = 'Spend up to $0.12 and replace approved work';
const radio = (name: RegExp) => screen.findByRole('radio', { name });

beforeEach(() => window.sessionStorage.clear());

describe('draft and voice: the unit’s steps', () => {
  it('lists the steps in order, each with its state in plain words', async () => {
    show();
    expect(
      await screen.findByRole('heading', { name: 'Draft and voice · Unit 2: Greet someone' }),
    ).toBeTruthy();
    const names = screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'));
    expect(names).toEqual([
      '1. Draft words and phrases: Done · 13 approved',
      '2. Draft sentences: Next step',
      '3. Voice approved text: Waiting for: approve the sentences first',
      '4. Redo requested takes: Nothing to do',
    ]);
    expect((await radio(/^3\./)).getAttribute('aria-disabled')).toBe('true');
    expect((await radio(/^4\./)).getAttribute('aria-disabled')).toBe('true');
    expect((await radio(/^1\./)).getAttribute('aria-disabled')).toBe('true');
  });

  it('pre-selects the next step and estimates it at once, with Start directly under it', async () => {
    const bridge = show();
    await waitFor(() =>
      expect(screen.getAllByRole('radio')[1]!.getAttribute('aria-checked')).toBe('true'),
    );
    const step = screen.getByTestId('step-sentences');
    const panel = await within(step).findByTestId('estimate');
    expect(within(panel).getByText('It will produce up to 5: sentence')).toBeTruthy();
    expect(within(panel).getByText('Estimated cost, at most: $0.12')).toBeTruthy();
    expect(
      within(panel).getByText(
        'Cap draft.item, draft.sentence, draft.alternatives: $15.00, spent $3.50, $11.50 left',
      ),
    ).toBeTruthy();
    expect(within(panel).queryByText(/don.t ask again/i)).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Spend up to $0.12 and start' })).toBeTruthy();
    // Approved words come into the course before sentences are estimated.
    expect(posts(bridge.calls, '/content/pull')).toEqual([{ courseId: COURSE }]);
    expect(
      within(step).getByText('13 approved entries brought into the course first.'),
    ).toBeTruthy();
    expect(posts(bridge.calls, '/estimates')).toEqual([
      { operation: 'draft.sentence', courseId: COURSE, unitId: 'u2' },
    ]);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
  });

  it('a link to a finished step opens on the real next step instead', async () => {
    const bridge = show({ initialStep: 'items' });
    await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(1));
    expect(posts(bridge.calls, '/estimates')[0]).toMatchObject({ operation: 'draft.sentence' });
  });

  it('a finished step is offered again only behind a warning and an explicit confirmation', async () => {
    const bridge = show();
    await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(1));
    // Clicking the finished step does nothing.
    fireEvent.click(await radio(/^1\./));
    expect(posts(bridge.calls, '/estimates')).toHaveLength(1);
    // Each step's link names the step, so the two are not mistaken for each other.
    const again = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Draft words and phrases again' }));
    again();
    const dialog = screen.getByRole('dialog', {
      name: 'Replace 13 approved words and phrases?',
    });
    expect(dialog.textContent).toMatch(/already approved this step/);
    expect(dialog.textContent).toMatch(
      /pays for a new set.*What you approved stays in the course until you have approved its replacement/,
    );
    // It cannot go on until the tick; keeping what's there sends nothing.
    const yes = () => screen.getByRole('button', { name: 'Yes, draft again' });
    expect(yes().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(yes());
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep what’s there' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(posts(bridge.calls, '/estimates')).toHaveLength(1);

    // The tick is asked for again each time.
    again();
    expect(yes().getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('checkbox', { name: UNDERSTAND }));
    fireEvent.click(yes());
    await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(2));
    expect(posts(bridge.calls, '/estimates')[1]).toEqual({
      operation: 'draft.item',
      courseId: COURSE,
      unitId: 'u2',
    });
  });

  it('drafting an approved step again says so beside Start, and sends the confirmation the bridge asks for', async () => {
    const bridge = show({
      routes: {
        'POST /estimates': ok({
          ...ESTIMATE,
          operation: 'draft.item',
          approvedDraft: { runId: 'r5', createdAt: '2026-12-27T21:10:30Z', approved: 74 },
        }),
      },
    });
    const items = await screen.findByTestId('step-items');
    fireEvent.click(within(items).getByRole('button', { name: 'Draft words and phrases again' }));
    fireEvent.click(screen.getByRole('checkbox', { name: UNDERSTAND }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, draft again' }));
    const start = await within(items).findByRole('button', { name: START_REPLACING });
    expect(within(items).getByTestId('replaces-approved').textContent).toMatch(
      /drafts replacements for approved work\. What you approved stays/,
    );
    fireEvent.click(start);
    await screen.findByTestId('job-status');
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true, replaceApproved: true },
    ]);
  });

  it('confirming a draft in review does not cover approved work found later: that needs its own tick', async () => {
    const bridge = show({
      units: [unit({ items: { approved: 13 }, sentences: { approved: 3, inReview: 2 } })],
      routes: {
        'POST /estimates': ok({
          ...ESTIMATE,
          unreviewedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', undecided: 9 },
          approvedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', approved: 14 },
        }),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Replace all sentences' }));
    const dialog = screen.getByRole('dialog', {
      name: 'Replace the sentences waiting for review?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, draft again' }));
    const step = screen.getByTestId('step-sentences');
    const start = await within(step).findByRole('button', { name: START_REPLACING });
    expect(start.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(
      within(step).getByRole('checkbox', {
        name: 'Draft again and create replacements for the approved items',
      }),
    );
    fireEvent.click(start);
    await screen.findByTestId('job-status');
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true, replaceUnreviewed: true, replaceApproved: true },
    ]);
  });

  it('an approved draft reached without "Draft again" (sent back for changes) needs its own confirmation', async () => {
    const bridge = show({
      units: [unit({ items: { approved: 10, changesRequested: 3 } })],
      routes: {
        'POST /estimates': ok({
          ...ESTIMATE,
          operation: 'draft.item',
          approvedDraft: { runId: 'r5', createdAt: '2026-12-27T21:10:30Z', approved: 60 },
        }),
      },
    });
    const items = await screen.findByTestId('step-items');
    expect(
      within(items).getByText('3 sent back for changes · draft again to replace'),
    ).toBeTruthy();
    const start = await within(items).findByRole('button', { name: START_REPLACING });
    expect(within(items).getByTestId('approved-draft').textContent).toMatch(
      /draft from 2026-12-27 21:10 UTC is already approved \(60 items\)/,
    );
    expect(start.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(start);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
    fireEvent.click(
      within(items).getByRole('checkbox', {
        name: 'Draft again and create replacements for the approved items',
      }),
    );
    fireEvent.click(start);
    await screen.findByTestId('job-status');
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true, replaceApproved: true },
    ]);
  });

  it('with an earlier draft not reviewed yet, starts only once replacing it is confirmed', async () => {
    const bridge = show({
      units: [unit({ items: { approved: 13 }, sentences: { changesRequested: 2 } })],
      routes: {
        'POST /estimates': ok({
          ...ESTIMATE,
          unreviewedDraft: { runId: 'r4', createdAt: '2026-12-27T20:04:45Z', undecided: 74 },
        }),
      },
    });
    const step = await screen.findByTestId('step-sentences');
    const startButton = await within(step).findByRole('button', {
      name: 'Spend up to $0.12 and start',
    });
    expect(within(step).getByTestId('unreviewed-draft').textContent).toMatch(
      /draft from 2026-12-27 20:04 UTC with 74 items not reviewed yet/,
    );
    expect(startButton.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(startButton);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
    fireEvent.click(
      within(step).getByRole('checkbox', { name: 'Draft again and replace the earlier draft' }),
    );
    fireEvent.click(startButton);
    await screen.findByTestId('job-status');
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true, replaceUnreviewed: true },
    ]);
  });

  it('starts on its own Start with that estimate, then shows the outcome, the cost and the next step', async () => {
    let drafted = false;
    const bridge = show({
      units: () => [
        drafted ? unit({ items: { approved: 13 }, sentences: { inReview: 6 } }) : ITEMS_APPROVED,
      ],
      routes: {
        'POST /jobs': () => {
          drafted = true;
          return ok({ ...JOB, state: 'running' });
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
    expect(
      await screen.findByText(
        'Done: 12 items drafted, checked and put in your review queue (12 assigned). Actual cost: $0.05.',
      ),
    ).toBeTruthy();
    expect(posts(bridge.calls, '/jobs')).toEqual([{ estimateId: 'est-1', confirmed: true }]);
    const done = await screen.findByTestId('step-done');
    expect(
      await within(done).findByText('Unit 2’s sentences are drafted: 6 waiting for review'),
    ).toBeTruthy();
    expect(
      within(done).getByRole('link', { name: 'Review Unit 2’s sentences' }).getAttribute('href'),
    ).toBe(`/c/${COURSE}/u/u2/text`);
    expect(
      within(done).getByRole('link', { name: 'Back to the dashboard' }).getAttribute('href'),
    ).toBe('/');
    // Where the unit stands now: the sentences are in review, nothing to start.
    await waitFor(() =>
      expect(screen.getAllByRole('radio')[1]!.getAttribute('aria-label')).toBe(
        '2. Draft sentences: In review · 6 waiting',
      ),
    );
  });

  it('a run that put nothing in review says what happened and what it cost, never “Done”', async () => {
    show({
      routes: {
        'GET /jobs/job-1': ok({
          ...JOB,
          state: 'failed',
          actualUsd: 0.066393,
          outcome: { ok: false, errors: [{ code: 'RUN_RECORD_MISSING' }] },
          result: { produced: 0, checked: 0, assigned: 0 },
        }),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
    const jobStatus = await screen.findByTestId('job-status');
    await waitFor(() => expect(jobStatus.textContent).toMatch(/its record wasn’t found/));
    expect(jobStatus.textContent).toMatch(/\$0\.07/);
    expect(jobStatus.textContent).not.toMatch(/Done/);
    expect(screen.queryByTestId('step-done')).toBeNull();
  });

  const SAVED = `/courses/${COURSE}/units/u2/saved-runs`;

  it('a run that failed while the page was closed is shown when it opens, with its cost', async () => {
    show({
      routes: {
        'GET /jobs': ok({
          jobs: [
            {
              ...JOB,
              state: 'failed',
              actualUsd: 0.27,
              outcome: { ok: false, errors: [{ code: 'OUTPUT_TRUNCATED', message: 'cut off' }] },
            },
          ],
        }),
      },
    });
    const jobStatus = await screen.findByTestId('job-status');
    expect(jobStatus.textContent).toMatch(/cut off.*\$0\.27/);
  });

  it('a poll that fails is tried again; a run the console no longer knows is said', async () => {
    let polls = 0;
    show({
      routes: {
        'GET /jobs/job-1': () =>
          ++polls === 1 ? refused(503, 'NETWORK') : refused(404, 'JOB_NOT_FOUND'),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
    expect(await screen.findByText(/The console was restarted during this run/)).toBeTruthy();
    expect(polls).toBe(2);
  });

  it('a saved run that never reached review is put there by one free action', async () => {
    const bridge = show({
      routes: {
        [`GET ${SAVED}`]: ok({
          runs: [
            { runId: 'r1', task: 'tts.synthesize', createdAt: '2026-12-28T02:01:31Z', items: 16 },
          ],
        }),
        [`POST ${SAVED}`]: ok({ runs: ['r1'], assigned: 16 }),
      },
    });
    const box = await screen.findByTestId('saved-runs');
    expect(box.textContent).toContain('16 items from an earlier run of this unit are saved');
    fireEvent.click(
      within(box).getByRole('button', { name: 'Put them in my review queue (free)' }),
    );
    expect(await within(box).findByText(/16 items are now in your review queue/)).toBeTruthy();
    expect(within(box).getByRole('link', { name: 'Audio review' }).getAttribute('href')).toBe(
      `/c/${COURSE}/u/u2/audio`,
    );
    expect(posts(bridge.calls, SAVED)).toHaveLength(1);
    expect(posts(bridge.calls, '/jobs')).toEqual([]);
  });

  it('a finished run says what it left out', async () => {
    show({
      routes: {
        'GET /jobs/job-1': ok({
          ...JOB,
          outcome: {
            ok: true,
            errors: [],
            warnings: [{ code: 'X', message: 'one take left out' }],
          },
        }),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
    expect(await screen.findByText('Note: one take left out')).toBeTruthy();
  });

  it('every run needs a new estimate and its own Start', async () => {
    const bridge = show({
      units: [unit({ items: { approved: 13 }, sentences: { changesRequested: 2 } })],
    });
    for (let run = 1; run <= 2; run++) {
      if (run === 2) fireEvent.click(await screen.findByRole('button', { name: 'Estimate again' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
      await screen.findByText(/^Done:/);
      // A run in progress or done leaves no Start behind.
      expect(screen.queryByRole('button', { name: 'Spend up to $0.12 and start' })).toBeNull();
      if (run === 1) await waitFor(() => expect(posts(bridge.calls, '/jobs')).toHaveLength(1));
    }
    expect(posts(bridge.calls, '/estimates')).toHaveLength(2);
    expect(posts(bridge.calls, '/jobs')).toEqual([
      { estimateId: 'est-1', confirmed: true },
      { estimateId: 'est-2', confirmed: true },
    ]);
  });

  it('an estimate that does not fit offers no Start button', async () => {
    show({
      routes: {
        'POST /estimates': ok({
          ...ESTIMATE,
          fits: false,
          cap: { ...ESTIMATE.cap, leftUsd: 0.01 },
        }),
      },
    });
    expect(
      await screen.findByText('This does not fit under the cap, so it can’t start.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Spend/ })).toBeNull();
  });

  it('a refused start (for example the estimate went stale) is said, and nothing shows as running', async () => {
    show({ routes: { 'POST /jobs': refused(409, 'ESTIMATE_STALE') } });
    fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.12 and start' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/^Running/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Estimate again' })).toBeTruthy();
  });

  it('a failure before the estimate (bringing approved work in) gives the actual reason', async () => {
    const bridge = show({
      routes: {
        'POST /content/pull': refused(200, 'CONSOLE_OUTDATED'),
      },
    });
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Soro was updated after this console started.*start it again with pnpm soro console/,
    );
    expect(posts(bridge.calls, '/estimates')).toEqual([]);
  });

  it('voicing is not offered for a language with no text-to-speech voice', async () => {
    show({ hasAudio: false });
    await radio(/^2\./);
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(
      screen.getByText('This language has no text-to-speech voice, so nothing can be voiced.'),
    ).toBeTruthy();
  });

  it('voicing: approved text brought in first, then a synthesis estimate; redo asks with redoRequested', async () => {
    const bridge = show({
      units: [
        unit({
          items: { approved: 13 },
          sentences: { approved: 5 },
          clips: { changesRequested: 2 },
        }),
      ],
    });
    await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(1));
    expect(posts(bridge.calls, '/estimates')[0]).toEqual({
      operation: 'synthesize',
      courseId: COURSE,
      unitId: 'u2',
    });
    expect((await radio(/^4\./)).getAttribute('aria-label')).toBe(
      '4. Redo requested takes: Ready · 2 to do',
    );
    fireEvent.click(await radio(/^4\./));
    await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(2));
    expect(posts(bridge.calls, '/estimates')[1]).toEqual({
      operation: 'synthesize',
      courseId: COURSE,
      unitId: 'u2',
      redoRequested: true,
    });
    expect(posts(bridge.calls, '/content/pull')).toHaveLength(2);
  });

  it('a step in review links to its review screen, and nothing is next', async () => {
    const bridge = show({ units: [unit({ items: { inReview: 4, approved: 9 } })] });
    const items = await screen.findByTestId('step-items');
    expect(within(items).getByText('In review · 4 waiting')).toBeTruthy();
    expect(
      within(items)
        .getByRole('link', { name: 'Review them: Draft words and phrases' })
        .getAttribute('href'),
    ).toBe(`/c/${COURSE}/u/u2/text`);
    expect(screen.getByTestId('draft-nothing')).toBeTruthy();
    expect(posts(bridge.calls, '/estimates')).toEqual([]);
  });

  describe('adding to a unit’s sentences (2026-12-28)', () => {
    const PLAN = { target: 24, enough: 22 };
    const ADDS = { ...ESTIMATE, produces: { kinds: ['sentence'], count: 19 }, calls: 2 };
    const ADD = /^2\. Draft sentences/;

    it.each([
      [{ approved: 5 }, '5 of about 24 sentences · add more'],
      [{ inReview: 5 }, 'In review · 5 waiting · 5 of about 24 sentences, you can add more now'],
    ])(
      'offers the rest, already selected, and says nothing is replaced (%o)',
      async (have, words) => {
        const bridge = show({
          units: [unit({ items: { approved: 13 }, sentences: have, sentencePlan: PLAN })],
          routes: {
            'POST /estimates': ok({ ...ADDS, adds: { have: 5, target: 24, sentBack: 0 } }),
          },
        });
        expect((await radio(ADD)).getAttribute('aria-label')).toBe(`2. Draft sentences: ${words}`);
        const step = screen.getByTestId('step-sentences');
        expect((await within(step).findByTestId('adds')).textContent).toBe(
          'These are added to the 5 sentences you have, towards about 24. Nothing is replaced.',
        );
        expect(posts(bridge.calls, '/estimates')).toEqual([
          { operation: 'draft.sentence', courseId: COURSE, unitId: 'u2' },
        ]);
        // Nothing is spent until Start.
        expect(posts(bridge.calls, '/jobs')).toEqual([]);
        fireEvent.click(within(step).getByRole('button', { name: 'Spend up to $0.12 and start' }));
        await screen.findByTestId('job-status');
        expect(posts(bridge.calls, '/jobs')).toEqual([{ estimateId: 'est-1', confirmed: true }]);
      },
    );

    it('replacing them all is a separate choice, with its own warning and a new estimate', async () => {
      const bridge = show({
        units: [unit({ items: { approved: 13 }, sentences: { approved: 5 }, sentencePlan: PLAN })],
      });
      await screen.findByTestId('estimate');
      fireEvent.click(screen.getByRole('button', { name: 'Replace all sentences' }));
      const dialog = screen.getByRole('dialog', { name: 'Replace 5 approved sentences?' });
      fireEvent.click(within(dialog).getByRole('checkbox', { name: UNDERSTAND }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Yes, draft again' }));
      await waitFor(() => expect(posts(bridge.calls, '/estimates')).toHaveLength(2));
      expect(posts(bridge.calls, '/estimates')[1]).toMatchObject({ replace: true });
    });

    it('names the sentences sent back as the only ones replaced', async () => {
      show({
        units: [
          unit({
            items: { approved: 13 },
            sentences: { approved: 4, changesRequested: 1 },
            sentencePlan: PLAN,
          }),
        ],
        routes: {
          'POST /estimates': ok({ ...ADDS, adds: { have: 4, target: 24, sentBack: 1 } }),
        },
      });
      expect((await screen.findByTestId('adds')).textContent).toContain(
        'Only the 1 sentence sent back in review will be replaced.',
      );
    });
  });
});
