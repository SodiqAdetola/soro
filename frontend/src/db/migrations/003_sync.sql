-- 003_sync: device state for sync and content updates (data-model.md §3; T078, T080, T209).

-- One row: this device's sync identity and clock. `device_id` names the device in every HLC and
-- op (the identity row, T092, reuses it). `last_hlc` is the highest HLC this device has made or
-- seen, so new HLCs always follow it (engine hlcNow). `pull_cursor` is the `serverHlc` of the
-- last pull. All three are filled by the sync client.
CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  device_id TEXT,
  last_hlc TEXT,
  pull_cursor TEXT
);
INSERT INTO sync_state (id) VALUES (1);

-- Corrections from the revision feed waiting to be downloaded (research A7; FR-013, FR-059):
-- with Wi-Fi only on, corrected files wait for Wi-Fi; withdrawals never wait.
CREATE TABLE pending_pack_updates (
  pack_id TEXT PRIMARY KEY,
  revision INTEGER NOT NULL
);

-- The latest verified course outline fetched when online (T190). The file and signature are kept
-- as fetched and re-verified on every read, so a revoked key stops them being used.
CREATE TABLE fetched_outlines (
  course_id TEXT PRIMARY KEY,
  course_version TEXT NOT NULL,
  file TEXT NOT NULL,
  sig TEXT NOT NULL
);

CREATE INDEX sync_outbox_created ON sync_outbox (created_hlc);
