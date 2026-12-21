CREATE TABLE IF NOT EXISTS calculator_settings (
  section TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  entries TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT
);
INSERT OR IGNORE INTO calculator_settings (section) VALUES ('ability'), ('recipes');
