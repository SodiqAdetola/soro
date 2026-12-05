-- 005_review: device state for Phase 8e (data-model.md §3; T296, T280, T285).

-- Packs the learner deleted on this device (FR-105): the background restore skips them. Cleared
-- when the learner downloads the pack again. Lost on reinstall, so a reinstall restores
-- everything completed.
CREATE TABLE pack_deletions (
  pack_id TEXT PRIMARY KEY,
  at TEXT NOT NULL
);

-- Problem reports waiting to be sent (FR-098; T280). `payload` is exactly what the report sheet
-- showed. When sent, the payload is cleared and the ID replaced by a random value; the row stays
-- until its day ends, only to count the device's 20 a day.
CREATE TABLE report_outbox (
  report_id TEXT PRIMARY KEY,
  payload TEXT,
  day TEXT NOT NULL
);

-- Milestone cards already shown (FR-101; T285). Device-only.
CREATE TABLE milestones_seen (
  course_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (course_id, section_id)
);
