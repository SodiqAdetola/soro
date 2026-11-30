// T238, T241 (FR-079, FR-083): the prompt of an exercise plays once as the exercise opens, unless
// a screen reader is running, "Autoplay audio" is off, "I can't use audio" is on, listening is off,
// or listening was skipped in this attempt ("Can't listen now"). The play control works in every
// one of those cases except "I can't use audio", when it is not shown. Autoplay stops when the
// exercise changes, and a prompt clip that fails to load never skips a reading/writing exercise.
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { setSetting } from '../../src/settings/store.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { players } from '../helpers/expo-audio.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

beforeEach(() => {
  jest.clearAllMocks();
  players.length = 0;
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const byId = new Map(fixture.exercises.map((e) => [e.exerciseId, e]));
const l1 = fixture.lessons.find((l) => l.lessonId === 'l1')!;
// l1 opens with a picture exercise whose target-language prompt (yo.wA) has the clip clipA.
const FIRST = l1.exerciseIds[0]!;
const PROMPT = byId.get(FIRST)!.promptItemIds[0]!;
const CLIP = /media\/clipA\.m4a$/;

/** The unit's start Tip opens over the first lesson; nothing autoplays under it. */
async function closeStartTips() {
  expect(played()).toEqual([]);
  await fireEvent.press(await screen.findByRole('button', { name: 'Got it' }));
}

const played = () => players.filter((p) => p.play.mock.calls.length > 0).map((p) => p.uri);

async function open(settings: Record<string, boolean> = {}, scheme: 'light' | 'dark' = 'light') {
  const c = await installedContent(['l1', 'l2', 'l3']);
  for (const [k, v] of Object.entries(settings)) await setSetting(c.db, k, v);
  await renderScreen(<LessonRunner lessonId="l1" />, { ...c, scheme });
  await screen.findByRole('header', { name: 'Choose the matching picture' });
  await closeStartTips();
  return c;
}

describe('prompt autoplay (FR-079)', () => {
  it.each(['light', 'dark'] as const)(
    'plays the prompt once as the exercise opens, with a play control (%s)',
    async (scheme) => {
      await open({}, scheme);
      await waitFor(() => expect(played()).toHaveLength(1));
      expect(played()[0]).toMatch(CLIP);
      expect(players[0]!.play).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId(`play-${PROMPT}`)).toBeTruthy();
      expectAccessible(screen as never);
    },
  );

  it('the play control replays it, any number of times', async () => {
    await open();
    await waitFor(() => expect(played()).toHaveLength(1));
    await fireEvent.press(screen.getByTestId(`play-${PROMPT}`));
    await fireEvent.press(screen.getByTestId(`play-${PROMPT}`));
    expect(played().filter((u) => CLIP.test(u))).toHaveLength(3);
  });

  it('stops when the exercise changes', async () => {
    await open();
    await waitFor(() => expect(played()).toHaveLength(1));
    const auto = players[0]!;
    const answer = byId.get(FIRST)!.accepted[0]!.text;
    await fireEvent.press(screen.getByRole('radio', { name: answer }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(auto.remove).toHaveBeenCalled());
  });

  it('a prompt clip that fails to load does not skip a reading/writing exercise', async () => {
    await open();
    await waitFor(() => expect(played()).toHaveLength(1));
    await act(async () => players[0]!.emit({ error: 'file not found' }));
    expect(screen.getByRole('header', { name: 'Choose the matching picture' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check' })).toBeTruthy();
  });
});

describe('no autoplay, but the play control works (FR-083)', () => {
  const cases: [string, Record<string, boolean>][] = [
    ['"Autoplay audio" off', { autoplayAudio: false }],
    ['listening off', { listening: false }],
  ];
  it.each(cases)('%s', async (_, settings) => {
    await open(settings);
    expect(played()).toEqual([]);
    await fireEvent.press(screen.getByTestId(`play-${PROMPT}`));
    expect(played()).toHaveLength(1);
    expect(played()[0]).toMatch(CLIP);
  });

  it('a screen reader is running: the prompt plays only on request', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    await open();
    expect(played()).toEqual([]);
    await fireEvent.press(screen.getByTestId(`play-${PROMPT}`));
    expect(played()[0]).toMatch(CLIP);
  });

  it('after "Can\'t listen now", later prompts do not autoplay', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await screen.findByRole('header', { name: 'Choose what you hear' });
    await closeStartTips();
    await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));
    // l3.e02: a reading/writing exercise with a target-language prompt.
    await screen.findByRole('header', { name: 'Choose the correct translation' });
    const before = played().length;
    const prompt = byId.get('l3.e02')!.promptItemIds[0]!;
    expect(played()).toHaveLength(before);
    await fireEvent.press(screen.getByTestId(`play-${prompt}`));
    expect(played()).toHaveLength(before + 1);
  });
});

describe('"I can\'t use audio" on (FR-083)', () => {
  it('nothing plays, and no play control is offered', async () => {
    await open({ cantUseAudio: true });
    expect(played()).toEqual([]);
    expect(screen.queryByTestId(`play-${PROMPT}`)).toBeNull();
  });
});

describe('listening exercises (FR-079)', () => {
  it('the listen card plays its clip as the exercise opens, once', async () => {
    const c = await installedContent(['l1', 'l2', 'l3']);
    await renderScreen(<LessonRunner lessonId="l3" />, c);
    await screen.findByRole('header', { name: 'Choose what you hear' });
    await closeStartTips(); // nothing played under the sheet
    await waitFor(() => expect(played()).toHaveLength(1));
    expect(played()[0]).toMatch(CLIP);
    expect(players).toHaveLength(1);
  });
});
