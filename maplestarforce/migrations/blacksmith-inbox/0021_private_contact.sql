-- A non-null discord_invite grants directory visibility. Keep contact details
-- shared via an individual application link out of that column and out of quotes.
ALTER TABLE blacksmith_inboxes ADD COLUMN private_contact TEXT;
