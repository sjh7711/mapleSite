-- Match the newest active room for one verified IP, including legacy duplicates.
CREATE INDEX IF NOT EXISTS blacksmith_creator_ip_discovery
  ON blacksmith_inboxes(creator_ip_hash, created_at DESC, id DESC)
  WHERE creator_ip_hash IS NOT NULL;
