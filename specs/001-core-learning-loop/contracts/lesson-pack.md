# Contract: Lesson pack format and delivery

**Producer**: `tools/pack build`. **Consumer**: `frontend/` pack manager.
**Format version**: `pack-format: 1`.

## Layout

```text
<packId>@<packVersion>/
├── manifest.json
├── manifest.sig          # Ed25519 over canonical JSON (RFC 8785) of manifest.json
├── lesson.json           # Lesson + Exercises + text ContentItems (NFC)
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
  "items": [{ "itemId": "yo.word.omo", "version": 2, "status": "approved", "origin": "aiDrafted" }]
}
```

## Rules the device enforces

1. The signature must verify against one of the trusted public keys that ship in the app (R-16).
   Otherwise the pack is rejected.
2. Every file's SHA-256 must match the manifest. Otherwise the pack stays in staging and is
   retried.
3. Every item must have `status: "approved"`, and no item may be in the local `withdrawn_items`.
   Exercises that depend on a withdrawn item are skipped (FR-013).
4. A pack is moved from `.staging/` into place with a single directory rename. It is never
   partly installed (FR-038).
5. Downloads use HTTP Range requests to resume. Files whose hash already matches are not fetched
   again (FR-060).

## Delivery endpoints

Endpoints are served by `backend/` (see [backend-api.md](./backend-api.md)):

- `list_packs(courseId)` returns the manifest summary for each pack, including `totalBytes`.
  This is how download sizes are shown before download (FR-059).
- `pack_download_url(packId, packVersion)` returns a short-lived signed URL for each file.
- `content_updates(sinceRevision)` returns the revision feed.

## Build-time rules (`tools/pack build`)

The build fails if any of these hold:

- an item is not approved, or is withdrawn;
- text is not NFC;
- a lesson has fewer than 10 or more than 15 exercises;
- a listening exercise has no `accessibleAlternative`;
- an audio-dependent speaking exercise (`listenRepeat`, `dialogueRespond`) has no
  `replacementExerciseId`, or its replacement depends on hearing audio;
- the pack's `totalBytes` is over 3 MB (a warning above 2.5 MB);
- an item has no provenance.

The build **warns**, without failing, when a unit's exercise mix doesn't follow its stage
(FR-004): a `recognition` unit where most exercises are recall or production, or a `production`
unit where most are recognition.
