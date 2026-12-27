// Undo for the last review decision (contracts/console-ui.md "Undo"; added 2026-12-27). A decision
// is held for a few seconds before it is sent to the bridge: Undo in that time means nothing was
// recorded, so approval records never show a decision reversed. Once sent, a decision is recorded
// and is changed only the usual way (a correction, or changes requested). Only one decision is
// held at a time: a new one, leaving the screen, or the time running out sends the held one. While
// one is held, closing the tab asks first.
import { useCallback, useEffect, useRef, useState } from 'react';

export type Held = {
  /** What the undo bar says while held ("Approving li.wA…"). */
  label: string;
  /** Sends the decision. */
  send: () => Promise<void>;
  /** Puts the screen back as it was before the decision. */
  restore: () => void;
};

export const UNDO_MS = 4000;

export function useUndoableDecision(windowMs: number = UNDO_MS) {
  const [held, setHeld] = useState<Held>();
  const ref = useRef<{ held: Held; timer: ReturnType<typeof setTimeout> } | undefined>(undefined);

  /** Sends the held decision now, if there is one. */
  const send = useCallback(() => {
    const cur = ref.current;
    if (!cur) return;
    clearTimeout(cur.timer);
    ref.current = undefined;
    setHeld(undefined);
    void cur.held.send();
  }, []);

  const hold = useCallback(
    (h: Held) => {
      send();
      if (windowMs <= 0) return void h.send();
      ref.current = { held: h, timer: setTimeout(send, windowMs) };
      setHeld(h);
    },
    [send, windowMs],
  );

  const undo = useCallback(() => {
    const cur = ref.current;
    if (!cur) return false;
    clearTimeout(cur.timer);
    ref.current = undefined;
    setHeld(undefined);
    cur.held.restore();
    return true;
  }, []);

  // Leaving the screen sends it; closing the tab asks first.
  useEffect(() => () => send(), [send]);
  useEffect(() => {
    if (!held) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [held]);

  return { held, hold, undo, send };
}
