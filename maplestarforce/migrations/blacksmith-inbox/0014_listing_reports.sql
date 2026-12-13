-- Owner edits never clear an administrator's restriction. Do not use the
-- application queue revision for moderation: new applications are unrelated.
ALTER TABLE blacksmith_inboxes ADD COLUMN listing_hidden INTEGER NOT NULL DEFAULT 0 CHECK(listing_hidden IN (0,1));
ALTER TABLE blacksmith_inboxes ADD COLUMN listing_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE blacksmith_inboxes ADD COLUMN listing_reviewed INTEGER NOT NULL DEFAULT 0;

CREATE TABLE blacksmith_listing_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inbox_id TEXT NOT NULL REFERENCES blacksmith_inboxes(id) ON DELETE CASCADE,
  listing_version INTEGER NOT NULL,
  reason TEXT NOT NULL,
  discord_invite TEXT NOT NULL,
  promotion TEXT NOT NULL,
  reported_at INTEGER NOT NULL,
  client_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  UNIQUE(inbox_id, listing_version, client_hash),
  UNIQUE(inbox_id, listing_version, ip_hash)
);
CREATE INDEX blacksmith_listing_report_queue ON blacksmith_listing_reports(inbox_id,id);
