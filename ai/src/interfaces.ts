// The provider-agnostic AI interfaces (contracts/ai-interface.md). Created early by T117 for the
// speech types only (decided 2026-11-29); T125 extended it with TextGenerator and TextToSpeech;
// the router, budget and task registry around them are in their own files.
//
// The frontend imports only types from here (`import type`), never provider adapters.

/** Who answered an AI call, and what it cost (contracts/ai-interface.md `Provenance`). */
export type AiCallProvenance = {
  provider: string;
  model: string;
  promptId?: string;
  promptVersion?: string;
  requestId: string;
  /** ISO 8601. */
  timestamp: string;
  costUsd: number;
  latencyMs: number;
};

export type AiError =
  | 'BUDGET_EXCEEDED'
  | 'PROVIDER_ERROR'
  | 'SCHEMA_INVALID'
  /** The answer was cut off at the model's output limit. Never retried: the same request would be
   * cut off, and charged, again. */
  | 'OUTPUT_TRUNCATED'
  | 'UNSUPPORTED_LANGUAGE'
  /** A speech input the provider or voice cannot take (for example phonemes). */
  | 'UNSUPPORTED_INPUT'
  /** A setting the provider has no control for (for example speaking rate on Gemini). */
  | 'UNSUPPORTED_SETTING';

export type AiResult<T> =
  | { ok: true; value: T; provenance: AiCallProvenance }
  /** `detail` is for the operator: never learner-facing, never a secret. */
  | {
      ok: false;
      error: AiError;
      detail?: string;
      provenance?: AiCallProvenance;
      /** OUTPUT_TRUNCATED only: the complete entries before the cut, valid against the schema. */
      partial?: T;
    };

/** Audio for one speech check. It is streamed to the provider and never stored (FR-026). */
export type AudioInput = {
  /** The recording, in memory only. */
  bytes: Uint8Array;
  mimeType: 'audio/mp4' | 'audio/wav' | 'audio/webm';
  sampleRateHz?: number;
};

/** Candidate text from a recogniser (sources a and b). */
export type SpeechCandidates = { candidates: string[] };

/** Per-word judgements against the expected phrases (source c, verification mode). */
export type SpeechVerification = {
  phraseIndex: number;
  words: { index: number; recognised: boolean }[];
};

/** The gateway's speech-to-text, used by `ai-gateway/speech-check` (research A11). Every provider
 * behind it is configured for zero retention and no training. */
export interface SpeechToText {
  transcribe(req: {
    audio: AudioInput;
    languageCode: string;
    zeroRetention: true;
  }): Promise<AiResult<SpeechCandidates>>;
  verify(req: {
    audio: AudioInput;
    expectedPhrases: string[];
    languageCode: string;
    zeroRetention: true;
  }): Promise<AiResult<SpeechVerification>>;
}

// --- The app's speech source (T117; research A11 "Sources") --------------------------------

/** Why speech checking cannot be used right now. Any of these skips or replaces the exercise
 * (FR-025), the same as "can't speak now". */
export type SpeechUnavailableReason =
  'micPermissionDenied' | 'offline' | 'localeUnsupported' | 'busy' | 'error';

export type SpeechAvailability =
  { available: true } | { available: false; reason: SpeechUnavailableReason };

/** A recording in progress. The source owns the audio: `discard()` deletes it, and is always
 * called once the attempt is judged, or abandoned (FR-026). Nothing is ever played back. */
export interface SpeechCapture {
  /** Stops recording. */
  stop(): Promise<void>;
  /** Deletes the recording (file or buffer). Safe to call more than once. */
  discard(): Promise<void>;
}

/** What a source returns for one attempt. The engine scores it per word
 * (`scoreSpeechCandidates` or `scoreVerifiedWords`). */
export type SpeechCheck =
  | { ok: true; kind: 'candidates'; candidates: string[] }
  | { ok: true; kind: 'verified'; verification: SpeechVerification }
  | { ok: false; reason: SpeechUnavailableReason };

