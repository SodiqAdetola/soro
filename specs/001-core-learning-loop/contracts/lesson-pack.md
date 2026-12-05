# Contract: Lesson pack format and delivery

**Producer**: `tools/pack build`. **Consumer**: `frontend/` pack manager.
**Format version**: `pack-format: 1`.

## Layout

```text
<packId>@<packVersion>/
├── manifest.json
├── manifest.sig          # hex Ed25519 signature over canonical JSON (RFC 8785) of manifest.json
├── lesson.json           # { lesson, exercises, items, learningItems, tips }: the lesson, its
│                         #   exercises (plus their replacement exercises), the learning items
│                         #   they practise, its unit's Tips, and every item all of these use (NFC)
├── course-config.json    # { courseId, language: { profile, speech, audio }, baseLanguage: { profile },
│                         #   outline: { courseVersion, sections[] } },
│                         #   from the target and base languages' bundles (contracts/language-bundle.md)
└── media/
    ├── <sha256>.m4a      # AAC-LC mono 48 kbps (research A12)
    └── <sha256>.webp
```

## `manifest.json`

```json
{
  "packFormat": 1,
  "packId": "yo-from-en.u01.l01",
  "packVersion": 3,
  "courseId": "yo-from-en",
  "profile": { "languageCode": "yo", "version": "1.0.0" },
  "builtAt": "2026-11-28T12:00:00Z",
  "releaseKeyId": "rel-2026-01",
  "totalBytes": 712345,
  "files": [{ "path": "lesson.json", "sha256": "…", "bytes": 41000 }],
  "items": [{ "itemId": "yo.word.omo", "version": 2, "status": "approved", "origin": "aiDrafted",
               "policy": { "policyId": "yo.approval", "policyVersion": 1 } }]
}
```

- `packId` is `<courseId>.<unitId>.<lessonId>`. Every file except `manifest.json` and
  `manifest.sig` is listed in `files[]`, so the one signature also covers `course-config.json`
  (the signed course configuration, research A11). Media is content-addressed: an item's
  `mediaPath` in `lesson.json` is rewritten to `media/<sha256>.<ext>`.
- `packVersion` increases only when the pack's content changes. `soro pack build` records each
  pack's version and content hash in `pack-versions.json` in the course directory.
- `items[].policy` names the policy version the item was approved under (FR-064). It is
  recorded for audit. The device does not interpret it beyond checking that it is present.
- `course-config.json` carries the full target profile and speech route, whether the language has
  audio (`language.audio`, false when its `tts.json` provider is `"none"`, T234; absent in older
  configs, read as true), and the full base-language profile, used to grade typed base-language answers. `verifyPack` rejects it
  (`COURSE_CONFIG_INVALID`) unless `language.profile` has the `languageCode` and `version` that
  `manifest.profile` names, and unless `outline` places the pack's lesson in its unit. `outline` is
  the whole course (sections with `order` and `cefrLevel`; units with `order`, `stage`, `canDo`,
  `tipIds` and lesson IDs in order, from `course.json`; never `cefrRef`), so the course screen
  works offline (FR-005, FR-074). **Amended 2026-11-30**: each outline unit also carries its
  `scenario` (`{itemId, version, text}`, covered by the manifest like `canDo`), `spineUnitId`,
  `points`, `keyPhraseIds` and `reviewLessonId`; each section its `jumpAheadLessonId` and (added
  2026-12-04) its `reviewLessonId`, the section review node; and the
  outline the spine's `settings.bands`, `settings.jumpAhead` and `settings.sectionReview`
  (data-model.md `Spine.settings`). So the goal, scenario, score, milestone
  card and jump-ahead entry all work offline (FR-088, FR-100 to FR-102). `tipIds` lets the course screen offer a unit's Tips, or say
  they need downloading, before any of its lessons is installed (T205; added 2026-11-29). Each unit's `canDo` is `{itemId, version, text}`, copied from its approved can-do item,
  and those items are listed in `items[]` so the one signature covers them (amended 2026-11-29). When online, a newer standalone outline may replace it
  (T190). Until T164 the build reads profiles from `content/profiles/<code>.json`
  (decided 2026-11-28; the profile part of T172/T173 brought forward for US1).
- `lesson.json` `learningItems` holds every learning item the lesson's exercises practise, so
  the runner can show meanings and record per-item outcomes offline (FR-071, FR-073). `tips`
  holds every Tip of the lesson's unit, so Tips are available offline from any lesson of the unit
  (FR-072). Their items are in `items` and in the manifest like any other. It also holds the unit's
  key phrases (learning items, meanings and clips), so the guidebook is available offline (FR-094).
- **Review and jump-ahead packs** (2026-11-30): a review node, a section review node (added
  2026-12-04) and a jump-ahead test are packs like any lesson. `exercises` is the whole pool; the
  device chooses from it. Pools hold only their own unit's or section's items: the earlier-units
  part of a review is chosen on the device from earlier units' packs already installed, so review
  packs are no bigger for it (FR-095; amended 2026-12-04). `packId` of a section review node
  or a jump-ahead test is `<courseId>.<sectionId>.<lessonId>`, and it carries no Tips. The 3 MB limit
  applies.
