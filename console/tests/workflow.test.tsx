// The guided workflow end to end (added 2026-12-27): one synthetic unit taken from its first draft
// to its release, by following each screen's next-step button. The fake bridge keeps the unit's
// state: runs put drafts and clips in review, decisions approve them, the spot check and the
// release are recorded, and `soro status` answers from that state. At every step the screen that
// finishes it shows its completion state in plain words, a primary button for the next step and
// a link back to the dashboard; the button's link is what opens the next screen here.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Guard } from '../src/auth/Guard.tsx';
import type {
  AudioReviewEntry,
  StateCounts,
  TextReviewEntry,
  UnitStatus,
} from '../src/gateway/types.ts';
import { OwnerProvider } from '../src/owner/context.tsx';
import { DraftRun } from '../src/owner/draft/DraftRun.tsx';
import { Release } from '../src/owner/release/Release.tsx';
import { AudioReview } from '../src/review/audio/AudioReview.tsx';
import { SpotCheck } from '../src/review/spot-check/SpotCheck.tsx';
import { ConsoleDataProvider } from '../src/data/ConsoleData.tsx';
import { markPreviewed } from '../src/preview/previewed.ts';
import { TextReview } from '../src/review/text/TextReview.tsx';
import { UnitOverview } from '../src/unit/UnitOverview.tsx';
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

const C = 'zz-synthetic-dev';
const U = 'u1';
const ITEMS = ['li.a', 'li.b', 'li.c'];
const SENTENCES = ['s.1', 's.2'];
const CLIPS = ['zz.a.form', 'zz.b.form', 'zz.c.form', 'zz.s.1', 'zz.s.2'];

type Kind = 'items' | 'sentences' | 'clips';
type Phase = 'none' | 'review' | 'approved';

/** The unit as the backend and the course files have it. */
function unitState() {
  const s = {
    items: new Map<string, Phase>(),
    sentences: new Map<string, Phase>(),
    clips: new Map<string, Phase>(),
    spotChecked: false,
    released: false,
  };
  const count = (m: Map<string, Phase>, voiced: boolean): StateCounts => {
    const approved = [...m.values()].filter((p) => p === 'approved').length;
    return {
      drafted: 0,
      inReview: [...m.values()].filter((p) => p === 'review').length,
      changesRequested: 0,
      approved: voiced || s.released ? 0 : approved,
      voiced: voiced && !s.released ? approved : 0,
      released: s.released ? approved : 0,
    };
  };
  const status = (): UnitStatus => {
    const voiced =
      s.clips.size === CLIPS.length && [...s.clips.values()].every((p) => p === 'approved');
    const clips = count(s.clips, false);
    return {
      unitId: U,
      title: 'Greet someone',
      sectionId: 's1',
      sectionApproved: true,
      counts: {
        items: count(s.items, voiced),
        sentences: count(s.sentences, voiced),
        clips: s.released ? { ...clips, approved: 0, released: clips.approved } : clips,
      },
      spotCheck: { coversCurrentScope: s.spotChecked },
      released: s.released ? { packVersion: 1 } : {},
      ready: voiced && s.spotChecked,
      generated: true,
    };
  };
  return { s, status };
}

const textEntry = (kind: 'learningItem' | 'sentence', id: string): TextReviewEntry => ({
  kind,
  id,
  unitId: U,
  languageCode: 'zz-synthetic',
  parts: [
    {
      role: kind === 'sentence' ? 'sentence' : 'form',
      itemId: `zz.${id}`,
      version: 1,
      text: 'בָּכ',
      languageCode: 'zz-synthetic',
      writingDirection: 'rtl',
      lang: 'und',
      status: 'in_review',
      validation: { score: 1, verdict: 'approve', checks: [] },
    },
  ],
  validation: { score: 1, verdict: 'approve', failedChecks: [] },
  allPartsInReview: true,
});
const audioEntry = (itemId: string): AudioReviewEntry => ({
  ownerKind: 'learningItem',
  ownerId: itemId,
  text: { itemId, text: 'בָּכ', writingDirection: 'rtl', lang: 'und' },
  takes: [
    {
      itemId: `${itemId}.clip`,
      version: 1,
      status: 'in_review',
      voiceName: 'Zed A',
      provider: 'fixture',
      model: 'tts-1',
      clipUrl: `/local/v1/media/clip/${itemId}.clip/1`,
    },
  ],
  flags: [],
});

