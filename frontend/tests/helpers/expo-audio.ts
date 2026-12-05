// A stand-in for expo-audio under Jest (jest.config.ts moduleNameMapper): its native module does
// not load in Node. Players are fakes that record calls; `players` lists every one created, so a
// test can play, fail or inspect them. A test may still jest.mock('expo-audio') itself.
type Status = { error?: string | null; playing?: boolean; didJustFinish?: boolean };

export type FakePlayer = {
  uri: string;
  shouldCorrectPitch: boolean;
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  setPlaybackRate: jest.Mock;
  addListener: jest.Mock;
  remove: jest.Mock;
  /** Sends a playbackStatusUpdate, e.g. `{ error: 'not found' }`. */
  emit: (status: Status) => void;
};

export const players: FakePlayer[] = [];

export const createAudioPlayer = jest.fn((source: { uri: string }) => {
  let listener: ((s: Status) => void) | undefined;
  const p: FakePlayer = {
    uri: source.uri,
    shouldCorrectPitch: false,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(() => Promise.resolve()),
    setPlaybackRate: jest.fn(),
    addListener: jest.fn((_event: string, l: (s: Status) => void) => {
      listener = l;
      return { remove: jest.fn() };
    }),
    remove: jest.fn(),
    emit: (s) => listener?.(s),
  };
  players.push(p);
  return p;
});

export const setAudioModeAsync = jest.fn(() => Promise.resolve());
