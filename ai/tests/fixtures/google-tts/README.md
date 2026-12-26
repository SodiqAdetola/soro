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

Added for T300 (pronunciation settings, 2026-12-26):

- `request-tola-lesson.json`: the body for a target-language lesson clip: the lesson style line, a
  blank line, then the text (a form in the carrier phrase), at `temperature` 0.5.
- `response-lesson-recorded.json`: **recorded** from a real lesson-style call in the T301
  listening experiment (`soro tts experiment --record-fixtures`), audio replaced by a tone.
- No refusal was recorded for `speechConfig.languageCode`: the API accepted `yo-NG` in the T301
  experiment, so the refused-language-code test uses `error-400.json`.
- The recorded lesson-style response has 331 audio tokens (about 13 s) for a 2 s carrier clip:
  with this prompt format the model **read the lesson style aloud** (T301). No language sets
  `lessonStyle` until a format that is not spoken is found.

History: the first paid calls (2026-12-05, earlier) used the Interactions API with a style prompt;
that recorded response was removed when the adapter moved to `generateContent`.
