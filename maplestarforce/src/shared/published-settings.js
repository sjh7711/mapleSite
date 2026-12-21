import { publicApiPath } from "./public-api-path.js";

export const updateKey = section => "maplestarforce:defaults:" + section;
export function settingsUrl(section, admin = false) {
  return publicApiPath(admin ? "admin/calculator-settings" : "calculator-settings") + "?section=" + section;
}

// 적용 중인 목표와 공유 링크는 그대로 두고 다음 프리셋 선택에만 사용한다.
export async function publishedSettings(section, parse) {
  const key = updateKey(section) + ":cache";
  try {
    const response = await fetch(settingsUrl(section), {
      credentials: "omit", cache: "no-cache", signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error();
    const { entries } = await response.json();
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw new Error();
    const result = parse(entries);
    try { localStorage.setItem(key, JSON.stringify(entries)); } catch {}
    return result;
  } catch {
    try { return parse(JSON.parse(localStorage.getItem(key) ?? "{}")); }
    catch { return parse({}); }
  }
}
