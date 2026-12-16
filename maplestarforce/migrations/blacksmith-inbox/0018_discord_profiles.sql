-- An opaque address survives the 12-hour room. No Discord token or numeric ID is stored.
CREATE TABLE blacksmith_profiles (
  id TEXT PRIMARY KEY,
  subject_hash TEXT NOT NULL UNIQUE,
  name TEXT,
  listing TEXT
);
CREATE TABLE blacksmith_profile_sessions (
  session_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES blacksmith_profiles(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX blacksmith_session_expiry ON blacksmith_profile_sessions(expires_at);
CREATE TABLE blacksmith_discord_states (
  state_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
ALTER TABLE blacksmith_inboxes ADD COLUMN profile_id TEXT REFERENCES blacksmith_profiles(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX blacksmith_one_profile_room ON blacksmith_inboxes(profile_id) WHERE profile_id IS NOT NULL;
CREATE TRIGGER blacksmith_profile_created AFTER INSERT ON blacksmith_inboxes
WHEN NEW.profile_id IS NOT NULL
BEGIN
  UPDATE blacksmith_profiles SET name=NEW.name,
    listing=CASE WHEN NEW.discord_invite IS NULL THEN listing ELSE json_patch(
      json_object('discord',NEW.discord_invite,'promotion',NEW.promotion),COALESCE(NEW.terms,'{}')
    ) END
  WHERE id=NEW.profile_id;
END;
