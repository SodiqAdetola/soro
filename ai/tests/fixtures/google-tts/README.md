# Google (Gemini API) text-to-speech fixtures (T245)

**Constructed, not recorded** (2026-12-05). Google publishes no full text-to-speech response for the
Interactions API, and no paid call has been approved yet, so these files follow the shapes documented
on aistudio.google.com/docs/speech-generation and /api-reference/interactions-api:

- `request-tola.json`: the request body the adapter must send for "ọkọ̀" in Tola's voice.
- `response-ok.json`: a completed interaction whose `model_output` step holds a base64 WAV (0.4 s,
  24 kHz, mono, 16-bit; a 220 Hz tone, not speech) and a `usage` object.
- `response-no-usage.json`: the same without `usage` (cost falls back to the clip length).
- `response-no-audio.json`: a completed interaction with text and no audio.
- `error-400.json`: an error body in Google's usual API error shape (assumed; not documented for
  this endpoint).

**After the first approved live call**, save its real response (with the audio replaced by a short
tone, as here) as `response-recorded.json` and check the adapter against it.
