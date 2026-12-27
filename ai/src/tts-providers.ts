// The text-to-speech adapters `ai/` registers (contracts/ai-interface.md "TextToSpeech";
// contracts/language-bundle.md "tts.json"). A bundle's `tts.json` may name only these, or
// `"none"`; the bundle loader refuses any other name (`UNKNOWN_TTS_PROVIDER`). The adapters are
// T245 (google) and T246 (elevenlabs); until then only recorded-fixture providers are given to
// synthesis under these names, so no live call can be made. Which models list which languages is
// data in `ai/config/tts-providers.json` (T246), never code.
export const TTS_PROVIDERS: readonly string[] = ['google', 'elevenlabs'];
