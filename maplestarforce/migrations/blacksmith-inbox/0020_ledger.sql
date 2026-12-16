-- Private totals survive room expiry, and are removed with the profile.
CREATE TABLE blacksmith_ledger (
  profile_id TEXT NOT NULL REFERENCES blacksmith_profiles(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  day TEXT NOT NULL,
  label TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  spent INTEGER NOT NULL CHECK (spent >= 0),
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(profile_id, id)
);
