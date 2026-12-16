-- Existing rooms keep their legacy access policy until closure.
ALTER TABLE blacksmith_inboxes ADD COLUMN device_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blacksmith_inboxes ADD COLUMN linked_hash TEXT;
ALTER TABLE blacksmith_inboxes ADD COLUMN pairing_hash TEXT;
ALTER TABLE blacksmith_inboxes ADD COLUMN pairing_until INTEGER;
ALTER TABLE blacksmith_inboxes ADD COLUMN terms TEXT;
ALTER TABLE blacksmith_inboxes ADD COLUMN terms_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE blacksmith_requests ADD COLUMN conditions TEXT;
ALTER TABLE blacksmith_requests ADD COLUMN quote TEXT;
ALTER TABLE blacksmith_applicant_blocks ADD COLUMN conditions TEXT;
ALTER TABLE blacksmith_applicant_blocks ADD COLUMN quote TEXT;
ALTER TABLE blacksmith_listing_reports ADD COLUMN terms TEXT;
ALTER TABLE blacksmith_inbox_history ADD COLUMN terms TEXT;
CREATE TRIGGER blacksmith_history_terms AFTER DELETE ON blacksmith_inboxes
BEGIN
  UPDATE blacksmith_inbox_history SET terms=OLD.terms WHERE id=OLD.id AND created_at=OLD.created_at;
END;
CREATE TRIGGER blacksmith_terms_revision AFTER UPDATE OF terms,listing_hidden ON blacksmith_inboxes
WHEN NEW.terms IS NOT OLD.terms OR NEW.listing_hidden<>OLD.listing_hidden
BEGIN
  UPDATE blacksmith_inboxes SET terms_version=terms_version+1 WHERE id=NEW.id;
END;
CREATE TABLE blacksmith_openings (
  id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  creator_hash TEXT NOT NULL UNIQUE, ip_hash TEXT NOT NULL UNIQUE,
  starts_at INTEGER NOT NULL, terms TEXT, opened_id TEXT REFERENCES blacksmith_inboxes(id) ON DELETE CASCADE
);
CREATE TRIGGER blacksmith_opening_created AFTER INSERT ON blacksmith_inboxes
BEGIN
  UPDATE blacksmith_openings SET opened_id=NEW.id
  WHERE creator_hash=NEW.creator_hash AND name=NEW.name AND opened_id IS NULL;
END;
DROP VIEW blacksmith_request_records;
CREATE VIEW blacksmith_request_records AS
  SELECT id,inbox_id,nickname,items,item_count,status,created_at,version,completed_at,
    NULL AS blocked_at,(applicant_hash IS NOT NULL OR submitter_ip_hash IS NOT NULL) AS can_block,conditions,quote
  FROM blacksmith_requests
  UNION ALL
  SELECT request_id,inbox_id,COALESCE(nickname,'이전 차단 신청'),items,COALESCE(item_count,0),
    'blocked',COALESCE(created_at,blocked_at),COALESCE(version,0),NULL,blocked_at,0,conditions,quote
  FROM blacksmith_applicant_blocks;
DROP TRIGGER blacksmith_archive_before_delete;
CREATE TRIGGER blacksmith_archive_before_delete BEFORE DELETE ON blacksmith_inboxes
WHEN OLD.expires_at > CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)-259200000
BEGIN
  INSERT INTO blacksmith_inbox_history (
    id,name,created_at,expires_at,ended_at,retain_until,end_reason,
    last_submitted_at,last_completed_at,waiting,working,done,request_count,item_count
  ) SELECT OLD.id,OLD.name,OLD.created_at,OLD.expires_at,
    MIN(OLD.expires_at,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)),
    MIN(OLD.expires_at,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER))+259200000,
    CASE WHEN OLD.expires_at<=CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)
      THEN 'expired' ELSE OLD.termination_reason END,
    OLD.last_submitted_at,OLD.last_completed_at,
    COALESCE(SUM(status='waiting'),0),COALESCE(SUM(status='working'),0),COALESCE(SUM(status='done'),0),
    COUNT(*),COALESCE(SUM(item_count),0)
    FROM blacksmith_request_records WHERE inbox_id=OLD.id;

  -- One bounded page per 20 applications, rather than a duplicate write per
  -- equipment item. The 48 KB input limit keeps a page below D1's row limit.
  INSERT INTO blacksmith_inbox_history_pages(inbox_id,page,requests)
    SELECT OLD.id,CAST(position/20 AS INTEGER),json_group_array(json_object(
      'id',id,'nickname',nickname,'itemCount',item_count,'status',status,
      'createdAt',created_at,'editCount',version,'blockedAt',blocked_at,'items',json(items),'conditions',conditions,'quote',quote
    )) FROM (
      SELECT id,nickname,item_count,status,created_at,version,items,blocked_at,conditions,quote,
        ROW_NUMBER() OVER (ORDER BY created_at ASC,id ASC)-1 AS position
      FROM blacksmith_request_records WHERE inbox_id=OLD.id
      ORDER BY created_at ASC,id ASC
    ) GROUP BY CAST(position/20 AS INTEGER);
END;
