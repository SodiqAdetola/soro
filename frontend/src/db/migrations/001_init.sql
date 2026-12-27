-- 001_init: device tables (data-model.md §3 "Device data"; T046).
-- No table stores a date of birth (FR-044) or any recording (FR-026).
-- HLC columns are filled by the sync client (T072, T080); until then they may be NULL.

-- One row. The credential itself is in secure storage, never here.
CREATE TABLE identity (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  identity_id TEXT NOT NULL,
  is_anonymous INTEGER NOT NULL CHECK (is_anonymous IN (0, 1)),
  age_band TEXT CHECK (age_band IN ('13-17', 'adult')),
  reinstall_safe INTEGER NOT NULL DEFAULT 0 CHECK (reinstall_safe IN (0, 1)),
  device_id TEXT NOT NULL
);

-- One row, kept even when the learner is blocked (spec Assumptions). Only the result is stored.
CREATE TABLE age_screen (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  admitted INTEGER NOT NULL CHECK (admitted IN (0, 1)),
  band TEXT CHECK (band IN ('13-17', 'adult')),
  policy_version TEXT NOT NULL,
  country TEXT,
  at TEXT NOT NULL
);

-- Local copies of the server's grow-only sets.
CREATE TABLE completions (
  lesson_id TEXT PRIMARY KEY,
  hlc TEXT
);

CREATE TABLE unlocks (
  lesson_id TEXT PRIMARY KEY,
  hlc TEXT
);

-- In-progress lesson state (JSON: queue, answered, skipped modalities, position), written after
-- every answer (FR-036).
CREATE TABLE attempts (
  lesson_id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (json_valid(state)),
  hlc TEXT
);

-- Includes micConsent (never synced) and wifiOnly.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value)),
  hlc TEXT
);

-- Retried until the server acknowledges; never lost.
CREATE TABLE sync_outbox (
  op_id TEXT PRIMARY KEY,
  op TEXT NOT NULL CHECK (json_valid(op)),
  created_hlc TEXT NOT NULL,
  sent_at TEXT
);

-- Purged when learning events are turned off (FR-055).
CREATE TABLE event_outbox (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  props TEXT NOT NULL CHECK (json_valid(props)),
  client_at TEXT NOT NULL
);

-- Installed packs. Deleting a download removes the row and the directory, never progress (FR-039).
CREATE TABLE packs (
  pack_id TEXT PRIMARY KEY,
  pack_version INTEGER NOT NULL CHECK (pack_version >= 1),
  path TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  installed_at TEXT NOT NULL
);

-- Applied from the revision feed (FR-013).
CREATE TABLE withdrawn_items (
  item_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL
);

CREATE TABLE content_cursor (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO content_cursor (id, last_revision) VALUES (1, 0);

CREATE INDEX sync_outbox_unsent ON sync_outbox (sent_at) WHERE sent_at IS NULL;
