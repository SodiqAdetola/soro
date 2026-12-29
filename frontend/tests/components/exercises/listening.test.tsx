// T104: the listening exercises (FR-007, FR-032; spec User Story 2 scenarios 1 and 4). Replay is
// unlimited at normal and slow speed, a clip that cannot load is reported as a media failure,
// "Can't listen now" and a per-exercise skip are offered, and the text version only with a screen
// reader running or "I can't use audio" on. Each type renders in both
// themes and in RTL, and is accessible.
import type { ContentItem, Exercise, ExerciseType } from '@soro/content-schema';
import { modalityOf } from '@soro/content-schema';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createAudioPlayer } from 'expo-audio';
import type { ComponentType } from 'react';
import { BuildWhatYouHear } from '../../../src/exercises/BuildWhatYouHear.tsx';
import { ChooseWhatYouHear } from '../../../src/exercises/ChooseWhatYouHear.tsx';
import { EXERCISE_COMPONENTS, type ExerciseProps } from '../../../src/exercises/index.tsx';
import { TypeWhatYouHear } from '../../../src/exercises/TypeWhatYouHear.tsx';
import type { GradeContext } from '../../../src/lesson/grade.ts';
import { expectAccessible } from '../../helpers/a11y.ts';
import { ctx as fixtureCtx, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

type Status = { error?: string | null; playing?: boolean; didJustFinish?: boolean };
const players: {
  uri: string;
  play: jest.Mock;
  seekTo: jest.Mock;
  setPlaybackRate: jest.Mock;
  remove: jest.Mock;
  shouldCorrectPitch: boolean;
  emit: (s: Status) => void;
}[] = [];

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  createAudioPlayer: jest.fn(),
}));

beforeEach(() => {
  players.length = 0;
  (createAudioPlayer as jest.Mock).mockImplementation(({ uri }: { uri: string }) => {
    let listener: ((s: Status) => void) | undefined;
    const p = {
      uri,
      shouldCorrectPitch: false,
      play: jest.fn(),
      pause: jest.fn(),
      seekTo: jest.fn(() => Promise.resolve()),
      setPlaybackRate: jest.fn(),
      addListener: jest.fn((_e: string, l: (s: Status) => void) => {
        listener = l;
        return { remove: jest.fn() };
      }),
      remove: jest.fn(),
      emit: (s: Status) => listener?.(s),
    };
    players.push(p);
    return p;
  });
});

const audioItem = (itemId: string, file: string): ContentItem =>
  ({
    itemId,
    version: 1,
    languageCode: 'yo',
    kind: 'audio',
    mediaPath: `media/${file}`,
    sha256: '0'.repeat(64),
    bytes: 1,
    provenance: { origin: 'humanAuthored', author: 'fixture-author', createdAt: '2026-11-29' },
    withdrawn: false,
  }) as unknown as ContentItem;

const ctx: GradeContext = {
  ...fixtureCtx,
  items: new Map([
    ...fixtureCtx.items,
    ['yo.aA', audioItem('yo.aA', 'wA.m4a')],
    ['yo.aP1', audioItem('yo.aP1', 'p1.m4a')],
  ]),
};

function listening(
  type: ExerciseType,
  over: Partial<Exercise> & Pick<Exercise, 'promptItemIds' | 'accepted'>,
): Exercise {
  return {
    exerciseId: `t.${type}`,
    type,
    modality: modalityOf(type),
    optionItemIds: [],
    accessibleAlternative: { kind: 'text', itemId: 'en.wA' },
    practises: [],
    introduces: [],
    dependsOnItemIds: [],
    ...over,
  };
}

