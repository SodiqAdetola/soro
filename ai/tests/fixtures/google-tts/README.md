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

History: the first paid calls (2026-12-05, earlier) used the Interactions API with a style prompt;
that recorded response was removed when the adapter moved to `generateContent`.
