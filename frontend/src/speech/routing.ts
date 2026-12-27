// Speech routing (T117; research A11; data-model.md "Speech routing"). The source comes from the
// signed `course-config.json` (`language.speech`), so the app knows it offline and cannot be
// talked into another one. Each source adapter is registered here only once R-05 selects it
// (T120 platform, T121/T122 gateway). Until then no adapter exists, and a route naming an
// unbuilt source behaves exactly like `source: "none"`: no speaking exercises, and no
// speak-instead-of-typing (FR-025).
import type { SpeechSource } from '@soro/ai/interfaces';
import type { SpeechRoute, SpeechSourceKind } from '@soro/content-schema';

export type SpeechAdapterKind = SpeechSource['kind'];
export type SpeechAdapters = Partial<
  Record<SpeechAdapterKind, (route: SpeechRoute) => SpeechSource>
>;

/** The adapters built so far. R-05 (T119) has not selected a source yet, so there are none. */
export const SPEECH_ADAPTERS: SpeechAdapters = {};

/** The speech source for a course, or null when it has none (or its adapter is not built). */
export function resolveSpeechSource(
  route: SpeechRoute,
  adapters: SpeechAdapters = SPEECH_ADAPTERS,
): SpeechSource | null {
  if (route.source === 'none') return null;
  const make = adapters[route.source];
  return make ? make(route) : null;
}

/** The source kind the lesson session is told about: `none` without a usable source. */
export const sessionSpeechSource = (source: SpeechSource | null): SpeechSourceKind =>
  source ? source.kind : 'none';
