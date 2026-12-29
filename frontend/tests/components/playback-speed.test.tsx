// T304 (FR-107): the learner's playback speed. 0.9× by default, set in Settings, Lessons, stored on
// the device under `playbackSpeed` and synced. Every clip follows it, pitch preserved, in every
// language: prompts, tiles, options, word hints, listen cards and Tips.
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SettingsScreen } from '../../app/(tabs)/settings.tsx';
import { DbProvider } from '../../src/db/context.tsx';
import { migrate, type Db } from '../../src/db/index.ts';
import { ChooseWhatYouHear } from '../../src/exercises/ChooseWhatYouHear.tsx';
import { ItemText } from '../../src/exercises/shared.tsx';
import { WordBankBuild } from '../../src/exercises/WordBankBuild.tsx';
import {
  PLAYBACK_SPEEDS,
  PLAYBACK_SPEED_SETTING_KEY,
  PlaybackSpeedProvider,
  parsePlaybackSpeed,
  rateFor,
} from '../../src/lesson/playback-speed.tsx';
import { TipSheet } from '../../src/lesson/Tips.tsx';
import { LESSONS_SECTION } from '../../src/settings/Lessons.tsx';
import { PlaybackSpeedLoader } from '../../src/settings/PlaybackSpeed.tsx';
import { getSetting, setSetting } from '../../src/settings/store.ts';
import { syncOnce } from '../../src/sync/client.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { WithAudio, ctx, exercise, props, text } from '../helpers/exercise-ctx.tsx';
import { players } from '../helpers/expo-audio.ts';
import { memoryDb } from '../helpers/node-sqlite.ts';
import { readFixture } from '../helpers/packs.ts';
import { profile } from '../helpers/profiles.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
}));

beforeEach(() => {
  players.length = 0;
});

async function freshDb(speed?: number) {
  const db = memoryDb();
  await migrate(db);
  if (speed !== undefined) await setSetting(db, PLAYBACK_SPEED_SETTING_KEY, speed);
  return db;
}

/** As the root layout mounts it. */
const app = (db: Db, ui: ReactElement) => (
  <DbProvider db={db}>
    <PlaybackSpeedProvider>
      <PlaybackSpeedLoader />
      {ui}
    </PlaybackSpeedProvider>
  </DbProvider>
);
const settings = <SettingsScreen sections={[LESSONS_SECTION]} />;

const SLOWER = '0.75 times, slower';
const SLIGHTLY = '0.9 times, slightly slower';
const RECORDED = '1 times, as recorded';
const radio = (name: string) => screen.getByRole('radio', { name });
const checked = (name: string) => radio(name).props.accessibilityState.checked;

/** The rate of every play so far, checking pitch correction on each player. */
const playedRates = () =>
  players
    .filter((p) => p.play.mock.calls.length)
    .map((p) => {
      expect(p.shouldCorrectPitch).toBe(true);
      const [rate, quality] = p.setPlaybackRate.mock.calls.at(-1)!;
      expect(quality).toBe('high');
      return rate;
    });

describe('rates', () => {
  it('plays normally at the chosen speed, and slow play is always noticeably slower', () => {
    for (const s of PLAYBACK_SPEEDS) {
      expect(rateFor('normal', s)).toBe(s);
      expect(rateFor('slow', s)).toBeLessThanOrEqual(s * 0.8);
      expect(rateFor('slow', s)).toBeGreaterThanOrEqual(0.6);
    }
    expect(PLAYBACK_SPEEDS.map((s) => rateFor('slow', s))).toEqual([0.6, 0.65, 0.7]);
  });

  it('reads anything not on offer as 0.9', () => {
    for (const v of [0, 0.5, 2, -1, '1', null, undefined, true, NaN])
      expect(parsePlaybackSpeed(v)).toBe(0.9);
    for (const s of PLAYBACK_SPEEDS) expect(parsePlaybackSpeed(s)).toBe(s);
  });
});

