// T114: the speaking exercises (FR-008, FR-009, FR-022 to FR-027; spec User Story 3). The consent
// gate appears before the first recording; a denied or revoked microphone permission skips or
// replaces the exercise; word states use an icon and text and are announced; there is no replay
// control and no self-assessment control; and the recording is discarded once it has been
// checked (FR-026). Each type renders in both themes and in RTL, and is accessible.
import type { SpeechCheck, SpeechSource } from '@soro/ai/interfaces';
import type { Exercise, ExerciseType, SpeechRoute } from '@soro/content-schema';
import { modalityOf } from '@soro/content-schema';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { LessonRunner } from '../../../app/lesson/[lessonId].tsx';
import { EXERCISE_COMPONENTS, type ExerciseProps } from '../../../src/exercises/index.tsx';
import {
  DialogueRespond,
  ListenRepeat,
  ReadAloud,
  SpeakTranslation,
} from '../../../src/exercises/speaking.tsx';
import { TypeMissingWord } from '../../../src/exercises/TypeMissingWord.tsx';
import { TypeTranslation } from '../../../src/exercises/TypeTranslation.tsx';
import { Feedback } from '../../../src/lesson/Feedback.tsx';
import type { SpeechProps } from '../../../src/speech/attempt.ts';
import { MIC_CONSENT_SETTING_KEY, SPEAKING_SETTING_KEY } from '../../../src/speech/availability.ts';
import type { Microphone } from '../../../src/speech/microphone.ts';
import { getSetting, setSetting } from '../../../src/settings/store.ts';
import { loadAttempt } from '../../../src/sync/local-progress.ts';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import type { Fixture } from '../../helpers/packs.ts';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../../helpers/screen.tsx';

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  createAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(() => Promise.resolve()),
    setPlaybackRate: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    remove: jest.fn(),
  })),
  getRecordingPermissionsAsync: jest.fn(),
  requestRecordingPermissionsAsync: jest.fn(),
}));
const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

beforeEach(() => jest.clearAllMocks());

const P1 = text('yo.p1'); // "zọ́kẹ̀ vàṣí"

/** A fake speech source that records the order of calls. */
function fakeSource(check: SpeechCheck = { ok: true, kind: 'candidates', candidates: [P1] }) {
  const log: string[] = [];
  const handle = {
    stop: jest.fn(async () => void log.push('stop')),
    discard: jest.fn(async () => void log.push('discard')),
  };
  const source = {
    kind: 'platform' as const,
    isAvailable: jest.fn(async () => ({ available: true as const })),
    capture: jest.fn(async () => {
      log.push('capture');
      return handle;
    }),
    check: jest.fn(async () => {
      log.push('check');
      return check;
    }),
  } satisfies SpeechSource;
  return { source, handle, log };
}

const speaking = (type: ExerciseType, over: Partial<Exercise> = {}): Exercise => ({
  exerciseId: `t.${type}`,
  type,
  modality: modalityOf(type),
  promptItemIds: type === 'speakTranslation' ? ['en.p1'] : ['yo.p1'],
  optionItemIds: [],
  accepted: [{ text: P1, itemId: 'yo.p1' }],
  practises: [],
  introduces: [],
  dependsOnItemIds: [],
  ...(type === 'listenRepeat' || type === 'dialogueRespond'
    ? { replacementExerciseId: 'l1.e01' }
    : {}),
  ...over,
});

const speechProps = (source: SpeechSource, over: Partial<SpeechProps> = {}): SpeechProps => ({
  source,
  languageCode: 'yo',
  onUnavailable: jest.fn(),
  ...over,
});

const sp = (e: Exercise, over: Partial<ExerciseProps> = {}) =>
  props(e, { onCantSpeak: jest.fn(), onCantListen: jest.fn(), ...over });

const CASES: [string, ComponentType<ExerciseProps>, Exercise][] = [
  ['ReadAloud', ReadAloud, speaking('readAloud')],
  ['SpeakTranslation', SpeakTranslation, speaking('speakTranslation')],
  ['ListenRepeat', ListenRepeat, speaking('listenRepeat')],
  ['DialogueRespond', DialogueRespond, speaking('dialogueRespond')],
];

