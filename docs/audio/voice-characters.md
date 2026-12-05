# Voice characters

Soro's target-language audio is spoken by a small cast of **voice characters** (FR-106). Each is a
designed voice on Google's Gemini API (`gemini-3.8-flash-tts`) in the soro Google Cloud project,
listed in the language bundle's `tts.json` (`content/languages/<code>/tts.json`). Every
learning-item form and every sentence is given one character, chosen from its item ID and balanced
across the cast, and keeps that character for every later version of its clip (T298). There is one
clip per item, whatever the number of characters.

Decided by the maintainer on 2026-12-05. All three Yoruba voices passed the maintainer's informal
tone test (ọkọ / ọkọ̀ / ọkọ́ against oko). The formal blind check of the real clips (T135) is still
required before release.

## Yoruba

Style for all three, sent with every line: **"Speak clearly and naturally, at a slightly slow pace."**

| Key    | Character | Role            | Voice ID             | Voice                                                 |
| ------ | --------- | --------------- | -------------------- | ----------------------------------------------------- |
| `tola` | Tola      | London cousin   | `voice_hnw6tcazuaqa` | male; MLE English accent, native Yoruba accent        |
| `kemi` | Kẹ́mi      | New York friend | `voice_wmcmaeay74ry` | female; New York English accent, native Yoruba accent |
| `bisi` | Bísí      | native tutor    | `voice_zhc5qgocq71n` | female; Nigerian accent                               |

### Tola

- **Key**: `tola`
- **Role**: the learner's London cousin.
- **Voice ID**: `voice_hnw6tcazuaqa` (created in the soro Google Cloud project).
- **Design description** (the exact text given to voice design):

  > A cheerful, easy-going Nigerian-British man, 21, born and raised in south London (Peckham) to Nigerian parents. Speaks English with a pure Multicultural London English (MLE) accent: relaxed, rhythmic, youthful London street speech, with no Nigerian accent in his English. When he speaks Yoruba, he switches naturally to a native Yoruba accent, with correct pronunciation and accurate tones, as he grew up speaking it at home. Upbeat, warm and funny, like a favourite cousin.

- **Design settings**: model `gemini-3.8-flash-tts`; gender male; language code `yo`.
- **Reference clip**: `soro-content/audio/voices/tola/reference.wav` (private repository).

### Kẹ́mi

- **Key**: `kemi`
- **Role**: the learner's New York friend.
- **Voice ID**: `voice_wmcmaeay74ry` (created in the soro Google Cloud project).
- **Design description** (the exact text given to voice design):

  > A bright, confident Nigerian-American woman, 23, born and raised in New York City (Brooklyn) to Nigerian parents. Speaks English with a pure New York accent, with no Nigerian accent in her English. When she speaks Yoruba, she switches naturally to a native Yoruba accent, with correct pronunciation and accurate tones, as she grew up speaking it at home. Lively, warm and encouraging, like a best friend cheering you on.

- **Design settings**: model `gemini-3.8-flash-tts`; gender female; language code `yo`.
- **Reference clip**: `soro-content/audio/voices/kemi/reference.wav` (private repository).

### Bísí

- **Key**: `bisi`
- **Role**: a native Yoruba tutor.
- **Voice ID**: `voice_zhc5qgocq71n` (created in the soro Google Cloud project).
- **Design description** (the exact text given to voice design):

  > A warm, patient Nigerian woman, 30, a native Yoruba speaker born and raised in Lagos, who works as a Yoruba teacher. Speaks English with a clear, educated Nigerian accent. Speaks Yoruba crisply and correctly, with a natural native accent, correct pronunciation and accurate tones, at a calm, slightly slow pace. Kind, encouraging and clear, like a favourite tutor.

- **Design settings**: model `gemini-3.8-flash-tts`; gender female; language code `yo`.
- **Reference clip**: `soro-content/audio/voices/bisi/reference.wav` (private repository).

## Keeping the voices (T299)

Google deletes a designed (stored) voice after **one year without use**. Each synthesis resets
the clock, so a voice is at risk only during a long pause in content production. A project can
hold at most 200 stored voices.

For each voice we keep:

1. Its **design description** and settings, above, exactly as given to voice design.
2. A **reference sample clip** in the private `soro-content` repository at
   `audio/voices/<key>/reference.wav`: the `sample_audio` voice design returned, or a clip of the
   tone test (ọkọ, ọkọ̀, ọkọ́, oko) in that voice. These are provider output and never go in this
   public repository.

To check that a voice still exists: `GET https://generativelanguage.googleapis.com/v1beta/voices/<voice ID>`
with the API key in `x-goog-api-key`. It costs nothing.

## Recreating a voice

1. Create a new voice with the same design description and settings: in Google AI Studio (voice
   design), or `POST /v1beta/voices` with
   `{"store": true, "voice": {"model": "gemini-3.8-flash-tts", "type": "prompted", "display_name": "<Character>", "gender": "…", "language_code": "…", "prompted": {"input": "<design description>"}}}`.
2. **It may sound slightly different.** Compare it with the reference clip and run the tone test
   (ọkọ / ọkọ̀ / ọkọ́ / oko) before using it. If it fails, adjust the description and try again;
   record the new description here.
3. Put the new voice ID in `tts.json` under the same `key` (never a new key: the key is what
   items are assigned to, so every item keeps its character). Record the old and new IDs here.
4. Run `soro audio regenerate --language <code> --where voice=<old voice ID>` (T249). It makes a new
   version of each clip in that voice, which is reviewed and approved like any other version. The
   old approved clips stay in packs until then.
5. Replace the reference clip in `soro-content`.

## Changing the cast

- **Adding a character**: add an entry to `voices` with a new key. Only the items it takes over
  (about 1 in N) are assigned to it, and only when their clips are next generated; existing clips
  keep their recorded voice.
- **Removing a character**: remove its entry. Only its items move, to the remaining voices, and
  their clips are regenerated and approved again.
- Editing a character's name, role or design reference changes no clip.

## Future: English lines

The characters will later also speak English lines outside lessons (for example in onboarding or
encouragement). That is a future spec; nothing is built for it now.