const typeEx = listening('typeWhatYouHear', {
  promptItemIds: ['yo.aA'],
  accepted: [{ text: text('yo.wA'), itemId: 'yo.wA' }],
});
const chooseEx = listening('chooseWhatYouHear', {
  promptItemIds: ['yo.aA'],
  optionItemIds: ['yo.wA', 'yo.wB', 'yo.wC'],
  accepted: [{ text: text('yo.wA'), itemId: 'yo.wA' }],
});
const buildEx = listening('buildWhatYouHear', {
  promptItemIds: ['yo.aP1'],
  optionItemIds: ['yo.wA', 'yo.wB', 'yo.wC'],
  accepted: [{ text: text('yo.p1'), itemId: 'yo.p1' }],
  accessibleAlternative: { kind: 'skip' },
});

const lp = (e: Exercise, over: Partial<ExerciseProps> = {}) =>
  props(e, { ctx, onAlternativeSkip: jest.fn(), onCantListen: jest.fn(), ...over });

const CASES: [string, ComponentType<ExerciseProps>, Exercise][] = [
  ['TypeWhatYouHear', TypeWhatYouHear, typeEx],
  ['ChooseWhatYouHear', ChooseWhatYouHear, chooseEx],
  ['BuildWhatYouHear', BuildWhatYouHear, buildEx],
];