const buttonNames = () =>
  screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel ?? ''));

describe('the speaking components', () => {
  it('are registered for the four speaking types (FR-008)', () => {
    expect(EXERCISE_COMPONENTS.readAloud).toBe(ReadAloud);
    expect(EXERCISE_COMPONENTS.speakTranslation).toBe(SpeakTranslation);
    expect(EXERCISE_COMPONENTS.listenRepeat).toBe(ListenRepeat);
    expect(EXERCISE_COMPONENTS.dialogueRespond).toBe(DialogueRespond);
  });

  describe.each(CASES)('%s', (name, Component, e) => {
    it('records on tap, checks on the second tap, then answers with the check', async () => {
      const { source, log } = fakeSource();
      const p = sp(e, { speech: speechProps(source) });
      await renderWithProviders(<Component {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
      expect(source.capture).toHaveBeenCalledTimes(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Listening… tap to stop' }));
      await waitFor(() => expect(p.onAnswer).toHaveBeenCalledTimes(1));
      expect(lastAnswer(p)).toEqual({
        kind: 'spoken',
        check: { ok: true, kind: 'candidates', candidates: [P1] },
      });
      expect(source.check).toHaveBeenCalledWith(expect.anything(), {
        expectedPhrases: [P1],
        languageCode: 'yo',
      });
      // The recording is discarded once it has been checked (FR-026).
      expect(log).toEqual(['capture', 'stop', 'check', 'discard']);
    });

    it('has no replay control and no self-assessment control (FR-026)', async () => {
      await renderWithProviders(
        <Component {...sp(e, { speech: speechProps(fakeSource().source) })} />,
      );
      const expected = ['Tap to speak', 'Can’t speak now'];
      if (name === 'ListenRepeat' || name === 'DialogueRespond') {
        expected.push('Play', 'Play slowly', 'Can’t listen now');
      }
      expect(buttonNames().sort()).toEqual(expected.sort());
      expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
    });

    it('offers "Can\'t speak now" (FR-027)', async () => {
      const p = sp(e, { speech: speechProps(fakeSource().source) });
      await renderWithProviders(<Component {...p} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Can’t speak now' }));
      expect(p.onCantSpeak).toHaveBeenCalledTimes(1);
    });

    it('keeps the microphone disabled until speech checking is available', async () => {
      await renderWithProviders(<Component {...sp(e)} />);
      expect(screen.getByRole('button', { name: 'Tap to speak' })).toBeDisabled();
    });

    it('is accessible and renders in RTL', async () => {
      expectAccessible(await renderRtl(<Component {...sp(e)} />));
    });

    it('renders in the dark theme', async () => {
      const r = await renderWithProviders(<Component {...sp(e)} />, { scheme: 'dark' });
      expectAccessible(r);
      expect(screen.getByTestId('mic-button')).toBeTruthy();
    });
  });

  it('a failed check is speech unavailable, and the recording is still discarded', async () => {
    const { source, log } = fakeSource({ ok: false, reason: 'offline' });
    const speech = speechProps(source);
    const p = sp(CASES[0]![2], { speech });
    await renderWithProviders(<ReadAloud {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Listening… tap to stop' }));
    await waitFor(() => expect(speech.onUnavailable).toHaveBeenCalledTimes(1));
    expect(p.onAnswer).not.toHaveBeenCalled();
    expect(log).toEqual(['capture', 'stop', 'check', 'discard']);
  });

  it('a check that throws is speech unavailable, and the recording is still discarded', async () => {
    const { source, handle } = fakeSource();
    source.check.mockRejectedValueOnce(new Error('network'));
    const speech = speechProps(source);
    await renderWithProviders(<ReadAloud {...sp(CASES[0]![2], { speech })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Listening… tap to stop' }));
    await waitFor(() => expect(speech.onUnavailable).toHaveBeenCalledTimes(1));
    expect(handle.discard).toHaveBeenCalledTimes(1);
  });

  it('a capture that cannot start is speech unavailable', async () => {
    const { source } = fakeSource();
    source.capture.mockRejectedValueOnce(new Error('microphone busy'));
    const speech = speechProps(source);
    await renderWithProviders(<ReadAloud {...sp(CASES[0]![2], { speech })} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
    await waitFor(() => expect(speech.onUnavailable).toHaveBeenCalledTimes(1));
  });

  it('leaving mid-recording stops and discards the recording (FR-026)', async () => {
    const { source, handle } = fakeSource();
    const r = await renderWithProviders(
      <ReadAloud {...sp(CASES[0]![2], { speech: speechProps(source) })} />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
    await r.unmount();
    await waitFor(() => expect(handle.discard).toHaveBeenCalledTimes(1));
    expect(handle.stop).toHaveBeenCalledTimes(1);
    expect(source.check).not.toHaveBeenCalled();
  });
});

describe('Speak instead (FR-009, FR-025)', () => {
  const typed = exercise('l1.e05'); // typeMissingWord, answered in the target language

  it('is offered whenever the runner allows a request, and tapping it asks the runner', async () => {
    const p = props(typed, { onRequestSpeech: jest.fn() });
    await renderWithProviders(<TypeMissingWord {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Speak instead' }));
    expect(p.onRequestSpeech).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('mic-button')).toBeNull();
  });

  it('opens the microphone once speech is given, and the spoken answer is graded', async () => {
    const { source } = fakeSource({ ok: true, kind: 'candidates', candidates: ['vasi'] });
    const p = props(typed, { speech: speechProps(source), onRequestSpeech: jest.fn() });
    await renderWithProviders(<TypeMissingWord {...p} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Tap to speak' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Listening… tap to stop' }));
    await waitFor(() => expect(p.onAnswer).toHaveBeenCalledTimes(1));
    expect(grade(typed, lastAnswer(p)).outcome).toBe('correct');
  });

  it('is hidden when speech checking is unavailable or the source is none', async () => {
    await renderWithProviders(<TypeMissingWord {...props(typed)} />);
    expect(screen.queryByRole('button', { name: 'Speak instead' })).toBeNull();
  });

  it('is hidden when the answer is in the base language', async () => {
    const toEnglish = exercise(
      fixture.exercises.find(
        (e) =>
          e.type === 'typeTranslation' &&
          fixture.items.find((i) => i.itemId === e.accepted[0]!.itemId)?.languageCode === 'en',
      )!.exerciseId,
    );
    await renderWithProviders(
      <TypeTranslation
        {...props(toEnglish, {
          speech: speechProps(fakeSource().source),
          onRequestSpeech: jest.fn(),
        })}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Speak instead' })).toBeNull();
    expect(screen.queryByTestId('mic-button')).toBeNull();
  });

  it.each(['light', 'dark'] as const)('renders accessibly (%s theme)', async (scheme) => {
    expectAccessible(
      await renderWithProviders(
        <TypeMissingWord {...props(typed, { onRequestSpeech: jest.fn() })} />,
        {
          scheme,
        },
      ),
    );
  });
});

describe('word results (FR-023, FR-030, FR-031)', () => {
  const e = speaking('readAloud');
  const spoken = (candidates: string[]) =>
    grade(e, { kind: 'spoken', check: { ok: true, kind: 'candidates', candidates } });

  it('lists each word with an icon and its state in words, announced per word', async () => {
    const g = spoken(['zoke']); // the second word is not heard
    // 1 of 2: 60% of 2 rounds down to 1, so it is accepted with the missed word listed.
    expect(g.outcome).toBe('acceptedWithDifferences');
    await renderWithProviders(<Feedback graded={g} onContinue={jest.fn()} />);
    expect(screen.getByText('1 of 2 words recognised')).toBeTruthy();
    const [first, second] = P1.split(' ');
    expect(screen.getByTestId('word-0-recognised').props.accessibilityLabel).toBe(
      `${first}: Recognised`,
    );
    expect(screen.getByTestId('word-1-notRecognised').props.accessibilityLabel).toBe(
      `${second}: Not recognised`,
    );
    expect(screen.getAllByText('Recognised')).toHaveLength(1);
    expect(screen.getAllByText('Not recognised')).toHaveLength(1);
  });

  it('a spoken answer keeps no input text', () => {
    expect(spoken([P1]).input).toEqual({ kind: 'spoken' });
  });

  it('a verification judgement that does not match the phrase is rejected', () => {
    const { gradeExercise } = jest.requireActual('../../../src/lesson/grade.ts');
    const { ctx } = jest.requireActual('../../helpers/exercise-ctx.tsx');
    expect(
      gradeExercise(
        e,
        {
          kind: 'spoken',
          check: {
            ok: true,
            kind: 'verified',
            verification: { phraseIndex: 0, words: [{ index: 0, recognised: true }] },
          },
        },
        ctx,
      ),
    ).toEqual({ ok: false, error: 'INVALID_JUDGEMENT' });
  });

  it.each(['light', 'dark'] as const)('renders accessibly (%s theme)', async (scheme) => {
    expectAccessible(
      await renderWithProviders(<Feedback graded={spoken([P1])} onContinue={jest.fn()} />, {
        scheme,
      }),
    );
  });
});

// --- In the lesson runner: the consent gate and the microphone permission ---------------------

/** The dev fixture with two speaking exercises in front of l1: a readAloud (replaced by
 * l2.e07, a select-missing-word, when speech is unavailable) and a speakTranslation with no
 * replacement (skipped). */
const L1 = fixture.lessons.find((l) => l.lessonId === 'l1')!.exerciseIds;
const speakingFixture: Fixture = {
  ...fixture,
  lessons: fixture.lessons.map((l) =>
    l.lessonId === 'l1' ? { ...l, exerciseIds: ['l1.s1', 'l1.s2', ...L1] } : l,
  ),
  exercises: [
    ...fixture.exercises,
    {
      ...speaking('readAloud', { exerciseId: 'l1.s1', replacementExerciseId: 'l2.e07' }),
      dependsOnItemIds: ['yo.p1'],
      practises: ['li.wA', 'li.wB'],
    },
    {
      ...speaking('speakTranslation', { exerciseId: 'l1.s2' }),
      dependsOnItemIds: ['en.p1', 'yo.p1'],
      practises: ['li.wA', 'li.wB'],
    },
  ],
};
const PLATFORM: SpeechRoute = { source: 'platform', locale: 'yo-NG', onDeviceOnly: true };

const microphone = (granted: boolean, afterRequest = granted) =>
  ({
    get: jest.fn(async () => ({ granted, canAskAgain: !granted })),
    request: jest.fn(async () => ({ granted: afterRequest, canAskAgain: false })),
  }) satisfies Microphone;

async function runner(opts: {
  consent?: boolean;
  mic?: Microphone;
  route?: SpeechRoute;
  speakingOn?: boolean;
  source?: SpeechSource;
}) {
  const c = await installedContent(['l1'], speakingFixture, { speech: opts.route ?? PLATFORM });
  if (opts.consent) await setSetting(c.db, MIC_CONSENT_SETTING_KEY, true);
  if (opts.speakingOn === false) await setSetting(c.db, SPEAKING_SETTING_KEY, false);
  const source = opts.source ?? fakeSource().source;
  const mic = opts.mic ?? microphone(true);
  await renderScreen(
    <LessonRunner lessonId="l1" speechAdapters={{ platform: () => source }} microphone={mic} />,
    c,
  );
  return { ...c, source, mic };
}

const showsWordBank = async () =>
  expect(await screen.findByRole('button', { name: 'Check' })).toBeTruthy();

describe('speaking in the lesson runner', () => {
  it('shows the consent card before the first recording, and nothing touches the microphone (FR-024)', async () => {
    const { source, mic } = await runner({});
    expect(await screen.findByTestId('mic-consent')).toBeTruthy();
    expect(screen.getByText('Before you speak')).toBeTruthy();
    expect(screen.getByText(/never played back, kept or shared/)).toBeTruthy();
    expect(mic.get).not.toHaveBeenCalled();
    expect(source.capture).not.toHaveBeenCalled();
  });

  it('"Allow and continue" records consent on this device, then the exercise starts', async () => {
    const { db, source } = await runner({});
    await fireEvent.press(await screen.findByRole('button', { name: 'Allow and continue' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Tap to speak' }));
    expect(source.capture).toHaveBeenCalledTimes(1);
    expect(await getSetting(db, MIC_CONSENT_SETTING_KEY, false)).toBe(true);
  });

  it('"Not now" skips speaking for the lesson: replaced, or skipped, never an error', async () => {
    const { db } = await runner({});
    await fireEvent.press(await screen.findByRole('button', { name: 'Not now' }));
    await showsWordBank(); // l1.s1 → l2.e07; l1.s2 skipped
    const state = (await loadAttempt(db, 'l1'))!.session as {
      queue: string[];
      skippedModalities: string[];
      position: number;
    };
    expect(state.queue).toEqual(['l2.e07', ...L1]);
    expect(state.skippedModalities).toEqual(['speaking']);
    expect(state.position).toBe(0);
  });

  it.each([
    ['denied', microphone(false)],
    [
      'refused at the prompt',
      { ...microphone(false), get: jest.fn(async () => ({ granted: false, canAskAgain: true })) },
    ],
  ])(
    'a microphone permission %s replaces or skips the speaking exercises (FR-025)',
    async (_l, mic) => {
      const { source } = await runner({ consent: true, mic });
      await showsWordBank();
      expect(source.capture).not.toHaveBeenCalled();
      expect(screen.queryByTestId('mic-button')).toBeNull();
    },
  );

  it('a source that reports itself unavailable replaces or skips the speaking exercises', async () => {
    const { source } = fakeSource();
    source.isAvailable.mockResolvedValue({ available: false, reason: 'offline' } as never);
    await runner({ consent: true, source });
    await showsWordBank();
  });

  it('a spoken answer shows word results and saves no recording or transcript (FR-026)', async () => {
    const { db, source } = await runner({ consent: true });
    await fireEvent.press(await screen.findByRole('button', { name: 'Tap to speak' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Listening… tap to stop' }));
    expect(await screen.findByTestId('word-results')).toBeTruthy();
    expect(screen.getByText('2 of 2 words recognised')).toBeTruthy();
    const saved = (await loadAttempt(db, 'l1'))!.answers as { input: unknown; words: unknown }[];
    expect(saved.at(-1)!.input).toEqual({ kind: 'spoken' });
    expect(saved.at(-1)!.words).toHaveLength(2);
    expect(source.check).toHaveBeenCalledTimes(1);
    const raw = await db.getFirstAsync<{ state: string }>('SELECT state FROM attempts');
    expect(raw!.state).not.toMatch(/candidates|recording|audio/i);
  });

  it('"Can\'t speak now" skips speaking for the rest of the lesson (FR-027)', async () => {
    await runner({ consent: true });
    await fireEvent.press(await screen.findByRole('button', { name: 'Can’t speak now' }));
    await showsWordBank();
  });

  it.each([
    ['the course has no speech source (FR-025)', { route: { source: 'none' } as SpeechRoute }],
    ['speaking is turned off (FR-028)', { speakingOn: false }],
  ])('when %s, no speaking exercise is presented', async (_l, opts) => {
    const { source } = await runner({ consent: true, ...opts });
    await showsWordBank();
    expect(screen.queryByTestId('mic-consent')).toBeNull();
    expect(source.capture).not.toHaveBeenCalled();
  });

  describe('"Speak instead" on a typed exercise (FR-009, FR-024)', () => {
    /** l1 with the typed l1.e05 (target-language answer "vàṣí") first. */
    const typedFirst: Fixture = {
      ...fixture,
      lessons: fixture.lessons.map((l) =>
        l.lessonId === 'l1'
          ? { ...l, exerciseIds: ['l1.e05', ...L1.filter((id) => id !== 'l1.e05')] }
          : l,
      ),
    };
    async function typedRunner(opts: { consent?: boolean; mic?: Microphone; route?: SpeechRoute }) {
      const c = await installedContent(['l1'], typedFirst, { speech: opts.route ?? PLATFORM });
      if (opts.consent) await setSetting(c.db, MIC_CONSENT_SETTING_KEY, true);
      const { source } = fakeSource({ ok: true, kind: 'candidates', candidates: ['vasi'] });
      const mic = opts.mic ?? microphone(true);
      await renderScreen(
        <LessonRunner lessonId="l1" speechAdapters={{ platform: () => source }} microphone={mic} />,
        c,
      );
      return { ...c, source, mic };
    }

    it('is offered before any consent, and nothing touches the microphone until it is tapped', async () => {
      const { mic } = await typedRunner({});
      expect(await screen.findByRole('button', { name: 'Speak instead' })).toBeTruthy();
      expect(screen.queryByTestId('mic-consent')).toBeNull();
      expect(mic.get).not.toHaveBeenCalled();
    });

    it('tapping it without consent shows the consent card; allowing opens the microphone', async () => {
      const { db, source, mic } = await typedRunner({});
      await fireEvent.press(await screen.findByRole('button', { name: 'Speak instead' }));
      expect(await screen.findByTestId('mic-consent')).toBeTruthy();
      expect(mic.get).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: 'Allow and continue' }));
      await fireEvent.press(await screen.findByRole('button', { name: 'Tap to speak' }));
      await fireEvent.press(await screen.findByRole('button', { name: 'Listening… tap to stop' }));
      expect(await screen.findByTestId('word-results')).toBeTruthy();
      expect(await getSetting(db, MIC_CONSENT_SETTING_KEY, false)).toBe(true);
      expect(source.check).toHaveBeenCalledTimes(1);
    });

    it('"Not now" returns to typing, keeps speaking available, and records no consent', async () => {
      const { db } = await typedRunner({});
      await fireEvent.press(await screen.findByRole('button', { name: 'Speak instead' }));
      await fireEvent.press(await screen.findByRole('button', { name: 'Not now' }));
      expect(await screen.findByLabelText('Your answer')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Speak instead' })).toBeTruthy();
      expect(await getSetting(db, MIC_CONSENT_SETTING_KEY, false)).toBe(false);
      const state = (await loadAttempt(db, 'l1'))?.session as
        { skippedModalities: string[] } | undefined;
      expect(state?.skippedModalities ?? []).not.toContain('speaking');
      // Asking again shows the card again.
      await fireEvent.press(screen.getByRole('button', { name: 'Speak instead' }));
      expect(await screen.findByTestId('mic-consent')).toBeTruthy();
    });

    it('with consent given, tapping it checks the microphone and opens it, with no card', async () => {
      const { mic } = await typedRunner({ consent: true });
      expect(mic.get).not.toHaveBeenCalled();
      await fireEvent.press(await screen.findByRole('button', { name: 'Speak instead' }));
      expect(await screen.findByRole('button', { name: 'Tap to speak' })).toBeTruthy();
      expect(screen.queryByTestId('mic-consent')).toBeNull();
      expect(mic.get).toHaveBeenCalledTimes(1);
    });

    it('a denied microphone hides it, and the typed exercise stays', async () => {
      await typedRunner({ consent: true, mic: microphone(false) });
      await fireEvent.press(await screen.findByRole('button', { name: 'Speak instead' }));
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Speak instead' })).toBeNull(),
      );
      expect(screen.getByLabelText('Your answer')).toBeTruthy();
      expect(screen.queryByTestId('mic-button')).toBeNull();
    });

    it('is not offered with no speech source (FR-025)', async () => {
      await typedRunner({ route: { source: 'none' } });
      await screen.findByLabelText('Your answer');
      expect(screen.queryByRole('button', { name: 'Speak instead' })).toBeNull();
    });

    it('is not offered with speaking turned off (FR-028)', async () => {
      const c = await installedContent(['l1'], typedFirst, { speech: PLATFORM });
      await setSetting(c.db, SPEAKING_SETTING_KEY, false);
      await renderScreen(
        <LessonRunner
          lessonId="l1"
          speechAdapters={{ platform: () => fakeSource().source }}
          microphone={microphone(true)}
        />,
        c,
      );
      await screen.findByLabelText('Your answer');
      expect(screen.queryByRole('button', { name: 'Speak instead' })).toBeNull();
    });
  });
});
