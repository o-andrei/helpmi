-- What the online copy looked like when it was last seen, so only changes are sent.
-- name is the table and id of a row. synced_at is its updated_at at that moment, or '' when it must be sent again.
CREATE TABLE sync_items (
  name TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  synced_at TEXT NOT NULL
);
CREATE INDEX sync_items_id ON sync_items (id);