describe('the listening components', () => {
  it('are registered for the three listening types (FR-007)', () => {
    expect(EXERCISE_COMPONENTS.typeWhatYouHear).toBe(TypeWhatYouHear);
    expect(EXERCISE_COMPONENTS.chooseWhatYouHear).toBe(ChooseWhatYouHear);
    expect(EXERCISE_COMPONENTS.buildWhatYouHear).toBe(BuildWhatYouHear);
  });

  describe.each(CASES)('%s', (_name, Component, e) => {
    it('loads the prompt clip from the installed pack', async () => {
      await renderWithProviders(<Component {...lp(e)} />);
      const file = e === buildEx ? 'p1.m4a' : 'wA.m4a';
      expect(players.map((p) => p.uri)).toEqual([`file:///pack/media/${file}`]);
      expect(players[0]!.shouldCorrectPitch).toBe(true);
    });

    it('replays without limit, at normal and slow speed (scenario 1)', async () => {
      await renderWithProviders(<Component {...lp(e)} />);
      const play = screen.getByRole('button', { name: 'Play' });
      const slow = screen.getByRole('button', { name: 'Play slowly' });
      for (let i = 0; i < 12; i++) await fireEvent.press(play);
      await fireEvent.press(slow);
      await fireEvent.press(slow);
      const p = players[0]!;
      expect(p.play).toHaveBeenCalledTimes(14);
      expect(p.seekTo).toHaveBeenCalledTimes(14);
      expect(p.setPlaybackRate.mock.calls.at(-1)).toEqual([0.65, 'high']);
      expect(p.setPlaybackRate.mock.calls[0]).toEqual([0.9, 'high']);
      expect(screen.getByText('0.65×')).toBeTruthy();
    });

    it('can still replay while feedback shows', async () => {
      await renderWithProviders(<Component {...lp(e, { disabled: true })} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Play' }));
      expect(players[0]!.play).toHaveBeenCalledTimes(1);
    });

    it('reports a clip that fails to load as a media failure', async () => {
      const p = lp(e);
      await renderWithProviders(<Component {...p} />);
      players[0]!.emit({ error: 'file not found' });
      expect(p.onMediaFailure).toHaveBeenCalledTimes(1);
    });

    it('offers "Can\'t listen now" (FR-027)', async () => {
      const p = lp(e);
      await renderWithProviders(<Component {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Can’t listen now' }));
      expect(p.onCantListen).toHaveBeenCalledTimes(1);
    });

    it('frees the player when it leaves the screen', async () => {
      const r = await renderWithProviders(<Component {...lp(e)} />);
      await r.unmount();
      expect(players[0]!.remove).toHaveBeenCalledTimes(1);
    });

    it('is accessible and renders in RTL', async () => {
      expectAccessible(await renderRtl(<Component {...lp(e)} />));
    });

    it('renders in the dark theme', async () => {
      expectAccessible(await renderWithProviders(<Component {...lp(e)} />, { scheme: 'dark' }));
      expect(screen.getByTestId('listen-card')).toBeTruthy();
    });
  });
});

describe('accessible alternative (FR-032; scenario 4; decided 2026-11-29)', () => {
  /** Simulates VoiceOver or TalkBack running. */
  const screenReaderOn = () =>
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  afterEach(() => jest.restoreAllMocks());

  it('does not offer the text version to everyone: they get a skip without penalty', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    const p = lp(typeEx);
    await renderWithProviders(<TypeWhatYouHear {...p} />);
    expect(screen.queryByRole('button', { name: 'Show as text' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip this exercise' }));
    expect(p.onAlternativeSkip).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Can’t listen now' })).toBeTruthy();
  });

  it('offers the text version while a screen reader is running', async () => {
    screenReaderOn();
    await renderWithProviders(<TypeWhatYouHear {...lp(typeEx)} />);
    expect(screen.queryByTestId('alternative-text')).toBeNull();
    await fireEvent.press(await screen.findByRole('button', { name: 'Show as text' }));
    expect(screen.getByText('Text version')).toBeTruthy();
    expect(screen.getByText(text('en.wA'))).toBeTruthy();
  });

  it('follows the screen reader being turned on mid-exercise', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    let changed: ((on: boolean) => void) | undefined;
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
      _e: string,
      l: (on: boolean) => void,
    ) => {
      changed = l;
      return { remove: jest.fn() };
    }) as never);
    await renderWithProviders(<TypeWhatYouHear {...lp(typeEx)} />);
    expect(screen.queryByRole('button', { name: 'Show as text' })).toBeNull();
    await act(async () => changed!(true));
    expect(screen.getByRole('button', { name: 'Show as text' })).toBeTruthy();
  });

  it('offers the text version when the learner has turned on "I can\'t use audio"', async () => {
    await renderWithProviders(<ChooseWhatYouHear {...lp(chooseEx, { cantUseAudio: true })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Show as text' }));
    expect(screen.getByText(text('en.wA'))).toBeTruthy();
  });

  it('offers a skip without penalty when the alternative is a skip, even with a screen reader', async () => {
    screenReaderOn();
    const p = lp(buildEx, { cantUseAudio: true });
    await renderWithProviders(<BuildWhatYouHear {...p} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Skip this exercise' }));
    expect(screen.queryByRole('button', { name: 'Show as text' })).toBeNull();
    expect(p.onAlternativeSkip).toHaveBeenCalledTimes(1);
    expect(p.onAnswer).not.toHaveBeenCalled();
  });
});

describe('grading', () => {
  it('TypeWhatYouHear grades typed text, lenient by default (FR-017)', async () => {
    const p = lp(typeEx);
    await renderWithProviders(<TypeWhatYouHear {...p} />);
    await fireEvent.changeText(screen.getByLabelText('Your answer'), 'zoke');
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toEqual({ kind: 'typed', value: 'zoke' });
    expect(grade(typeEx, lastAnswer(p)).outcome).toBe('acceptedWithDifferences');
  });

  it('ChooseWhatYouHear grades the chosen option', async () => {
    const p = lp(chooseEx);
    await renderWithProviders(<ChooseWhatYouHear {...p} />);
    await fireEvent.press(screen.getByRole('radio', { name: text('yo.wA') }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(grade(chooseEx, lastAnswer(p)).outcome).toBe('correct');
  });

  it('BuildWhatYouHear grades the placed tiles', async () => {
    const p = lp(buildEx);
    await renderWithProviders(<BuildWhatYouHear {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: `Add ${text('yo.wA')}` }));
    await fireEvent.press(screen.getByRole('button', { name: `Add ${text('yo.wB')}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(grade(buildEx, lastAnswer(p)).outcome).toBe('correct');
  });
});
