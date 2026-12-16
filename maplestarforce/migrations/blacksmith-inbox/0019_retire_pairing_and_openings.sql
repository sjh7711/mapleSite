-- Retire announcements and all one-time device grants without touching owner or profile sessions.
DROP TRIGGER blacksmith_opening_created;
DROP TABLE blacksmith_openings;
ALTER TABLE blacksmith_inboxes DROP COLUMN linked_hash;
ALTER TABLE blacksmith_inboxes DROP COLUMN pairing_hash;
ALTER TABLE blacksmith_inboxes DROP COLUMN pairing_until;
