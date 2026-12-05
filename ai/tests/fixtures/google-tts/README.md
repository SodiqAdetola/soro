# Google (Gemini API) text-to-speech fixtures (T245)

**Constructed from the documented shape, except `response-recorded.json`** (2026-12-05). Google publishes no full text-to-speech response for the
Interactions API, and no paid call has been approved yet, so these files follow the shapes documented
on aistudio.google.com/docs/speech-generation and /api-reference/interactions-api:

- `request-tola.json`: the request body the adapter must send for "ọkọ̀" in Tola's voice.
- `response-ok.json`: a completed interaction whose `model_output` step holds a base64 WAV (0.4 s,
  24 kHz, mono, 16-bit; a 220 Hz tone, not speech) and a `usage` object.
- `response-no-usage.json`: the same without `usage` (cost falls back to the clip length).
- `response-no-audio.json`: a completed interaction with text and no audio.
- `error-400.json`: an error body in Google's usual API error shape (assumed; not documented for
  this endpoint).

- `response-recorded.json`: **recorded** from the first real call (2026-12-05, `soro tts smoke`,
  "ọkọ" in Tola's voice), with only the audio replaced by a 0.4 s tone (provider audio never goes in
  this public repository). Unlike the documented shape, it has no `id`, no `user_input` step and no
  `sample_rate` on the audio, and it adds `service_tier`; its `usage` reports audio tokens under
  `output_tokens_by_modality` (`modality: "audio"`).
