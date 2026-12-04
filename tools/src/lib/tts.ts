// Synthesis routed by the bundle's `tts.json` (contracts/language-bundle.md "tts.json"; T244).
// The provider, model, voice and every setting are bundle data: switching provider or voice is a
// change to that file only, never to code. Refusals happen before any provider call. Callers go
// through the generation cache (`audio-cache.ts`, T247), never straight here, so a provider is
// called only for a new fingerprint.
import type {
  AiCallProvenance,
  AiError,
  SpeechInput,
  SynthesizedAudio,
  TextToSpeech,
} from '@soro/ai';
import {
  isNfc,
  TTS_NO_PROVIDER,
  TTS_VOICE_TO_CONFIRM,
  ttsVoiceOf,
  type TtsConfig,
} from '@soro/content-schema';

/** Text-to-speech adapters by registered name. Tests and fixture runs pass recorded fixtures. */
export type TtsProviders = Readonly<Record<string, TextToSpeech>>;

export type SynthesisError =
  'NO_TTS_PROVIDER' | 'VOICE_NOT_CONFIRMED' | 'PROVIDER_NOT_REGISTERED' | 'TEXT_NOT_NFC' | AiError;

export type SynthesisResult =
  | { ok: true; value: SynthesizedAudio; provenance: AiCallProvenance }
  | { ok: false; error: SynthesisError; provenance?: AiCallProvenance };

export async function synthesizeFor(
  tts: TtsConfig,
  providers: TtsProviders,
  req: { text: string; speechInput: SpeechInput },
): Promise<SynthesisResult> {
  const voice = ttsVoiceOf(tts);
  if (!voice || tts.provider === TTS_NO_PROVIDER) return { ok: false, error: 'NO_TTS_PROVIDER' };
  if (voice.voiceName === TTS_VOICE_TO_CONFIRM) return { ok: false, error: 'VOICE_NOT_CONFIRMED' };
  if (!isNfc(req.text)) return { ok: false, error: 'TEXT_NOT_NFC' };
  const provider = Object.hasOwn(providers, voice.provider) ? providers[voice.provider] : undefined;
  if (!provider) return { ok: false, error: 'PROVIDER_NOT_REGISTERED' };
  return provider.synthesize({
    text: req.text,
    speechInput: req.speechInput,
    languageCode: tts.languageCode,
    voice,
  });
}
