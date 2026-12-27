-- 004_identity: device state for identity and accounts (data-model.md §3; T092, T096, T101).

-- The signed-in account's email, shown on the account screen. NULL for an anonymous identity.
ALTER TABLE identity ADD COLUMN email TEXT;

-- When the account invitation was last shown (FR-042): never again until more units are complete
-- than `units_completed` was then. Device-only; one row.
CREATE TABLE invitation_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  shown_count INTEGER NOT NULL DEFAULT 0,
  units_completed INTEGER NOT NULL DEFAULT 0,
  last_shown_at TEXT
);

-- Sign-out and deletion remove the account's data from the device (FR-047, FR-048), including
-- the otherwise append-only per-item history. They insert this row inside their transaction; at
-- every other time a delete still aborts.
CREATE TABLE wipe_guard (
  id INTEGER PRIMARY KEY CHECK (id = 1)
);

DROP TRIGGER item_outcomes_append_only_delete;
CREATE TRIGGER item_outcomes_append_only_delete
BEFORE DELETE ON item_outcomes
WHEN NOT EXISTS (SELECT 1 FROM wipe_guard)
BEGIN
  SELECT RAISE(ABORT, 'item_outcomes is append-only');
END;
