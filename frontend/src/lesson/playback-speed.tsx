// The learner's playback speed for target-language audio (T304; FR-107). Every clip plays at it,
// in every language: prompts, listen cards, tiles, options, word hints, Tips and guidebook
// phrases. The audio hooks (audio.ts) read it at each play, so a change applies from the next
// play. Slow play stays noticeably slower than the chosen speed: about 0.7 of it, rounded up to
// 0.05 and never below 0.6 (decided 2026-12-28). This file holds only the state; settings/PlaybackSpeed.tsx stores and restores it.
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export type Speed = 'normal' | 'slow';

/** The speeds on offer, relative to the recording. */
export const PLAYBACK_SPEEDS = [0.75, 0.9, 1] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];
/** Slightly slower than recorded. */
export const DEFAULT_PLAYBACK_SPEED: PlaybackSpeed = 0.9;
export const PLAYBACK_SPEED_SETTING_KEY = 'playbackSpeed';

const SLOW_RATES: Readonly<Record<PlaybackSpeed, number>> = { 0.75: 0.6, 0.9: 0.65, 1: 0.7 };

/** The player rate for normal or slow play at the learner's speed. */
export const rateFor = (speed: Speed, playback: PlaybackSpeed): number =>
  speed === 'slow' ? SLOW_RATES[playback] : playback;

/** Anything stored that is not a speed on offer reads as the default. */
export const parsePlaybackSpeed = (value: unknown): PlaybackSpeed =>
  PLAYBACK_SPEEDS.find((s) => s === value) ?? DEFAULT_PLAYBACK_SPEED;

type PlaybackSpeedState = {
  playbackSpeed: PlaybackSpeed;
  setPlaybackSpeed: (s: PlaybackSpeed) => void;
};

const PlaybackSpeedContext = createContext<PlaybackSpeedState>({
  playbackSpeed: DEFAULT_PLAYBACK_SPEED,
  setPlaybackSpeed: () => {},
});

export function PlaybackSpeedProvider({ children }: { children: ReactNode }) {
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(DEFAULT_PLAYBACK_SPEED);
  const value = useMemo(() => ({ playbackSpeed, setPlaybackSpeed }), [playbackSpeed]);
  return <PlaybackSpeedContext.Provider value={value}>{children}</PlaybackSpeedContext.Provider>;
}

export const usePlaybackSpeed = (): PlaybackSpeedState => useContext(PlaybackSpeedContext);
