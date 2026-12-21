import { originalJob, validatedJob } from "./job-defaults.js";
import { buildCatalog, isRecipeId } from "./extra-recipes.js";

export class SettingsError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function sectionName(value) {
  if (value !== "ability" && value !== "recipes") throw new SettingsError(400, "관리 항목을 확인해 주세요.");
  return value;
}

export function settingsDocument(row) {
  if (!row) throw new SettingsError(503, "설정이 준비되지 않았습니다.");
  return { revision: row.revision, updatedAt: row.updated_at, entries: JSON.parse(row.entries) };
}

export function updateSettings(current, body) {
  const section = sectionName(body?.section);
  if (!Number.isSafeInteger(body.revision) || typeof body.id !== "string" || !Object.hasOwn(body, "value"))
    throw new SettingsError(400, "저장할 항목과 버전을 확인해 주세요.");
  if (body.revision !== current.revision)
    throw new SettingsError(409, "다른 창에서 설정이 변경되었습니다. 새로고침 후 다시 시도해 주세요.");
  const entries = { ...current.entries };
  let id = body.id;
  try {
    if (section === "ability") {
      const defaults = originalJob(id);
      const value = body.value === null ? defaults : validatedJob(body.value);
      if (JSON.stringify(value) === JSON.stringify(defaults)) delete entries[id];
      else entries[id] = value;
    } else {
      if (!id && body.value !== null) id = "custom_" + crypto.randomUUID().replaceAll("-", "");
      else if (!isRecipeId(id) || !Object.hasOwn(entries, id)) throw new RangeError("추가한 품목을 선택해 주세요.");
      if (body.value === null) delete entries[id];
      else {
        const value = body.value;
        if (!Array.isArray(value?.materials)) throw new RangeError("재료를 입력해 주세요.");
        const { name, skill, group, yield: count, success, fatigue, scissors, book, bookName, materials } = value;
        entries[id] = { name, skill, group, yield: count, success, fatigue, scissors, book,
          bookName: book === "none" ? "" : bookName,
          materials: materials.map(row => ({ name: row?.name, amount: row?.amount, price: row?.price ?? null })) };
      }
      buildCatalog(entries);
    }
    if (new TextEncoder().encode(JSON.stringify(entries)).length > 500000)
      throw new RangeError("등록한 데이터가 너무 큽니다.");
  } catch (error) {
    if (error instanceof RangeError) throw new SettingsError(400, error.message);
    throw error;
  }
  return { revision: current.revision + 1, updatedAt: new Date().toISOString(), entries, id };
}
