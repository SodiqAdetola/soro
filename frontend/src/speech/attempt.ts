// One speaking attempt (T118; FR-022, FR-026). Tap to start recording, tap again to stop; the
// source then checks the capture against the approved expected phrases. The capture is
// discarded as soon as it has been checked, whatever the result, and also when the learner
// leaves mid-recording: recordings are used only to judge the current answer and are never
// played back, stored or shared (FR-026). A failed capture or check means speech checking is
// unavailable (FR-025).
import { networkSensitive } from '../net/sensitive.ts';
import type { SpeechCapture, SpeechCheck, SpeechSource } from '@soro/ai/interfaces';
import { useCallback, useEffect, useRef, useState } from 'react';

export type SpeechProps = {
  source: SpeechSource;
  /** The target language's code, sent with the check. */
  languageCode: string;
  /** Speech checking failed or is unavailable: the runner skips or replaces speaking (FR-025). */
  onUnavailable: () => void;
};

export type SpokenCheck = Extract<SpeechCheck, { ok: true }>;
export type AttemptPhase = 'idle' | 'recording' | 'checking';

export function useSpeechAttempt(
  speech: SpeechProps | undefined,
  expectedPhrases: readonly string[],
  onResult: (check: SpokenCheck) => void,
) {
  const [phase, setPhase] = useState<AttemptPhase>('idle');
  const capture = useRef<SpeechCapture | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      const c = capture.current;
      capture.current = null;
      if (c) void c.stop().finally(() => c.discard());
    };
  }, []);

  const toggle = useCallback(async () => {
    if (!speech || phase === 'checking') return;
    if (phase === 'idle') {
      try {
        capture.current = await speech.source.capture();
        if (live.current) setPhase('recording');
      } catch {
        capture.current = null;
        speech.onUnavailable();
      }
      return;
    }
    const c = capture.current;
    capture.current = null;
    if (!c) return;
    setPhase('checking');
    let result: SpeechCheck;
    try {
      await c.stop();
      result = await networkSensitive(() =>
        speech.source.check(c, {
          expectedPhrases: [...expectedPhrases],
          languageCode: speech.languageCode,
        }),
      );
    } catch {
      result = { ok: false, reason: 'error' };
    } finally {
      await c.discard();
    }
    if (!live.current) return;
    setPhase('idle');
    if (result.ok) onResult(result);
    else speech.onUnavailable();
  }, [speech, phase, expectedPhrases, onResult]);

  return { phase, toggle };
}
