// T107: the audio player service. Unlimited replay at normal and slow speed with pitch
// correction; a clip that cannot load is reported once as a media failure.
import { createClip, RATES, type PlayerLike } from '../../src/lesson/audio.ts';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
}));

type Listener = Parameters<PlayerLike['addListener']>[1];

function fakePlayer() {
  let listener: Listener | undefined;
  const p = {
    shouldCorrectPitch: false,
    play: jest.fn(),
    pause: jest.fn(),
    seekTo: jest.fn(() => Promise.resolve()),
    setPlaybackRate: jest.fn(),
    addListener: jest.fn((_e: 'playbackStatusUpdate', l: Listener) => {
      listener = l;
      return { remove: jest.fn() };
    }),
    remove: jest.fn(),
    emit: (status: Parameters<Listener>[0]) => listener?.(status),
  };
  return p;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('createClip', () => {
  it('loads the clip from the given file with pitch correction on', () => {
    const p = fakePlayer();
    const create = jest.fn(() => p);
    createClip('file:///pack/media/a.m4a', { onFailure: jest.fn() }, create);
    expect(create).toHaveBeenCalledWith('file:///pack/media/a.m4a');
    expect(p.shouldCorrectPitch).toBe(true);
  });

  it('replays without limit, from the start each time', async () => {
    const p = fakePlayer();
    const clip = createClip('file:///a.m4a', { onFailure: jest.fn() }, () => p);
    for (let i = 0; i < 25; i++) await clip.play('normal');
    expect(p.play).toHaveBeenCalledTimes(25);
    expect(p.seekTo).toHaveBeenCalledTimes(25);
    expect(p.seekTo).toHaveBeenLastCalledWith(0);
  });

  it('plays slow at 0.7 with high-quality pitch correction, and normal at 1', async () => {
    const p = fakePlayer();
    const clip = createClip('file:///a.m4a', { onFailure: jest.fn() }, () => p);
    await clip.play('slow');
    expect(p.setPlaybackRate).toHaveBeenLastCalledWith(0.7, 'high');
    await clip.play('normal');
    expect(p.setPlaybackRate).toHaveBeenLastCalledWith(1, 'high');
    await clip.play('slow');
    expect(p.setPlaybackRate).toHaveBeenLastCalledWith(RATES.slow, 'high');
    expect(p.play).toHaveBeenCalledTimes(3);
  });

  it('reports a clip with no file as a media failure, once', async () => {
    const onFailure = jest.fn();
    const clip = createClip(undefined, { onFailure }, jest.fn());
    await flush();
    await clip.play('normal');
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('reports a player that cannot be created as a media failure', async () => {
    const onFailure = jest.fn();
    createClip('file:///a.m4a', { onFailure }, () => {
      throw new Error('no decoder');
    });
    await flush();
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('reports a load or playback error once, and stops playing afterwards', async () => {
    const p = fakePlayer();
    const onFailure = jest.fn();
    const clip = createClip('file:///a.m4a', { onFailure }, () => p);
    p.emit({ error: 'file not found' });
    p.emit({ error: 'file not found' });
    await clip.play('normal');
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(p.play).not.toHaveBeenCalled();
  });

  it('reports a failure while starting playback', async () => {
    const p = fakePlayer();
    p.seekTo.mockImplementation(() => Promise.reject(new Error('not loaded')));
    const onFailure = jest.fn();
    await createClip('file:///a.m4a', { onFailure }, () => p).play('normal');
    expect(onFailure).toHaveBeenCalledTimes(1);
  });

  it('reports when playback starts and stops', () => {
    const p = fakePlayer();
    const onPlayingChange = jest.fn();
    createClip('file:///a.m4a', { onFailure: jest.fn(), onPlayingChange }, () => p);
    p.emit({ playing: true });
    p.emit({ didJustFinish: true, playing: false });
    expect(onPlayingChange.mock.calls).toEqual([[true], [false]]);
  });

  it('frees the player on release and ignores later plays and errors', async () => {
    const p = fakePlayer();
    const onFailure = jest.fn();
    const clip = createClip('file:///a.m4a', { onFailure }, () => p);
    clip.release();
    clip.release();
    await clip.play('normal');
    p.emit({ error: 'late' });
    expect(p.remove).toHaveBeenCalledTimes(1);
    expect(p.play).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();
  });
});
