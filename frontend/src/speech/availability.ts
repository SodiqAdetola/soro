// Whether a speaking attempt can start (T117, T118; FR-024, FR-025; research A11 "Availability").
//
// In order: the language must have a usable speech source; the learner must have given
// microphone consent (otherwise the consent screen is shown first, FR-024); the microphone
// permission must be granted, asking once when the platform still allows it; and the source must
// report itself available (connectivity for a gateway source, recogniser support for the
// locale). Anything else means speech checking is unavailable, and the runner skips or replaces
// the speaking exercises (FR-025), the same as "can't speak now". Errors count as unavailable.
import type { SpeechSource, SpeechUnavailableReason } from '@soro/ai/interfaces';
import type { Microphone } from './microphone.ts';

export const MIC_CONSENT_SETTING_KEY = 'micConsent';
export const SPEAKING_SETTING_KEY = 'speaking';

export type SpeakingGate =
  | { state: 'ready' }
  | { state: 'needsConsent' }
  | { state: 'unavailable'; reason: SpeechUnavailableReason | 'noSource' };

export async function speakingGate(args: {
  source: SpeechSource | null;
  consented: boolean;
  microphone: Microphone;
}): Promise<SpeakingGate> {
  const { source, consented, microphone } = args;
  if (!source) return { state: 'unavailable', reason: 'noSource' };
  if (!consented) return { state: 'needsConsent' };
  try {
    let permission = await microphone.get();
    if (!permission.granted && permission.canAskAgain) permission = await microphone.request();
    if (!permission.granted) return { state: 'unavailable', reason: 'micPermissionDenied' };
    const available = await source.isAvailable();
    return available.available
      ? { state: 'ready' }
      : { state: 'unavailable', reason: available.reason };
  } catch {
    return { state: 'unavailable', reason: 'error' };
  }
}