/** One speech source behind the app's speaking exercises: `platform` (the device recogniser,
 * on-device only), `gatewayTranscribe` or `gatewayVerify` (through `ai-gateway/speech-check`).
 * The source is chosen per language in configuration (the signed `course-config.json`), never in
 * code. Microphone consent is checked by the app before any of these is called (FR-024). */
export interface SpeechSource {
  readonly kind: 'platform' | 'gatewayTranscribe' | 'gatewayVerify';
  /** Microphone permission, connectivity when the source needs it, and recogniser support for
   * the locale. Never prompts. */
  isAvailable(): Promise<SpeechAvailability>;
  /** Starts recording. */
  capture(): Promise<SpeechCapture>;
  /** Checks a stopped capture against the approved expected phrases. */
  check(
    capture: SpeechCapture,
    req: { expectedPhrases: string[]; languageCode: string },
  ): Promise<SpeechCheck>;
}

// --- Text generation and text-to-speech (T125; contracts/ai-interface.md) -----------------

/** Any schema with zod's `safeParse` shape. Output is validated against it. */
export type OutputSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

/** Drafting and checking for the content pipeline (`tools/` only). */
export interface TextGenerator {
  generate<T>(req: {
    task: string;
    /** The file `ai/prompts/<id>/<version>.md`. */
    promptRef: { id: string; version: string };
    input: Record<string, unknown>;
    /** Output is validated against it and retried at most twice, else SCHEMA_INVALID. */
    schema: OutputSchema<T>;
    languageCode: string;
  }): Promise<AiResult<T>>;
}

/** One voice from a language bundle's `tts.json` (the item's assigned voice, FR-106) with the
 * shared settings; nothing descriptive (character, role, design) is sent. */
export type TtsVoiceConfig = {
  provider: string;
  model: string;
  /** The provider's voice ID (for Google, a designed voice such as `voice_…`). */
  voiceId: string;
  /** A natural-language style sent with the line, or null. */
  style: string | null;
  /** For providers that have them; absent means the provider's default. */
  speakingRate?: number;
  pitch?: number;
  sampleRateHz: number;
  phoneticInput: { supported: boolean; formats: string[] };
  /** From tts.json's `pronunciation` (T300): 0 to 2, and a speech language code for providers
   * shown to accept one. */
  temperature?: number;
  speechLanguageCode?: string;
  /** Provider-specific settings, validated by the adapter's own schema. */
  providerSettings?: Record<string, unknown>;
};

/** What the provider is given (FR-084): the fully marked displayed text, or a phonetic
 * transcription. The displayed text itself never changes. */
/** What a provider speaks. `text`, when present, is what was spoken in place of the item's own
 * text: the item with its proper names in their marked form (added 2026-12-27). */
export type SpeechInput =
  { kind: 'text'; text?: string } | { kind: 'phonemes'; format: string; value: string };

export type SynthesizedAudio = {
  audio: Uint8Array;
  /** The master is uncompressed or lossless; `tools/` encodes the pack version. */
  mimeType: 'audio/wav' | 'audio/flac';
  sampleRateHz: number;
  characters: number;
};

/** `tools/` only: registered with `allowedCallers: ['tools']`, refused by the gateway. */
export interface TextToSpeech {
  synthesize(req: {
    /** What is spoken, NFC: the approved displayed text, or for a word clip that text inside the
     * language's carrier phrase (T300). */
    text: string;
    speechInput: SpeechInput;
    languageCode: string;
    /** A pronunciation-only instruction, for target-language lesson clips only (T300). */
    lessonStyle?: string;
    voice: TtsVoiceConfig;
  }): Promise<AiResult<SynthesizedAudio>>;
  /** An upper bound on one call's cost in USD, checked against the budget before the call. A
   * provider without it is treated as free (recorded fixtures). */
  estimateCostUsd?(req: { text: string; voice: TtsVoiceConfig; lessonStyle?: string }): number;
}