const ESTIMATE = (operation: string) => ({
  estimateId: `est-${operation}`,
  operation,
  courseId: C,
  unitId: U,
  produces: { kinds: [operation === 'synthesize' ? 'clip' : 'text'] },
  calls: 1,
  estimateUsd: 0.1,
  cap: { tasks: [operation], limitUsd: 15, spentUsd: 1, leftUsd: 14 },
  fits: true,
  expiresAt: '2026-12-27T12:10:00.000Z',
});

function journeyBridge() {
  const { s, status } = unitState();
  let pending: string | undefined;
  const review = (m: Map<string, Phase>) => [...m].filter(([, p]) => p === 'review');
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok({ ...REVIEWER, isMaintainer: true }),
    'GET /courses': ok([
      {
        courseId: C,
        targetLanguage: 'zz-synthetic',
        baseLanguage: 'en',
        version: '1',
        hasAudio: true,
      },
    ]),
    [`GET /courses/${C}/status`]: () =>
      ok({ courseId: C, languageCode: 'zz-synthetic', units: [status()] }),
    'POST /content/pull': ok({ added: 0, updated: 0, records: null }),
    'POST /estimates': (call) => ok(ESTIMATE((call.body as { operation: string }).operation)),
    'POST /jobs': (call) => {
      pending = (call.body as { estimateId: string }).estimateId.replace('est-', '');
      return ok({ jobId: 'job', operation: pending, state: 'running', startedAt: 'now' });
    },
    // The run puts what it drafted or voiced in the caller's review queue.
    'GET /jobs/job': () => {
      const into = (m: Map<string, Phase>, ids: string[]) =>
        ids.forEach((id) => m.set(id, 'review'));
      if (pending === 'draft.item') into(s.items, ITEMS);
      if (pending === 'draft.sentence') into(s.sentences, SENTENCES);
      if (pending === 'synthesize') into(s.clips, CLIPS);
      const n = { 'draft.item': 3, 'draft.sentence': 2, synthesize: 5 }[pending!] ?? 0;
      pending = undefined;
      return ok({
        jobId: 'job',
        operation: 'x',
        state: 'succeeded',
        startedAt: 'now',
        actualUsd: 0.05,
        outcome: { ok: true, errors: [] },
        result: { produced: n, checked: n, assigned: n },
      });
    },
    [`GET /courses/${C}/units/${U}/review`]: (call) =>
      call.path.endsWith('pass=audio')
        ? ok(review(s.clips).map(([id]) => audioEntry(id)))
        : ok([
            ...review(s.items).map(([id]) => textEntry('learningItem', id)),
            ...review(s.sentences).map(([id]) => textEntry('sentence', id)),
          ]),
    'POST /decisions': (call) => {
      const b = call.body as { target: Record<string, string>; pass: string };
      const id =
        b.target.learningItem ?? b.target.sentence ?? b.target.item!.replace(/\.clip$/, '');
      const m: Record<Kind, Map<string, Phase>> = {
        items: s.items,
        sentences: s.sentences,
        clips: s.clips,
      };
      const kind: Kind = b.pass === 'audio' ? 'clips' : b.target.sentence ? 'sentences' : 'items';
      m[kind].set(id, 'approved');
      return ok({ pass: b.pass, decision: 'approve', decided: [id], undecided: [] });
    },
    ...Object.fromEntries(
      CLIPS.map((id) => [
        `GET /media/clip/${id}.clip/1`,
        { status: 200, bytes: Object.assign(new Blob([id]), { tag: id }) },
      ]),
    ),
    [`GET /courses/${C}/units/${U}/spot-check`]: () =>
      ok({
        unitId: U,
        scope: { learningItemIds: ITEMS, sentenceIds: SENTENCES, audioItemIds: CLIPS },
        addedSince: [],
        correctedSince: [],
        sameAsApprover: false,
        content: { learningItems: [], sentences: [], clips: [] },
      }),
    [`POST /courses/${C}/units/${U}/spot-check`]: () => {
      s.spotChecked = true;
      return ok({
        unitId: U,
        reviewerId: 'rev-zz-01',
        at: '2026-12-27T12:00:00Z',
        result: 'passed',
      });
    },
    'POST /releases/build': ok({
      buildId: 'build-1',
      expiresAt: '2026-12-27T12:30:00.000Z',
      packs: [{ packId: `${C}.${U}.l1`, unitId: U, toVersion: 1, items: 10, clips: 5 }],
      refused: [],
    }),
    'POST /releases/publish': () => {
      s.released = true;
      return ok({ published: 1 });
    },
  });
  return { bridge, s };
}