describe('the "Audio speed" setting', () => {
  it('is a labelled radio group with spoken labels, 0.9× by default', async () => {
    await renderWithProviders(app(await freshDb(), settings));
    const group = await screen.findByTestId('playback-speed');
    expect(group.props.accessibilityRole).toBe('radiogroup');
    expect(group.props.accessibilityLabel).toBe('Audio speed');
    expect(screen.getByText('Audio speed')).toBeTruthy();
    for (const face of ['0.75×', '0.9×', '1×']) expect(screen.getByText(face)).toBeTruthy();
    expect([checked(SLOWER), checked(SLIGHTLY), checked(RECORDED)]).toEqual([false, true, false]);
  });

  it('stores a choice on the device and queues it for sync, with no network', async () => {
    const db = await freshDb();
    await renderWithProviders(app(db, settings));
    await fireEvent.press(radio(SLOWER));
    expect(checked(SLOWER)).toBe(true);
    await waitFor(async () =>
      expect(await getSetting(db, PLAYBACK_SPEED_SETTING_KEY, 0)).toBe(0.75),
    );
    const ops = await db.getAllAsync<{ op: string }>('SELECT op FROM sync_outbox');
    expect(ops.map((o) => JSON.parse(o.op))).toContainEqual(
      expect.objectContaining({ kind: 'putSetting', key: 'playbackSpeed', value: 0.75 }),
    );
  });

  it('restores the stored choice on start, and reads an unknown one as 0.9×', async () => {
    const first = await renderWithProviders(app(await freshDb(1), settings));
    await waitFor(() => expect(checked(RECORDED)).toBe(true));
    await first.unmount();
    await renderWithProviders(app(await freshDb(3), settings));
    await waitFor(() => expect(checked(SLIGHTLY)).toBe(true));
  });

  it('applies a speed chosen on another device as soon as it is pulled', async () => {
    const db = await freshDb();
    await renderWithProviders(app(db, settings));
    await syncOnce(db, {
      push: async () => ({ appliedOpIds: [], serverHlc: '000000000000099.00000.server' }),
      pull: async () => ({
        completions: [],
        unlocks: [],
        attempts: [],
        settings: [
          { key: PLAYBACK_SPEED_SETTING_KEY, value: 0.75, hlc: '000000000000050.00000.other' },
        ],
        itemOutcomes: [],
        serverHlc: '000000000000099.00000.server',
      }),
    });
    await waitFor(() => expect(checked(SLOWER)).toBe(true));
  });

  it('is hidden when no installed course has audio (T234)', async () => {
    await renderScreen(settings, await installedContent(['l1'], undefined, { audio: false }));
    await waitFor(() => expect(screen.queryByTestId('playback-speed')).toBeNull());
  });

  it('is accessible in both themes, and renders in the RTL pseudo-locale', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      const r = await renderWithProviders(app(await freshDb(), settings), { scheme });
      expectAccessible(screen);
      await r.unmount();
    }
    await renderRtl(app(await freshDb(), settings));
    expect(screen.getByText(pseudo('Audio speed'))).toBeTruthy();
  });
});

describe('every clip follows the speed', () => {
  const bank = exercise('l1.e01');
  const listen = exercise('l3.e01');
  const tile = bank.optionItemIds.findIndex(
    (id) => text(id) === bank.accepted[0]!.text.split(' ')[0],
  );

  it.each([
    [undefined, 0.9, 0.65],
    [0.75, 0.75, 0.6],
    [1, 1, 0.7],
  ])('setting %s: normal play at %s and slow play at %s', async (stored, normal, slow) => {
    const db = await freshDb(stored);
    const show = async (ui: ReactElement) => {
      players.length = 0;
      const r = await renderWithProviders(app(db, <WithAudio hints>{ui}</WithAudio>));
      // The loader has read the database.
      await waitFor(async () => {
        await getSetting(db, PLAYBACK_SPEED_SETTING_KEY, 0);
      });
      return r;
    };

    let r = await show(<WordBankBuild {...props(bank)} />);
    await fireEvent.press(screen.getByTestId(`wordbank-tile-${tile}`));
    await waitFor(() => expect(playedRates()).toEqual([normal]));
    await r.unmount();

    // A word hint in a prompt sentence.
    r = await show(<ItemText ctx={ctx} itemId="yo.p1" />);
    await fireEvent.press(screen.getByRole('button', { name: `${text('yo.wA')}, test word A` }));
    await waitFor(() => expect(playedRates()).toEqual([normal]));
    await r.unmount();

    r = await show(<ChooseWhatYouHear {...props(listen)} />);
    await fireEvent.press(screen.getByTestId('audio-play'));
    await waitFor(() => expect(playedRates()).toEqual([normal]));
    expect(screen.getByText(`${slow}×`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audio-slow'));
    await waitFor(() => expect(playedRates()).toEqual([slow]));
    await r.unmount();

    await show(
      <TipSheet
        visible
        tips={fixture.tips}
        items={ctx.items}
        target={ctx.target}
        base={ctx.base}
        onClose={() => {}}
        mediaUri={(i) => `file:///pack/${i.mediaPath}`}
      />,
    );
    await fireEvent.press(screen.getAllByRole('button', { name: 'Play the example' })[0]!);
    await waitFor(() => expect(playedRates()).toEqual([normal]));
  });

  it('applies to the autoplayed prompt', async () => {
    await renderWithProviders(
      app(
        await freshDb(),
        <WithAudio autoplay>
          <ChooseWhatYouHear {...props(listen)} />
        </WithAudio>,
      ),
    );
    await waitFor(() => expect(playedRates()).toEqual([0.9]));
  });

  it('a change applies from the next play, without reloading the clip', async () => {
    await renderWithProviders(
      app(
        await freshDb(),
        <WithAudio>
          <ChooseWhatYouHear {...props(listen)} />
          {settings}
        </WithAudio>,
      ),
    );
    await fireEvent.press(screen.getByTestId('audio-play'));
    await waitFor(() => expect(playedRates()).toEqual([0.9]));
    await fireEvent.press(radio(RECORDED));
    await fireEvent.press(screen.getByTestId('audio-play'));
    await waitFor(() => expect(playedRates()).toEqual([1]));
    expect(players).toHaveLength(1);
  });

  it('applies in another language too (zz-synthetic)', async () => {
    const fx = readFixture('zz-synthetic-dev');
    const zz = {
      ...ctx,
      items: new Map(fx.items.map((i) => [i.itemId, i])),
      target: profile('zz-synthetic'),
    };
    const audio = fx.items.find((i) => i.kind === 'audio')!;
    const e = { ...listen, promptItemIds: [audio.itemId], optionItemIds: [] };
    await renderWithProviders(app(await freshDb(), <ChooseWhatYouHear {...props(e)} ctx={zz} />));
    await fireEvent.press(screen.getByTestId('audio-play'));
    await waitFor(() => expect(playedRates()).toEqual([0.9]));
  });
});
