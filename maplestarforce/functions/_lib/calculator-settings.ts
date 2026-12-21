import { settingsDocument } from "../../src/shared/calculator-settings.js";

// 기존 D1에도 첫 조회 시 새 설정만 추가한다. 두 탭이 동시에 열려도 저장값을 덮어쓰지 않는다.
export async function readCalculatorSettings(db: D1Database, section: string) {
  const query = db.prepare("SELECT revision, entries, updated_at FROM calculator_settings WHERE section = ?").bind(section);
  try {
    const row = await query.first();
    if (row) return settingsDocument(row);
  } catch (error) {
    if (!String(error).includes("no such table: calculator_settings")) throw error;
  }
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS calculator_settings (section TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0, entries TEXT NOT NULL DEFAULT '{}', updated_at TEXT)"),
    db.prepare("INSERT OR IGNORE INTO calculator_settings (section) VALUES ('ability'), ('recipes')"),
  ]);
  return settingsDocument(await query.first());
}
