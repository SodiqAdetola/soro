// The review screens' keyboard map (spec 002 T045; contracts/console-ui.md "Keyboard map"; FR-018).
// Shortcuts are off while a text field has focus, except Esc and Mod+Enter.
import { useEffect, useRef } from 'react';
import { isTyping } from '../ui/typing.ts';

export type ReviewAction =
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'approve' }
  | { kind: 'edit' }
  | { kind: 'reject' }
  | { kind: 'confirm' }
  | { kind: 'cancel' }
  | { kind: 'playPause' }
  | { kind: 'nextClip' }
  | { kind: 'previousClip' }
  | { kind: 'playAll' }
  | { kind: 'take'; n: number };

export type KeyLike = {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
};

/** The action a key press means on a review screen, or none. */
export function actionFor(e: KeyLike, mode: 'text' | 'audio'): ReviewAction | undefined {
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === 'Escape') return { kind: 'cancel' };
  if (e.key === 'Enter' && mod) return { kind: 'confirm' };
  if (isTyping(e.target) || mod || e.altKey) return undefined;
  switch (e.key) {
    case 'j':
    case 'ArrowDown':
      return { kind: 'next' };
    case 'k':
    case 'ArrowUp':
      return { kind: 'previous' };
    case 'a':
      return { kind: 'approve' };
    case 'r':
      return { kind: 'reject' };
    case 'e':
      return mode === 'text' ? { kind: 'edit' } : undefined;
  }
  if (mode !== 'audio') return undefined;
  if (e.key === ' ') return { kind: 'playPause' };
  if (e.key === 'ArrowRight') return { kind: 'nextClip' };
  if (e.key === 'ArrowLeft') return { kind: 'previousClip' };
  if (e.key === 'p') return { kind: 'playAll' };
  if (/^[1-9]$/.test(e.key)) return { kind: 'take', n: Number(e.key) };
  return undefined;
}

/** Calls `onAction` for each shortcut pressed on the page while `enabled`. */
export function useReviewKeys(
  mode: 'text' | 'audio',
  onAction: (action: ReviewAction) => void,
  enabled = true,
) {
  const handler = useRef(onAction);
  handler.current = onAction;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const action = actionFor(e, mode);
      if (!action) return;
      e.preventDefault();
      handler.current(action);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, enabled]);
}
