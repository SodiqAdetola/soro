# Speech-checking evaluation (R-05, T119)

This folder holds the **code** for the speech-checking evaluation: the per-language eval runner,
the scoring against `engine/speech/`, and the manifest format. It never holds recordings.

## The recordings are test data, never shipped

R-05 compares speech sources on recordings of real people: about 150 learner-style recordings per
language (heritage and non-heritage learners, varied accents), labelled per word, plus native
speakers saying clearly different phrases and deliberately mispronounced or substituted words.
This is allowed by the 2026-11-29 decision: "no native-speaker recordings" covers **lesson audio
only** (all lesson audio is AI-generated text-to-speech, R-13). Evaluation recordings are test
data. They are never packed, shipped to learners or used to generate content.

## Storage: outside this public repository

- **This repository is public.** No recording, transcript of a recording session, speaker name,
  contact detail or consent form may be committed here. Git ignores audio files under `evals/`
  (`.gitignore`).
- Recordings live in the **private content repository** (`soro-content`, T157) under
  `evals/speech/<languageCode>/recordings/`, or in a private storage bucket in the UK or EU with
  access limited to the maintainer. Whichever is used is recorded below.
- This folder refers to recordings only through a manifest (`<languageCode>/manifest.json`) of
  pseudonymous IDs: `{ clipId, speakerId, expectedPhrase, wordLabels[], kind }`, where `kind` is
  `learner`, `nativeDifferent` or `nativeMispronounced`. The eval runner reads the audio from the
  private location given by an environment variable (`SORO_SPEECH_EVAL_DIR`).
- Any third-party speech corpus (for example ÌròyìnSpeech) is cleared by R-19 (T179) first, and
  is stored and referenced the same way.

## Consent: written, per speaker, before recording

These terms were accepted by the maintainer on 2026-11-29 and go to the legal review (T148). **No
one is recorded until T148 signs them off.**

Every speaker gives **written consent before any recording is made**. The consent form states:

1. what is recorded (the phrases they will read or say) and why (to test how well apps check
   spoken Yoruba);
2. that the recordings are test data only: never published, never shipped in the app, never used
   to train or fine-tune a model, and never sent to a provider that retains audio or trains on it
   (R-05's zero-retention rule applies to evaluation runs too);
3. who can access them (the maintainer only) and where they are stored (above);
4. how long they are kept (until R-05 and its re-runs for this language are finished, and at most
   two years), and that they are then deleted;
5. that the speaker can withdraw at any time, and their recordings are then deleted within 30
   days;
6. that the speaker is 18 or over (no recordings of minors).

Signed forms are kept with the recordings, outside this repository. The manifest records only
each speaker's pseudonymous ID and the date of consent. A clip whose speaker has no recorded
consent is not evaluated.

## Status

| Language | Storage location | Speakers with consent | Clips | R-05 status        |
| -------- | ---------------- | --------------------- | ----- | ------------------ |
| `yo`     | not chosen yet   | 0                     | 0     | not started (T119) |
