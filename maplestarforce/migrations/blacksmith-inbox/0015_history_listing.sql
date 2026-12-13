-- A NULL hidden flag distinguishes archives made before listing capture.
ALTER TABLE blacksmith_inbox_history ADD COLUMN discord_invite TEXT;
ALTER TABLE blacksmith_inbox_history ADD COLUMN promotion TEXT;
ALTER TABLE blacksmith_inbox_history ADD COLUMN listing_hidden INTEGER CHECK(listing_hidden IN (0,1));

-- The BEFORE DELETE trigger creates the archive only within the retention
-- window. Copy the final listing in the same transaction, never report data.
CREATE TRIGGER blacksmith_archive_listing_after_delete AFTER DELETE ON blacksmith_inboxes
BEGIN
  UPDATE blacksmith_inbox_history
  SET discord_invite=OLD.discord_invite, promotion=OLD.promotion, listing_hidden=OLD.listing_hidden
  WHERE id=OLD.id AND created_at=OLD.created_at;
END;
