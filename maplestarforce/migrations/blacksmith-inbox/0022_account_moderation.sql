-- Report snapshots outlive the room, without retaining reporter IP or browser hashes.
CREATE TABLE blacksmith_report_history (
  id INTEGER PRIMARY KEY,
  inbox_id TEXT NOT NULL,
  source_name TEXT NOT NULL,
  subject_hash TEXT,
  reason TEXT NOT NULL,
  discord_invite TEXT NOT NULL,
  promotion TEXT NOT NULL,
  terms TEXT,
  reported_at INTEGER NOT NULL,
  reviewed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX blacksmith_report_time ON blacksmith_report_history(reported_at);
CREATE INDEX blacksmith_report_room ON blacksmith_report_history(inbox_id, id);
-- Old reports did not capture the account at submission. Never infer it retrospectively.
INSERT INTO blacksmith_report_history(id,inbox_id,source_name,reason,discord_invite,promotion,terms,reported_at,reviewed)
  SELECT r.id,b.id,b.name,r.reason,r.discord_invite,r.promotion,r.terms,r.reported_at,r.id<=b.listing_reviewed
  FROM blacksmith_listing_reports r JOIN blacksmith_inboxes b ON b.id=r.inbox_id;
CREATE TRIGGER blacksmith_archive_report AFTER INSERT ON blacksmith_listing_reports
BEGIN
  INSERT INTO blacksmith_report_history(id,inbox_id,source_name,subject_hash,reason,discord_invite,promotion,terms,reported_at)
    SELECT NEW.id,b.id,b.name,p.subject_hash,NEW.reason,NEW.discord_invite,NEW.promotion,NEW.terms,NEW.reported_at
    FROM blacksmith_inboxes b LEFT JOIN blacksmith_profiles p ON p.id=b.profile_id WHERE b.id=NEW.inbox_id;
END;
CREATE TRIGGER blacksmith_review_reports AFTER UPDATE OF listing_reviewed ON blacksmith_inboxes
BEGIN
  UPDATE blacksmith_report_history SET reviewed=1 WHERE inbox_id=NEW.id AND id<=NEW.listing_reviewed;
END;

CREATE TABLE blacksmith_account_blocks (
  id TEXT PRIMARY KEY,
  subject_hash TEXT NOT NULL,
  source_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  blocked_at INTEGER NOT NULL,
  expires_at INTEGER,
  released_at INTEGER
);
CREATE INDEX blacksmith_account_status ON blacksmith_account_blocks(subject_hash,released_at,expires_at);
CREATE INDEX blacksmith_account_time ON blacksmith_account_blocks(blocked_at);
-- Administrative closure and session revocation commit together with the block.
CREATE TRIGGER blacksmith_revoke_account AFTER INSERT ON blacksmith_account_blocks
BEGIN
  DELETE FROM blacksmith_profile_sessions WHERE profile_id=(SELECT id FROM blacksmith_profiles WHERE subject_hash=NEW.subject_hash);
  UPDATE blacksmith_inboxes SET termination_reason='admin'
    WHERE profile_id=(SELECT id FROM blacksmith_profiles WHERE subject_hash=NEW.subject_hash);
  UPDATE blacksmith_report_history SET reviewed=1 WHERE subject_hash=NEW.subject_hash AND reviewed=0;
  DELETE FROM blacksmith_inboxes WHERE profile_id=(SELECT id FROM blacksmith_profiles WHERE subject_hash=NEW.subject_hash);
END;