const audioDeps = {
  createAudio: () => ({
    src: '',
    currentTime: 0,
    onended: null,
    onerror: null,
    play: async () => {},
    pause: () => {},
  }),
  createObjectURL: () => 'blob:clip',
  revokeObjectURL: () => {},
};

/** The screen a next-step link opens, as the app's routes map it. */
function screenFor(href: string) {
  const draft = href.match(/^\/owner\/c\/[^/]+\/u\/[^/]+\/draft(?:\?step=(\w+))?$/);
  if (draft)
    return (
      <DraftRun
        courseId={C}
        unitId={U}
        hasAudio
        pollMs={5}
        {...(draft[1] ? { initialStep: draft[1] } : {})}
      />
    );
  if (href.endsWith('/text')) return <TextReview courseId={C} unitId={U} undoMs={0} />;
  if (href.endsWith('/audio'))
    return <AudioReview courseId={C} unitId={U} undoMs={0} audio={audioDeps as never} />;
  if (href.endsWith('/spot-check'))
    return <SpotCheck courseId={C} unitId={U} audio={audioDeps as never} />;
  if (href === `/c/${C}/u/${U}`)
    return (
      <ConsoleDataProvider>
        <UnitOverview courseId={C} unitId={U} />
      </ConsoleDataProvider>
    );
  if (href === `/owner/c/${C}/release`) return <Release courseId={C} />;
  throw new Error(`no screen for ${href}`);
}

let view: ReturnType<typeof render> | undefined;
function open(fetch: typeof globalThis.fetch, href: string) {
  view?.unmount();
  view = renderWith(
    <Guard>
      <OwnerProvider>{screenFor(href)}</OwnerProvider>
    </Guard>,
    { fetch, makeAuthClient: () => fakeAuthClient() },
  );
}

/** The completion state: its words, its next-step button (returned) and the dashboard link. */
async function finished(title: string, next?: string): Promise<string | undefined> {
  const done = await screen.findByTestId('step-done', {}, { timeout: 5000 });
  expect(await within(done).findByText(title)).toBeTruthy();
  expect(
    within(done).getByRole('link', { name: 'Back to the dashboard' }).getAttribute('href'),
  ).toBe('/');
  if (!next) return undefined;
  return within(done).getByRole('link', { name: next }).getAttribute('href')!;
}

const key = (k: string) =>
  act(() => {
    fireEvent.keyDown(document.body, { key: k });
  });
async function approveAll(region: RegExp, n: number, calls: BridgeCall[]) {
  for (let i = 0; i < n; i++) {
    await screen.findByRole('region', { name: region });
    const before = calls.filter((c) => c.path === '/decisions').length;
    await key('a');
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/decisions')).toHaveLength(before + 1),
    );
  }
}
async function startRun(step: RegExp) {
  await waitFor(() =>
    expect(screen.getByRole('radio', { name: step }).getAttribute('aria-checked')).toBe('true'),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Spend up to $0.10 and start' }));
}

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
});
afterEach(() => {
  view?.unmount();
  view = undefined;
});

