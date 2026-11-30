# Yoruba text-to-speech blind check (R-13)

See [../README.md](../README.md) for the steps.

- **Candidates** (`candidates.json`): Google Gemini-TTS (primary) and ElevenLabs Eleven v3
  (fallback, not subscribed). **TODO (maintainer)**: supply `voiceName` for both; until then it
  reads `TO_CONFIRM`.
- **Test set** (`test-set.json`): **deferred until after Phase 8c** (decided 2026-11-30): it is
  built from the approved Yoruba syllabus, so that it tests real items. The starter set here is
  **not verified**. It holds only the tone minimal pairs and
  triples named in tasks.md T135. Still to add, and verify, before rating: underdot pairs (e/ẹ,
  o/ọ, s/ṣ) as isolated words and in sentences, the tone groups in sentences, and ordinary words
  and sentences from the first unit.
- **Pass bar** (`bar.json`): **fixed by the maintainer, 2026-11-30**: tone accuracy ≥ 0.95, vowel
  (underdot) accuracy ≥ 0.95, mean naturalness ≥ 3.5, mean clarity at 0.7× ≥ 4.0, and the hard
  gate (no minimal-pair item wrong).
- **Cost**: Google is approved within the $5 a month cap (2026-11-30); the eval is estimated at
  under $1. The maintainer confirms the price in the Google Cloud console before the first paid
  call.
