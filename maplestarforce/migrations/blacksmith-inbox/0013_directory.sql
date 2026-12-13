-- NULL means unlisted. Existing inboxes stay private until explicitly listed.
ALTER TABLE blacksmith_inboxes ADD COLUMN discord_invite TEXT;
ALTER TABLE blacksmith_inboxes ADD COLUMN promotion TEXT NOT NULL DEFAULT '';
