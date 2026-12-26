// Synthesis routed by the bundle's `tts.json` (contracts/language-bundle.md "tts.json"; T244).
// The provider, model, voices and every setting are bundle data: switching provider or voice is a
// change to that file only, never to code. Each item is spoken by its assigned voice (FR-106,
// `voices.ts`), passed here by key. Refusals happen before any provider call. Callers go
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
  ttsVoiceFor,
  type TtsConfig,
} from '@soro/content-schema';

/** Text-to-speech adapters by registered name. Tests and fixture runs pass recorded fixtures. */
export type TtsProviders = Readonly<Record<string, TextToSpeech>>;

export type SynthesisError =
  | 'NO_TTS_PROVIDER'
  | 'VOICE_NOT_FOUND'
  | 'VOICE_NOT_CONFIRMED'
  | 'PROVIDER_NOT_REGISTERED'
  | 'TEXT_NOT_NFC'
  | AiError;

export type SynthesisResult =
  | { ok: true; value: SynthesizedAudio; provenance: AiCallProvenance }
  | { ok: false; error: SynthesisError; detail?: string; provenance?: AiCallProvenance };

export async function synthesizeFor(
  tts: TtsConfig,
  providers: TtsProviders,
  req: { text: string; speechInput: SpeechInput; voiceKey: string; lessonStyle?: string },
): Promise<SynthesisResult> {
  if (tts.provider === TTS_NO_PROVIDER) return { ok: false, error: 'NO_TTS_PROVIDER' };
  const voice = ttsVoiceFor(tts, req.voiceKey);
  if (!voice) return { ok: false, error: 'VOICE_NOT_FOUND' };
  if (voice.voiceId === TTS_VOICE_TO_CONFIRM) return { ok: false, error: 'VOICE_NOT_CONFIRMED' };
  if (!isNfc(req.text)) return { ok: false, error: 'TEXT_NOT_NFC' };
  const provider = Object.hasOwn(providers, voice.provider) ? providers[voice.provider] : undefined;
  if (!provider) return { ok: false, error: 'PROVIDER_NOT_REGISTERED' };
  return provider.synthesize({
    text: req.text,
    speechInput: req.speechInput,
    languageCode: tts.languageCode,
    ...(req.lessonStyle ? { lessonStyle: req.lessonStyle } : {}),
    voice,
  });
}