- **Kept and restored** (FR-039, FR-105; 2026-12-04): the device never deletes an installed pack on
  its own. When online, it re-downloads in the background any missing pack of a completed unit
  (its core lessons and review node) through the same `pack-download-url` path, with Range resume,
  verification and atomic install, honouring Wi-Fi only, and skipping packs the learner deleted on
  that device (data-model.md `pack_deletions`).
- Pack format 1 is amended in place, because no pack has been released yet.
- Signing keys and rotation: [docs/dev/content-signing.md](../../../docs/dev/content-signing.md)
  (R-16).

## Rules the device enforces

1. The signature must verify against one of the trusted public keys that ship in the app (R-16).
   Otherwise the pack is rejected. Revoked keys are never trusted.
2. Every file's SHA-256 must match the manifest. Otherwise the pack stays in staging and is
   retried.
3. Every item must have `status: "approved"` and a `policy` reference in the manifest. Every item in
   `lesson.json` must be approved, not withdrawn, carry an approval record, and be listed in the
   manifest at the same version. The device never branches on the approver's kind (FR-064). Items in the
   local `withdrawn_items` are never presented, and exercises that depend on them are skipped
   (FR-013); the pack itself is still installed.
   **Audio coverage (FR-082; T236)**: every learning-item form, and every target-language prompt,
   option (tiles included) and Tip example, has its clip in the pack: an `audio` item named by
   the text item's `audioItemId` (or a Tip example block's `audioItemId`), whose text equals the
   text item's after NFC. One form has one clip. A prompt with a blank (`___`) is not spoken and
   needs none (`audioRequiredItemIds`, `checkAudioCoverage` in `content-schema/src/audio-coverage.ts`).

`verifyPack` (`content-schema/src/pack-verify.ts`) implements rules 1–3 and returns one of these
error codes: `MANIFEST_INVALID`, `UNKNOWN_KEY`, `SIGNATURE_INVALID`, `FILE_MISSING`,
`UNLISTED_FILE`, `SIZE_MISMATCH`, `HASH_MISMATCH`, `LESSON_INVALID`, `COURSE_CONFIG_INVALID`,
`ITEM_NOT_APPROVED`, `ITEM_NOT_IN_MANIFEST`, `APPROVAL_RECORD_MISSING`, `APPROVAL_RECORD_MISMATCH`,
`AUDIO_MISSING`, `AUDIO_INVALID` (the clip is not audio, or says other text) and
`AUDIO_DUPLICATE` (one form with two clips). `LESSON_INVALID` also
covers a `lesson.json` whose exercises practise a learning item it does not carry, that lacks a
Tip its unit lists in the outline, or whose learning items or Tips reference an item not in
`items`; `COURSE_CONFIG_INVALID` covers an outline `canDo` item missing from the manifest or
listed there at a different version. The device does not
re-run the teach-before-test check; it trusts the signed build for that.
4. A pack is moved from `.staging/` into place with a single directory rename. It is never
   partly installed (FR-038).
5. Downloads use HTTP Range requests to resume. Files whose hash already matches are not fetched
   again (FR-060).

## Course outline file (T190; added 2026-11-29)

`soro pack build` also writes the course outline on its own, next to the packs, at
`outlines/<courseId>@<courseVersion>/`:

- `outline.json`: `{outlineFormat: 1, courseId, releaseKeyId, builtAt, outline, items}`.
  `outline` is exactly the `outline` in the packs' `course-config.json`; `items` lists every
  can-do item it carries as `{itemId, version, status: "approved"}`, as a manifest does.
- `outline.sig`: the Ed25519 signature over its canonical JSON, by the same release key.

`verifyOutlineFile` (`content-schema/src/pack-verify.ts`) checks it with the trusted keys and
returns `OUTLINE_INVALID`, `UNKNOWN_KEY` or `SIGNATURE_INVALID`; every outline can-do item must be
listed in `items` at its version. `soro content verify` checks every outline file too. When
online the app fetches the newest outline (`latest_outline`), verifies it, stores it, and
re-verifies it on every read; it is used when it is newer than the outline inside the installed
packs, so newly added lessons appear before they are downloaded. Offline, or when it does not
verify, the pack outline is used.

## Delivery endpoints

Endpoints are served by `backend/` (see [backend-api.md](./backend-api.md)):

- `list_packs(courseId)` returns the latest version of each pack, with `totalBytes`: the size of
  every file including `manifest.json` and `manifest.sig`, which is what a download fetches. This
  is how download sizes are shown before download (FR-059).
- `pack-download-url({packId, packVersion, paths})` returns short-lived (300 s) signed URLs for
  the requested files. The device asks for `manifest.json` and `manifest.sig` first, then only
  for the files it does not already have with the right hash (FR-060). Signed URLs honour HTTP
  Range requests (research "R-06 results"), so the pack manager resumes each file from its size on
  disk. `pack-download-url({courseId, courseVersion, paths})` does the same for an outline file.
