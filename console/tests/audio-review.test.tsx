// Spec 002 T051, T055 (US2; FR-020 to FR-024): the audio review screen with a fake audio element.
// Space plays and pauses, ←/→ move (and play), 1–9 play takes, p plays all in order and Esc stops,
// an unplayable clip disables Approve, and playback is shown as text.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AudioLike } from '../src/audio/player.ts';
import { Guard } from '../src/auth/Guard.tsx';
import type { AudioReviewEntry, Take } from '../src/gateway/types.ts';
import { AudioReview } from '../src/review/audio/AudioReview.tsx';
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

const take = (itemId: string, version: number, over: Partial<Take> = {}): Take => ({
  itemId,
  version,
  status: 'in_review',
  voiceName: 'Zed A',
  provider: 'fixture',
  model: 'tts-1',
  clipUrl: `/local/v1/media/clip/${itemId}/${version}`,
  ...over,
});
const entry = (ownerId: string, takes: Take[]): AudioReviewEntry => ({
  ownerKind: 'learningItem',
  ownerId,
  text: { itemId: `zz.${ownerId}`, text: 'בָּכ', writingDirection: 'rtl', lang: 'und' },
  takes,
  flags: [],
});
const ENTRIES = [
  entry('li.wG', [
    take('zz.aG', 2, { takeIndex: 1, of: 3 }),
    take('zz.aG', 3, {
      takeIndex: 2,
      of: 3,
      masterUrl: '/local/v1/media/master/zz.aG/3',
      trim: { sourceSeconds: 2.4, pauseStartSec: 0.9, pauseEndSec: 1.2, cutSec: 1.05, fadeMs: 10 },
    }),
    take('zz.aG', 4, { takeIndex: 3, of: 3 }),
  ]),
  entry('li.wH', [take('zz.aH', 2)]),
  entry('li.wX', [take('zz.aX', 1)]),
];

/** Fake audio elements: each records its source; `end()` finishes the one playing. */
function fakeAudio() {
  const made: (AudioLike & { playing: boolean })[] = [];
  const createAudio = () => {
    const a = {
      src: '',
      currentTime: 0,
      playing: false,
      onended: null as (() => void) | null,
      onerror: null as (() => void) | null,
      play: jest.fn(async () => {
        a.playing = true;
      }),
      pause: jest.fn(() => {
        a.playing = false;
      }),
    };
    made.push(a);
    return a;
  };
  return {
    made,
    deps: {
      createAudio,
      createObjectURL: (b: Blob) => `blob:${(b as unknown as { tag: string }).tag}`,
      revokeObjectURL: () => {},
    },
    playing: () => made.filter((a) => a.playing).map((a) => a.src),
    end: () =>
      act(() => {
        const a = made.filter((x) => x.playing).at(-1)!;
        a.playing = false;
        a.onended?.();
      }),
  };
}

const LIST = 'GET /courses/zz-synthetic-dev/units/u2/review';
const clipBlob = (tag: string) => ({ status: 200, bytes: Object.assign(new Blob([tag]), { tag }) });

function setup(routes: Record<string, Parameters<typeof fakeBridge>[0][string]> = {}, undoMs = 0) {
  withConsoleToken();
  const media: Record<string, ReturnType<typeof clipBlob>> = {};
  for (const e of ENTRIES)
    for (const t of e.takes)
      media[`GET ${t.clipUrl.replace('/local/v1', '')}`] = clipBlob(`${t.itemId}.v${t.version}`);
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok(REVIEWER),
    [LIST]: ok(ENTRIES),
    'POST /takes/choose': ok({ chosen: {}, others: [] }),
    'POST /takes/request': ok({ sentBack: [] }),
    'POST /decisions': ok({ item: {} }),
    ...media,
    ...routes,
  });
  const audio = fakeAudio();
  renderWith(
    <Guard>
      <AudioReview courseId="zz-synthetic-dev" unitId="u2" audio={audio.deps} undoMs={undoMs} />
    </Guard>,
    { fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() },
  );
  return { bridge, audio };
}

const key = (k: string, opts: Partial<KeyboardEventInit> = {}) =>
  act(() => {
    fireEvent.keyDown(document.body, { key: k, ...opts });
  });
const playback = () => screen.getByTestId('playback').textContent;
const current = () => screen.getByRole('region', { name: /^Clip for / });
const posts = (calls: BridgeCall[], path: string) =>
  calls.filter((c) => c.path === path).map((c) => c.body);

beforeEach(() => window.sessionStorage.clear());

