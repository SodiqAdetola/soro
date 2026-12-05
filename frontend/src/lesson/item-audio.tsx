// Audio for every target-language text in a lesson (Phase 7A: T238 to T241; FR-079 to FR-083).
//
// The lesson runner provides one LessonAudio for the lesson. Exercises and UI pieces ask it to
// play an item's clip: a text item plays the clip its `audioItemId` names (one per form, FR-082),
// an audio item plays itself. One clip plays at a time: every play stops the previous one,
// including a listen card's (which registers its own stop with `claim`).
//
// - `canPlay` is false only with "I can't use audio" on (FR-083): then nothing plays and no
//   control offers to.
// - `autoplay` says whether the exercise's prompt may play by itself as it opens: "Autoplay
//   audio" on, no screen reader running, "I can't use audio" off, and listening neither turned
//   off nor skipped ("Can't listen now"). The runner decides it; components only read it.
// - `hintFor` gives a word hint (FR-081): the meaning of the learning item whose form the word
//   is, from the lesson's learning items.
//
// Without a provider (exercise components rendered alone), nothing plays, there is no autoplay
// and there are no hints: the default below.
import type { ContentItem, LearningItem } from '@soro/content-schema';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useClipPlayer, type CreatePlayer } from './audio.ts';

export type WordHintInfo = {
  /** The form item, whose clip plays when the word is tapped. */
  formItemId: string;
  /** The meaning shown in the hint. */
  meaning: string;
};

export type LessonAudio = {
  canPlay: boolean;
  autoplay: boolean;
  /** Whether `itemId` has a clip that can be played now. */
  hasClip: (itemId: string) => boolean;
  /** Plays the clip of `itemId` from the start, stopping any other. Does nothing without one. */
  play: (itemId: string) => void;
  /** Stops whatever is playing. */
  stop: () => void;
  /** Registers another player's stop (a listen card), so a play here stops it. Returns the
   * unregister function. */
  claim: (stop: () => void) => () => void;
  /** Learning-item forms keyed by NFC text, for word hints. Empty without a provider. */
  forms: ReadonlyMap<string, WordHintInfo>;
};

const NONE: LessonAudio = {
  canPlay: false,
  autoplay: false,
  hasClip: () => false,
  play: () => undefined,
  stop: () => undefined,
  claim: () => () => undefined,
  forms: new Map(),
};

const LessonAudioContext = createContext<LessonAudio>(NONE);

export const useLessonAudio = (): LessonAudio => useContext(LessonAudioContext);

/** The clip item that speaks `item`: itself for audio, its `audioItemId` for text. */
export function clipOf(
  items: ReadonlyMap<string, ContentItem>,
  itemId: string,
): ContentItem | undefined {
  const item = items.get(itemId);
  if (!item) return undefined;
  if (item.kind === 'audio') return item;
  return item.audioItemId ? items.get(item.audioItemId) : undefined;
}

export function LessonAudioProvider({
  items,
  learningItems,
  withdrawn,
  mediaUri,
  canPlay,
  autoplay,
  createPlayer,
  children,
}: {
  items: ReadonlyMap<string, ContentItem>;
  learningItems: Iterable<LearningItem>;
  /** Withdrawn items are never played (FR-013). */
  withdrawn: ReadonlySet<string>;
  mediaUri: (item: ContentItem) => string | undefined;
  canPlay: boolean;
  autoplay: boolean;
  createPlayer?: CreatePlayer;
  children: ReactNode;
}) {
  const playUri = useClipPlayer(createPlayer);
  const others = useRef(new Set<() => void>());

  const uriOf = useCallback(
    (itemId: string) => {
      if (withdrawn.has(itemId)) return undefined;
      const clip = clipOf(items, itemId);
      if (!clip || withdrawn.has(clip.itemId)) return undefined;
      return mediaUri(clip);
    },
    [items, withdrawn, mediaUri],
  );

  const stop = useCallback(() => {
    playUri(undefined);
    for (const s of others.current) s();
  }, [playUri]);

  const play = useCallback(
    (itemId: string) => {
      if (!canPlay) return;
      const uri = uriOf(itemId);
      if (!uri) return;
      for (const s of others.current) s();
      playUri(uri);
    },
    [canPlay, uriOf, playUri],
  );

  const claim = useCallback((s: () => void) => {
    others.current.add(s);
    return () => void others.current.delete(s);
  }, []);

  const forms = useMemo(() => {
    const out = new Map<string, WordHintInfo>();
    for (const li of learningItems) {
      const meaning = items.get(li.meaningItemId);
      if (!meaning?.text || withdrawn.has(meaning.itemId)) continue;
      for (const formItemId of li.formItemIds) {
        const form = items.get(formItemId);
        if (!form?.text || withdrawn.has(formItemId)) continue;
        const key = form.text.normalize('NFC');
        if (!out.has(key)) out.set(key, { formItemId, meaning: meaning.text });
      }
    }
    return out;
  }, [items, learningItems, withdrawn]);

  const value = useMemo<LessonAudio>(
    () => ({
      canPlay,
      autoplay: canPlay && autoplay,
      hasClip: (itemId) => canPlay && uriOf(itemId) !== undefined,
      play,
      stop,
      claim,
      forms,
    }),
    [canPlay, autoplay, uriOf, play, stop, claim, forms],
  );
  return <LessonAudioContext.Provider value={value}>{children}</LessonAudioContext.Provider>;
}

/** Plays `itemId` once per showing: as the component mounts if autoplay is allowed, or the first
 * time it becomes allowed (a Tip sheet over the first exercise closes). Stops it when the
 * component goes: the exercise changed or the lesson closed. */
export function useAutoplay(itemId: string | undefined): void {
  const { autoplay, play, stop } = useLessonAudio();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !autoplay || itemId === undefined) return;
    done.current = true;
    play(itemId);
  }, [autoplay, itemId, play]);
  useEffect(() => () => stop(), [stop]);
}