- `latest_outline(courseId)` returns `{courseId, courseVersion}` of the newest outline, or null.
- `content_updates(sinceRevision)` returns the revision feed, at most 1000 entries per call.

## Build-time rules (`tools/pack build`)

The build fails if any of these hold:

- an item is not approved, or is withdrawn;
- an item's approval record is missing, or is not valid under the policy version in force when it
  was approved (`isApprovalValid`, data-model.md "ApprovalRecord"). The check reads the policy
  history from the item's language bundle. It applies the same rule whatever the approver kind,
  and items approved under an earlier policy version stay packable (FR-064);
- the target language's bundle fails to load, or has no profile or no approval policy (FR-066);
- text is not NFC;
- a core lesson has fewer than 10 or more than 15 exercises, or a review or jump-ahead pool breaks
  its limits (data-model.md "Lesson"), including a jump-ahead pool with fewer than `presentCount`
  reading/writing exercises;
- a generated exercise differs from what `soro course generate` produces from the same data
  (`GENERATED_STALE`), or uses a template version not approved in `content/templates/templates.json`
  (`TEMPLATE_NOT_APPROVED`) (FR-092);
- a unit's scenario is missing, not approved, not base-language text (`SCENARIO_INVALID`) or over
  200 grapheme clusters, or a key phrase's items are not approved (FR-088, FR-094);
- a listening exercise has no `accessibleAlternative`;
- a typed exercise has an accepted answer longer than 200 characters, which the answer field could
  not take (`ANSWER_TOO_LONG`, FR-098; decided 2026-12-04);
- an audio-dependent speaking exercise (`listenRepeat`, `dialogueRespond`) has no
  `replacementExerciseId`, or its replacement depends on hearing audio;
- the pack's `totalBytes` is over 3 MB (a warning above 2.5 MB);
- an item has no provenance;
- a learning-item form, or a target-language prompt, option, tile or Tip example, has no approved
  clip with matching text (`AUDIO_MISSING`, `AUDIO_INVALID`), or one form has two different clips
  (`AUDIO_DUPLICATE`) (FR-082; T236). Each packed text item's clip is packed with it. A prompt
  with a blank needs none. A language with no text-to-speech provider (`tts.json`
  `provider: "none"`, T234) is exempt, and must have no listening exercises
  (`LISTENING_WITHOUT_TTS`) and no audio items (`AUDIO_WITHOUT_TTS`);
- the course breaks the curriculum structure or teach before test: any violation returned by
  `checkCurriculum` (data-model.md "Teach-before-test check"; FR-069 to FR-072). Each is reported
  with its code, lesson, exercise and learning item. The build passes `sentences` and the spine, so
  the build-only codes (`SPINE_UNIT_UNKNOWN`, `SPINE_UNIT_TWICE`, `SPINE_ORDER`,
  `ITEM_WITHOUT_SENTENCE`, `SENTENCE_ITEM_LATER`, `RECYCLE_UNUSED`) run here; `content verify` runs every other code
  over what the packs carry. A missing spine or `sentences.json` fails the build. A unit with no `canDoItemId`, or whose
  can-do item is not approved, also fails, and so does one whose can-do item is not
  base-language text (`CAN_DO_INVALID`);
- an exercise introduces a learning item without listing the item's `meaningItemId` in
  `dependsOnItemIds` (`DEPENDS_ON_INCOMPLETE`), so withdrawing the meaning skips the exercise;
- a Tip's title or explanation is not base-language text, an example is not target-language text,
  an example's audio is not an audio item, or an explanation is over 400 grapheme clusters
  (`TIP_INVALID`, counted with `Intl.Segmenter`);
- with `--env prod`: a section's `designHash` is not a hash its plan section was approved at, or
  its spine section or the spine `settings` were never approved (`DESIGN_NOT_APPROVED`, FR-087;
  data-model.md `DesignApproval`; approval is per section, so editing another section does not
  block this one); a unit has no spot check covering its introduced items, sentences and clips
  (`SPOT_CHECK_MISSING`), or has gained any since (`SPOT_CHECK_STALE`, FR-097); the course is under `content/fixtures/`, an item was approved by
  `fixture-reviewer`, the language is a `zz-*` synthetic language, the bundle uses a `testOnly`
  validator adapter, a validator references a resource whose licence audit is not `cleared`
  (FR-068), or the signing key is not an `active` key in `content/keys/release-keys.json`.

The build **warns**, without failing, when a core lesson after the course's first unit has under
30% of its exercises practising earlier units' items (`RECYCLE_SHARE`, FR-104; added 2026-12-04;
under 30% over a unit's core lessons together fails the build).

The build **warns**, without failing, when a unit's exercise mix doesn't follow its stage
(FR-004): a `recognition` unit where most exercises are recall or production, or a `production`
unit where most are recognition. Recognition and recall use the exercise demand in data-model.md
"Exercise demand", the same mapping the teach-before-test check uses.
