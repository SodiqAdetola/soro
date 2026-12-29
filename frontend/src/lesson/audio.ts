// The audio player service (T107; FR-007, spec User Story 2; research R-08). It plays one clip
// from the installed pack at normal or slow speed, as many times as the learner asks: there is no
// replay limit, and every play restarts the clip from the beginning. Both speeds follow the
// learner's playback speed (playback-speed.tsx; T304, FR-107), always with pitch correction
// ('high': `.spectral` on iOS; ExoPlayer keeps pitch on Android), so slower audio keeps the same
// pitch, which matters for tone. A clip that cannot load (no file, a player that cannot
// be created, or a playback error) is a media failure: it is reported once, and the runner skips
// the exercise without penalty (spec Assumptions).
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { rateFor, usePlaybackSpeed, type Speed } from './playback-speed.tsx';

export type { Speed };

/** The parts of an expo-audio `AudioPlayer` the service uses, so tests can supply a fake. */
export type PlayerLike = {
  shouldCorrectPitch: boolean;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void>;
  setPlaybackRate(rate: number, quality?: 'low' | 'medium' | 'high'): void;
  addListener(
    event: 'playbackStatusUpdate',
    listener: (status: {
      error?: string | null;
      playing?: boolean;
      didJustFinish?: boolean;
    }) => void,
  ): { remove(): void };
  remove(): void;
};

export type CreatePlayer = (uri: string) => PlayerLike;

const createExpoPlayer: CreatePlayer = (uri) => createAudioPlayer({ uri }) as unknown as PlayerLike;

export type Clip = {
  /** Plays the clip from the start at `rate` (1 is as recorded). Any number of times. */
  play(rate: number): Promise<void>;
  /** Pauses the clip, if it is playing. */
  stop(): void;
  /** Frees the native player. The clip does nothing afterwards. */
  release(): void;
};

export type ClipEvents = {
  onFailure: () => void;
  /** Called with true when playback starts and false when it stops or ends. */
  onPlayingChange?: (playing: boolean) => void;
};

/** Lesson audio plays even with the iPhone's silent switch on: the learner pressed play. Set
 * once, before the first clip; a failure here never blocks playback. */
let audioModeSet = false;
function ensureAudioMode() {
  if (audioModeSet) return;
  audioModeSet = true;
  void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
}

export function createClip(
  uri: string | undefined,
  events: ClipEvents,
  create: CreatePlayer = createExpoPlayer,
): Clip {
  let failed = false;
  let released = false;
  const fail = () => {
    if (failed || released) return;
    failed = true;
    events.onFailure();
  };
  let player: PlayerLike | undefined;
  let subscription: { remove(): void } | undefined;
  if (uri) {
    try {
      player = create(uri);
      player.shouldCorrectPitch = true;
      subscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.error) return fail();
        if (status.didJustFinish) events.onPlayingChange?.(false);
        else if (status.playing !== undefined) events.onPlayingChange?.(status.playing);
      });
    } catch {
      player = undefined;
    }
  }
  // A missing or broken clip is reported after the caller has its handle.
  if (!player) queueMicrotask(fail);

  return {
    play: async (rate) => {
      if (!player || failed || released) return;
      ensureAudioMode();
      try {
        player.pause();
        player.setPlaybackRate(rate, 'high');
        await player.seekTo(0);
        if (!released) player.play();
      } catch {
        fail();
      }
    },
    stop: () => {
      if (!player || released) return;
      try {
        player.pause();
      } catch {
        // nothing to stop
      }
    },
    release: () => {
      if (released) return;
      released = true;
      subscription?.remove();
      try {
        player?.remove();
      } catch {
        // already freed
      }
    },
  };
}

/** The rate for a play now, from the learner's current playback speed. Stable, so changing the
 * speed never reloads a clip. */
function useRate(): (speed: Speed) => number {
  const { playbackSpeed } = usePlaybackSpeed();
  const current = useRef(playbackSpeed);
  current.current = playbackSpeed;
  return useCallback((speed) => rateFor(speed, current.current), []);
}

/** One clip for the life of a component. `onFailure` is called at most once. */
export function useClip(
  uri: string | undefined,
  onFailure: () => void,
  create?: CreatePlayer,
): { play: (speed: Speed) => void; stop: () => void; playing: boolean } {
  const [playing, setPlaying] = useState(false);
  const rate = useRate();
  const failure = useRef(onFailure);
  failure.current = onFailure;
  const clip = useRef<Clip | undefined>(undefined);
  useEffect(() => {
    const c = createClip(
      uri,
      { onFailure: () => failure.current(), onPlayingChange: setPlaying },
      create,
    );
    clip.current = c;
    return () => {
      c.release();
      if (clip.current === c) clip.current = undefined;
    };
  }, [uri, create]);
  const play = useCallback((speed: Speed) => void clip.current?.play(rate(speed)), [rate]);
  const stop = useCallback(() => clip.current?.stop(), []);
  return { play, stop, playing };
}

/** Plays short clips on demand, one at a time, such as a Tip's examples (T107, decided
 * 2026-11-29). Each call stops the previous clip and plays `uri` from the start at the
 * learner's playback speed.
 * A clip that cannot load is ignored: there is no exercise to skip. Freed on unmount. */
export function useClipPlayer(create?: CreatePlayer): (uri: string | undefined) => void {
  const current = useRef<Clip | undefined>(undefined);
  const rate = useRate();
  useEffect(
    () => () => {
      current.current?.release();
      current.current = undefined;
    },
    [],
  );
  return useCallback(
    (uri) => {
      current.current?.release();
      if (!uri) return void (current.current = undefined);
      const clip = createClip(uri, { onFailure: () => undefined }, create);
      current.current = clip;
      void clip.play(rate('normal'));
    },
    [create, rate],
  );
}
