# Contract: `ai/` provider-agnostic interface

The interface is consumed by `backend/functions/ai-gateway` (at runtime) and by `tools/` (when
drafting and checking content). `engine/` and `frontend/` MUST NOT import `ai/` provider
adapters. The frontend calls the gateway only through the backend contract.

```ts
interface TextGenerator {
  generate<T>(req: {
    task: TaskId;                 // e.g. 'draft.item', 'draft.sentence', 'check.toneDiacritics'
    promptRef: { id: string; version: string };   // file in ai/prompts/<id>/<version>.md
    input: Record<string, unknown>;
    schema: ZodType<T>;           // from content-schema; output validated, retried ≤2, else error
    languageCode: string;
  }): Promise<AiResult<T>>;
}

interface SpeechToText {
  // Source (b): candidate text, scored per word by engine/speech
  transcribe(req: { audio: AudioInput; languageCode: string; zeroRetention: true })
    : Promise<AiResult<{ candidates: string[] }>>;
  // Source (c): verification mode, with per-word judgements against the expected phrases
  verify(req: { audio: AudioInput; expectedPhrases: string[]; languageCode: string; zeroRetention: true })
    : Promise<AiResult<{ phraseIndex: number; words: { index: number; recognised: boolean }[] }>>;
}
// The frontend's platform recogniser (source a) implements the same transcribe shape on the device.
// The frontend imports only these types, never provider adapters.

// tools/ only (decided 2026-11-29): registered with allowedCallers: ['tools'], refused by the
// gateway. Adapters: ai/src/providers/google/tts.ts, ai/src/providers/elevenlabs/tts.ts.
interface TextToSpeech {
  synthesize(req: {
    text: string;                       // what is spoken, NFC: the approved displayed text, or for a
                                        // word clip that text inside the carrier phrase (T300)
    speechInput:                        // FR-084; what the provider is actually given
      | { kind: 'text' }                // the fully marked text above (default)
      | { kind: 'phonemes'; format: string; value: string };
    languageCode: string;
    lessonStyle?: string;               // T300: target-language lesson clips only, never base-language lines
    voice: TtsVoiceConfig;              // the item's assigned voice (FR-106) with the shared settings:
                                        // { provider, model, voiceId, style, sampleRateHz,
                                        //   phoneticInput, speakingRate?, pitch?, temperature?,
                                        //   speechLanguageCode?, providerSettings? }
  }): Promise<AiResult<{ audio: Uint8Array; mimeType: 'audio/wav' | 'audio/flac'; sampleRateHz: number; characters: number }>>;
  // Optional: an upper-bound cost for one call, checked against the budget before the call.
  estimateCostUsd?(req: { text: string; voice: TtsVoiceConfig }): number;
}
// Google (T245; decided 2026-12-05): the Gemini API's generateContent, matching AI Studio's
// "Get code" (POST https://generativelanguage.googleapis.com/v1beta/models/<model>:generateContent,
// key in `x-goog-api-key` from GEMINI_API_KEY): the text alone, `temperature` (tts.json
// `pronunciation`, default 1), `responseModalities: ["AUDIO"]`, the designed voice ID in
// speechConfig.voiceConfig.voice, speechConfig.languageCode only when `pronunciation.languageCode`
// is set, and nothing else (no voice style or sample rate).
// With a lessonStyle (T300; amended after T301, 2026-12-26: inline style text is spoken): POST
// .../v1beta/interactions with the text alone as the transcript and the style only in its
// `speech_metadata` annotation (`input[0].content[0].annotations[0].style`), WAV at the bundle's
// rate, the voice in generation_config.speech_config[0].voice, store false. Style text never
// appears in any transcript. A lessonStyle with a language code or a temperature other than 1 is
// refused (not documented or verified there). The 16-bit PCM returned is wrapped as a
// 24 kHz mono WAV master. Calls are spaced under the project's requests a minute, and a 429 is
// retried. Prices and the rate limit are data in ai/config/tts-providers.json.
// The master is uncompressed or lossless; tools/ encodes the pack version (AAC-LC .m4a, research A12).
// Which models list which languages, and which phoneme formats they accept, is data in
// ai/config/tts-providers.json, never code.

type AiResult<T> =
  | { ok: true; value: T; provenance: Provenance }
  | { ok: false; error: 'BUDGET_EXCEEDED' | 'PROVIDER_ERROR' | 'SCHEMA_INVALID' | 'UNSUPPORTED_LANGUAGE'
      | 'UNSUPPORTED_INPUT' | 'UNSUPPORTED_SETTING'; detail?: string; provenance?: Provenance };

type Provenance = {
  provider: string; model: string;
  promptId?: string; promptVersion?: string;
  requestId: string; timestamp: string;   // ISO 8601
  costUsd: number; latencyMs: number;
};
```

