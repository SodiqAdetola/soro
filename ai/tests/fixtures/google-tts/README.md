# Google (Gemini API) text-to-speech fixtures (T245)

The adapter calls `generateContent` (`POST /v1beta/models/<model>:generateContent`), matching the
request AI Studio's "Get code" gives for the designed voices (decided by the maintainer
2026-12-05). These files are **constructed from Google's API reference** (aistudio.google.com/
api-reference/generate-content), except `response-recorded.json`:

- `request-tola.json`: the body the adapter must send for "ọkọ̀" in Tola's voice: the text alone (no
  style), `temperature` 1, `responseModalities: ["AUDIO"]` and the designed voice ID in
  `speechConfig.voiceConfig.voice`. No language code, sample rate or other setting.
- `response-ok.json`: headerless 16-bit PCM (`audio/L16;codec=pcm;rate=24000`; 0.4 s of a 220 Hz
  tone, not speech) with `usageMetadata`.
- `response-no-usage.json`: the same without `usageMetadata` (cost falls back to the clip length).
- `response-wav.json`: the audio as a WAV instead of raw PCM.
- `response-text-only.json`: a candidate with text and no audio.
- `error-400.json`: an error body in Google's usual API error shape.
- `response-recorded.json`: **recorded** from the first real `generateContent` call (2026-12-05,
  "ọkọ" in Tola's voice, no style), with only the audio replaced by a 0.4 s tone in the same format
  (provider audio never goes in this public repository). The real audio came back as `audio/wav`
  (24 kHz, 16-bit mono), not raw PCM; `usageMetadata` reports audio tokens in
  `candidatesTokensDetails` (`modality: "AUDIO"`).

Added for T300 and T301 (pronunciation settings, 2026-12-26):

- `request-tola-lesson.json`: the body for a lesson clip with a `lessonStyle`. Inline style text is
  read aloud by `gemini-3.8-flash-tts` (T301), so such a clip goes to the **Interactions API**
  (`POST /v1beta/interactions`): the transcript alone, the style only in a `speech_metadata`
  annotation, WAV at 24 kHz, the voice in `generation_config.speech_config`, `store: false`.
- `response-interactions-recorded.json`: **recorded** from a real Interactions call (2026-12-05,
  "ọkọ" in Tola's voice), restored from history for the lesson-style path; audio replaced by a tone.
- `response-lesson-recorded.json`: **recorded** in the T301 experiment, when the style was sent
  inline in a `generateContent` transcript (audio replaced by a tone). Its 331 audio tokens (about
  13 s for a 2 s clip) are the evidence that inline style text is spoken.
- No refusal was recorded for `speechConfig.languageCode`: the API accepted `yo-NG` in T301, so
  the refused-language-code test uses `error-400.json`.

History: the first paid calls (2026-12-05, earlier) used the Interactions API with a style prompt;
that recorded response was removed when the adapter moved to `generateContent`.