test('one unit, from its first draft to its release, by following each next-step button', async () => {
  withConsoleToken();
  const { bridge } = journeyBridge();

  // 1. Draft words and phrases: the next step on a new unit.
  open(bridge.fetch, `/owner/c/${C}/u/${U}/draft`);
  await startRun(/^1\. Draft words and phrases: Next step/);
  let next = await finished(
    'Unit 1’s words and phrases are drafted: 3 waiting for review',
    'Review Unit 1’s words and phrases',
  );
  expect(next).toBe(`/c/${C}/u/${U}/text`);

  // 2. Review them: once the queue is empty, sentences come next.
  open(bridge.fetch, next!);
  await approveAll(/^Learning item /, 3, bridge.calls);
  next = await finished('All 3 words and phrases approved', 'Draft Unit 1’s sentences');
  expect(next).toBe(`/owner/c/${C}/u/${U}/draft?step=sentences`);

  // 3. Draft sentences: words and phrases are done, and offered again only behind a warning.
  open(bridge.fetch, next!);
  expect(
    (
      await screen.findByRole('radio', { name: /^1\. Draft words and phrases: Done · 3 approved/ })
    ).getAttribute('aria-disabled'),
  ).toBe('true');
  await startRun(/^2\. Draft sentences: Next step/);
  next = await finished(
    'Unit 1’s sentences are drafted: 2 waiting for review',
    'Review Unit 1’s sentences',
  );

  // 4. Review the sentences: voicing comes next.
  open(bridge.fetch, next!);
  await approveAll(/^Sentence /, 2, bridge.calls);
  next = await finished('All 2 sentences approved', 'Voice Unit 1');
  expect(next).toBe(`/owner/c/${C}/u/${U}/draft?step=voice`);

  // 5. Voice approved text.
  open(bridge.fetch, next!);
  await startRun(/^3\. Voice approved text: Next step · 5 to do/);
  next = await finished('Unit 1 is voiced: 5 clips waiting for you', 'Listen to Unit 1’s clips');
  expect(next).toBe(`/c/${C}/u/${U}/audio`);

  // 6. Listen: the spot check comes next.
  open(bridge.fetch, next!);
  await approveAll(/^Clip for /, 5, bridge.calls);
  next = await finished('All 5 clips approved', 'Spot-check Unit 1');
  expect(next).toBe(`/c/${C}/u/${U}/spot-check`);

  // 7. Spot check: looking at it as a learner comes next.
  open(bridge.fetch, next!);
  fireEvent.click(await screen.findByRole('radio', { name: 'Passed' }));
  fireEvent.click(screen.getByRole('button', { name: 'Record the spot check' }));
  next = await finished('Spot check recorded for Unit 1', 'Preview Unit 1 as a learner');
  expect(next).toBe(`/c/${C}/preview`);

  // 8. Once a lesson was opened in the preview, the unit's page offers the release.
  markPreviewed(C, U);
  open(bridge.fetch, `/c/${C}/u/${U}`);
  const button = await screen.findByTestId('unit-next');
  expect(button.textContent).toBe('Release Unit 1');
  next = button.getAttribute('href')!;
  expect(next).toBe(`/owner/c/${C}/release`);

  // 9. Release: published, and nothing else waits.
  open(bridge.fetch, next!);
  fireEvent.click(await screen.findByRole('button', { name: 'Build and check' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Publish 1 pack' }),
  );
  await finished('Released: 1 pack published');
  expect(
    await within(screen.getByTestId('step-done')).findByText(
      'Nothing else is waiting for you right now.',
    ),
  ).toBeTruthy();

  // Each paid run had its own estimate and Start; nothing was drafted twice.
  const ops = bridge.calls
    .filter((x) => x.method === 'POST' && x.path === '/estimates')
    .map((x) => (x.body as { operation: string }).operation);
  expect(ops).toEqual(['draft.item', 'draft.sentence', 'synthesize']);
  expect(bridge.calls.filter((x) => x.method === 'POST' && x.path === '/jobs')).toHaveLength(3);
}, 60_000);