## Drafting tasks (stage 2; amended 2026-11-30, FR-090)

| Task | Drafts | Input |
|---|---|---|
| `draft.item` | for each target item: form (unless the plan fixes it), meaning, accepted meanings, reviewer note | the approved plan unit's target items, the profile rules, approved items already known |
| `draft.sentence` (version 2 onward) | sentences with translation and the target items each uses | the unit's can-do goal, scenario and **approved** items, the plan unit's **recycled items** (FR-104; each must appear in at least one sentence; amended 2026-12-04), and earlier units' approved items. From version 6 (2026-12-28), earlier units' items only when recycled; also the profile's `conversation` rules, the unit's existing sentences and what its coverage still needs, in batches of 10; output may be a two-line exchange (`reply`) |
| `draft.alternatives` (version 2 onward) | accepted answers for an item or sentence, in one direction | the sentence or item, and the items the learner knows |

`draft.distractors` is retired: options come from approved items at generation (FR-092). Its prompt
file stays, because locked versions are never deleted. No task drafts an exercise, chooses a
target item or sets order. Drafting refuses a unit whose plan section, or its spine section, is not
approved as it stands (`DESIGN_NOT_APPROVED`; approval is per section). All of these tasks are
`tools`-only and produce `drafted` items. Drafts are written to the private content repository, never
to this one (contracts/tools-cli.md "Private content").

## Rules

- **Routing**: `ai/config/routing.json` holds the default `task → {provider, model}` map. A language
  bundle's `ai-routing.json` overrides it per task for that language
  ([language-bundle.md](./language-bundle.md)). Swapping a provider is a configuration change plus
  an eval run. Engine and frontend code never changes.
  - Speech routing lives in the bundle's `speech.json`, not here. It is copied into the signed
    course configuration for the app (research A11), and reaches the gateway through
    `languages.generated.json`.
  - Every provider used by `gatewayTranscribe` or `gatewayVerify` MUST be configured for zero
    retention and no training. The router refuses a provider entry without
    `zeroRetention: true`.
- **Task registry**: `ai/tasks.ts` declares each task's flags,
  `{learnerFacing, producesTargetLanguage, allowedCallers: ['tools'|'gateway']}`.
  - The gateway refuses any task where `learnerFacing && producesTargetLanguage`, unless the task
    is marked `composedFromApprovedComponents` (Principle IV).
  - Every launch task is either tools-only, or is speech-check, which produces no target-language
    output for learners.
- **Prompts**: once a prompt version has been used, it is immutable. Its frontmatter declares
  `task`, `version`, `outputSchema`, `languageCodes` and `changelog`.
- **Cost**: every call appends to the cost log (`ai_calls` in the backend, a JSONL file in
  `tools/`). Budget limits come from `ai_budgets` or `tools/` configuration, and the guard fails
  closed when they are exceeded.
- **Secrets**: provider keys are read from environment variables only: Supabase secrets for the
  gateway, and developer-machine or CI secrets for `tools/`. CI fails if a key-like string is
  committed (secret scanning).
- **Text-to-speech** is generated only by `tools/` in the content pipeline, through the
  generation cache (a provider is called only for a new fingerprint). Each call is logged with
  the clip fingerprint; a cache hit costs nothing and is logged as a reuse.
- **Tests**: adapters are tested against recorded fixtures. In CI, `AI_LIVE=0` is enforced and a
  network guard fails any live call.
