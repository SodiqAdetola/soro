-- 002_curriculum: per-item history and Tips seen (data-model.md §3; FR-071 to FR-073; T203).
-- No column holds answer text or audio: only IDs, outcomes and dimension IDs (FR-073).

-- Append-only per-item history. One row per practised learning item per answer attempt, written
-- in the same transaction as the attempt (FR-036). `hlc` is filled by the sync client (T080,
-- T209), which also sets `synced` once the server acknowledges the row.
CREATE TABLE item_outcomes (
  outcome_id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  learning_item_id TEXT NOT NULL,
  outcome TEXT NOT NULL
    CHECK (outcome IN ('correct', 'acceptedWithDifferences', 'incorrect', 'skipped')),
  dimension_ids TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(dimension_ids)),
  input_kind TEXT NOT NULL CHECK (input_kind IN ('typed', 'tiles', 'selected', 'spoken')),
  hlc TEXT,
  synced INTEGER NOT NULL DEFAULT 0 CHECK (synced IN (0, 1))
);

-- Rows are never changed, except `hlc` and `synced` by the sync client; never deleted.
CREATE TRIGGER item_outcomes_append_only_update
BEFORE UPDATE OF outcome_id, attempt_id, course_id, lesson_id, exercise_id, learning_item_id,
  outcome, dimension_ids, input_kind ON item_outcomes
BEGIN
  SELECT RAISE(ABORT, 'item_outcomes is append-only');
END;

CREATE TRIGGER item_outcomes_append_only_delete
BEFORE DELETE ON item_outcomes
BEGIN
  SELECT RAISE(ABORT, 'item_outcomes is append-only');
END;

CREATE INDEX item_outcomes_seen ON item_outcomes (course_id, learning_item_id);
CREATE INDEX item_outcomes_unsynced ON item_outcomes (synced) WHERE synced = 0;

-- Device-only: stops a unit-start Tip reappearing (FR-072). Not synced.
CREATE TABLE tips_seen (
  tip_id TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
