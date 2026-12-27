// Speaking availability in a lesson session (T116; FR-025, FR-027, FR-028, FR-032;
// contracts/engine-api.md "Lesson runner").
//
// Speaking is skipped for the whole attempt when the language has no speech source
// (`speechSource: "none"`, from the signed course configuration) or the learner has turned
// speaking off (`speakingEnabled: false`). During a lesson, `speechUnavailable()` (a denied
// microphone, no consent, no connection for a gateway source, an unsupported recogniser, or
// "can't speak now") skips it for the rest of the attempt. All three use the modality rules in
// modality.ts: a speaking exercise is replaced by a presentable (non-speaking) replacement, or
// removed, and recorded in `skipped`, never as an error.
import type { Modality, SpeechSourceKind } from '@soro/content-schema';

export type SpeakingOptions = {
  /** The language's speech source (data-model.md "Speech routing"). Defaults to available. */
  speechSource?: SpeechSourceKind;
  /** The speaking setting (FR-028). Defaults to true. */
  speakingEnabled?: boolean;
};

/** Whether the options rule out speaking for the whole attempt. */
export const speakingOff = (opts: SpeakingOptions): boolean =>
  opts.speechSource === 'none' || opts.speakingEnabled === false;

/** The modalities the options turn off for the whole attempt. */
export function modalitiesOff(opts: SpeakingOptions & { listeningEnabled?: boolean }): Modality[] {
  const off: Modality[] = [];
  if (opts.listeningEnabled === false) off.push('listening');
  if (speakingOff(opts)) off.push('speaking');
  return off;
}