describe('audio review screen', () => {
  it('shows the clip beside its approved text, voice and takes; playback is stopped', async () => {
    setup();
    const region = await screen.findByRole('region', { name: 'Clip for li.wG' });
    const text = within(region).getByText('בָּכ');
    expect(text.getAttribute('lang')).toBe('und');
    expect(text.getAttribute('dir')).toBe('rtl');
    expect(within(region).getByText('Voice: Zed A')).toBeTruthy();
    expect(within(region).getAllByRole('radio')).toHaveLength(3);
    expect(playback()).toBe('Stopped');
  });

  it('Space plays and pauses the current take, shown as text', async () => {
    const { audio } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key(' ');
    await waitFor(() => expect(playback()).toBe('Playing Take 1 of 3'));
    expect(audio.playing()).toEqual(['blob:zz.aG.v2']);
    await key(' ');
    expect(playback()).toBe('Paused: Take 1 of 3');
    expect(audio.playing()).toEqual([]);
  });

  it('1–9 play a take; → moves to the next clip and plays it; ← goes back', async () => {
    const { audio } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('3');
    await waitFor(() => expect(audio.playing()).toEqual(['blob:zz.aG.v4']));
    expect(within(current()).getAllByRole('radio')[2]!.getAttribute('aria-checked')).toBe('true');
    await key('ArrowRight');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Clip for li.wH'));
    await waitFor(() => expect(audio.playing()).toEqual(['blob:zz.aH.v2']));
    await key('ArrowLeft');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Clip for li.wG'));
  });

  it('p plays every clip in order, saying which; Esc stops', async () => {
    const { audio } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('p');
    await waitFor(() => expect(audio.playing()).toEqual(['blob:zz.aG.v2']));
    expect(playback()).toMatch(/^Playing all: clip 1 of 3/);
    await audio.end();
    await waitFor(() => expect(audio.playing()).toEqual(['blob:zz.aH.v2']));
    expect(playback()).toMatch(/^Playing all: clip 2 of 3/);
    expect(current().getAttribute('aria-label')).toBe('Clip for li.wH');
    await key('Escape');
    expect(audio.playing()).toEqual([]);
    expect(playback()).toBe('Stopped');
  });

  it('approving a clip with takes chooses the current take', async () => {
    const { bridge } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('2');
    await key('a');
    await waitFor(() =>
      expect(posts(bridge.calls, '/takes/choose')).toEqual([
        { courseId: 'zz-synthetic-dev', itemId: 'zz.aG', version: 3 },
      ]),
    );
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Clip for li.wH'));
    expect(screen.getByTestId('live-region').textContent).toBe('Approved li.wG');
  });

  it('asking for a new take of a clip with several sends them all back', async () => {
    const { bridge } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('r');
    fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox'), {
      target: { value: 'cut off at the end' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Request a new take' }));
    await waitFor(() =>
      expect(posts(bridge.calls, '/takes/request')).toEqual([
        { courseId: 'zz-synthetic-dev', itemId: 'zz.aG', note: 'cut off at the end' },
      ]),
    );
    expect(posts(bridge.calls, '/decisions')).toEqual([]);
  });

  it('a single clip is approved as one decision on its version', async () => {
    const { bridge } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('j');
    await key('a');
    await waitFor(() =>
      expect(posts(bridge.calls, '/decisions')).toEqual([
        {
          courseId: 'zz-synthetic-dev',
          target: { item: 'zz.aH' },
          version: 2,
          pass: 'audio',
          decision: 'approve',
        },
      ]),
    );
  });

  // Added 2026-12-27: a finished queue says so and offers the next step.
  it('when the last clip is decided: what was approved, and a button for the next step', async () => {
    const zero = {
      drafted: 0,
      inReview: 0,
      changesRequested: 0,
      approved: 0,
      voiced: 0,
      released: 0,
    };
    setup({
      'GET /courses/zz-synthetic-dev/status': ok({
        courseId: 'zz-synthetic-dev',
        languageCode: 'zz-synthetic',
        units: [
          {
            unitId: 'u2',
            title: 'can-do u2',
            sectionId: 's1',
            sectionApproved: true,
            counts: {
              items: { ...zero, voiced: 2 },
              sentences: { ...zero, voiced: 1 },
              clips: { ...zero, approved: 3 },
            },
            spotCheck: { coversCurrentScope: false },
            released: {},
            ready: false,
            generated: true,
          },
        ],
      }),
    });
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('a');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Clip for li.wH'));
    await waitFor(() =>
      expect(screen.getByTestId('live-region').textContent).toBe('Approved li.wG'),
    );
    await key('a');
    await waitFor(() => expect(current().getAttribute('aria-label')).toBe('Clip for li.wX'));
    await waitFor(() =>
      expect(screen.getByTestId('live-region').textContent).toBe('Approved li.wH'),
    );
    await key('a');
    const done = await screen.findByTestId('step-done');
    expect(await within(done).findByText('All 3 clips approved')).toBeTruthy();
    expect(within(done).getByRole('link', { name: 'Spot-check Unit 1' }).getAttribute('href')).toBe(
      '/c/zz-synthetic-dev/u/u2/spot-check',
    );
  });

  it('r requests a new take with a reason', async () => {
    const { bridge } = setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('j');
    await key('r');
    const dialog = screen.getByRole('dialog', { name: 'Request a new take of li.wH' });
    fireEvent.change(within(dialog).getByLabelText('Reason (required)'), {
      target: { value: 'tone is flat' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request a new take' }));
    await waitFor(() =>
      expect(posts(bridge.calls, '/decisions')).toEqual([
        {
          courseId: 'zz-synthetic-dev',
          target: { item: 'zz.aH' },
          version: 2,
          pass: 'audio',
          decision: 'requestChanges',
          note: 'tone is flat',
        },
      ]),
    );
  });

  it('a clip that cannot be loaded says so and cannot be approved', async () => {
    const { bridge } = setup({ 'GET /media/clip/zz.aX/1': refused(404, 'CLIP_MISSING') });
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('j');
    await key('j');
    expect(await screen.findByText(/Can’t play this clip, so it can’t be approved/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    await key('a');
    expect(posts(bridge.calls, '/decisions')).toEqual([]);
  });

  // Added 2026-12-29: it said only “Flagged by checks: schema”.
  it('says in plain words what the checks found, and the clip can still be approved', async () => {
    const flags = [
      {
        checkId: 'schema',
        verdict: 'fail',
        details: ['sha256: mediaFieldRequired', 'bytes: mediaFieldRequired'],
      },
      { checkId: 'loudness', verdict: 'flag', details: ['too quiet'] },
      { checkId: 'pitch', verdict: 'error', details: ['no model'] },
    ];
    const { bridge } = setup({ [LIST]: ok([{ ...ENTRIES[1]!, flags }]) });
    const region = await screen.findByRole('region', { name: 'Clip for li.wH' });
    expect(within(region).getByText(/You can still approve the clip/)).toBeTruthy();
    expect(within(region).getByText(/missing its file’s fingerprint and size/)).toBeTruthy();
    expect(
      within(region).getByText('The check “loudness” found a problem: too quiet'),
    ).toBeTruthy();
    expect(within(region).getByText('The check “pitch” couldn’t run: no model')).toBeTruthy();
    expect(region.textContent).not.toMatch(/schema|mediaFieldRequired/);
    await key('a');
    await waitFor(() => expect(posts(bridge.calls, '/decisions')).toHaveLength(1));
  });

  // Added 2026-12-29: the refresh after a refused decision left the screen on a clip already
  // decided, with Approve disabled and no reason given.
  it('a clip decided already: says so, keeps the next clip on screen and its decision', async () => {
    const [g, h, x] = ENTRIES as [AudioReviewEntry, AudioReviewEntry, AudioReviewEntry];
    let lists = 0;
    const decided: string[] = [];
    const { bridge } = setup(
      {
        // The clip of li.wH turns out to be decided; the refreshed list no longer has it.
        [LIST]: () => ok(lists++ ? [x, g] : [h, x, g]),
        'POST /decisions': (c: BridgeCall) => {
          const { item } = (c.body as { target: { item: string } }).target;
          if (item === 'zz.aH') return refused(200, 'CONFLICT');
          decided.push(item);
          return ok({ item: {} });
        },
      },
      150,
    );
    await screen.findByRole('region', { name: 'Clip for li.wH' });
    await key('a');
    expect(current().getAttribute('aria-label')).toBe('Clip for li.wX');
    await key('a'); // sends the first decision, which is refused, and holds this one
    expect(current().getAttribute('aria-label')).toBe('Clip for li.wG');
    expect(await screen.findByText(/had already been decided/)).toBeTruthy();
    expect(current().getAttribute('aria-label')).toBe('Clip for li.wG');
    await waitFor(() => expect(decided).toEqual(['zz.aX']));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Approve take 1' }).getAttribute('aria-disabled'),
      ).not.toBe('true'),
    );
    // A decided clip opened again says why it cannot be approved.
    const rows = within(screen.getByRole('list', { name: 'Clips in review' })).getAllByRole(
      'button',
    );
    fireEvent.click(rows[0]!);
    expect(await screen.findByText(/This clip is already decided/)).toBeTruthy();
    expect(posts(bridge.calls, '/decisions')).toHaveLength(2);
  });

  it('a trimmed take shows its cut as text beside the waveform', async () => {
    setup();
    await screen.findByRole('region', { name: 'Clip for li.wG' });
    await key('2');
    expect(await screen.findByTestId('waveform-text')).toHaveProperty(
      'textContent',
      'Master 2.40 s long; pause from 0.90 s to 1.20 s; cut at 1.05 s.',
    );
  });

  it('a language with no text-to-speech voice has no audio review', async () => {
    setup({
      [LIST]: { outcome: { ok: false, errors: [{ code: 'NO_TTS_PROVIDER' }], warnings: [] } },
    });
    expect(
      await screen.findByText(
        'This language has no text-to-speech voice, so there is no audio to review.',
      ),
    ).toBeTruthy();
  });
});
