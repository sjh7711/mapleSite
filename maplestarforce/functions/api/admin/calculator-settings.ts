import { readCalculatorSettings } from "../../_lib/calculator-settings";
import { adminFailure, adminJson, readAdminJson, requireAdmin, requireDatabase, requireSameOrigin } from "../../_lib/starforce-admin";
import { SettingsError, sectionName, updateSettings } from "../../../src/shared/calculator-settings.js";

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    await requireAdmin(request, env);
    const section = sectionName(new URL(request.url).searchParams.get("section"));
    const db = requireDatabase(env);
    const current = await readCalculatorSettings(db, section);
    if (request.method === "GET") return adminJson(current);
    if (request.method !== "POST") return adminJson({ ok: false }, 405, { Allow: "GET, POST" });
    requireSameOrigin(request);
    const data = await readAdminJson(request);
    const next = updateSettings(current, { ...Object(data), section });
    const result = await db.prepare(
      "UPDATE calculator_settings SET entries=?, revision=?, updated_at=? WHERE section=? AND revision=?",
    ).bind(JSON.stringify(next.entries), next.revision, next.updatedAt, section, current.revision).run();
    if (result.meta.changes !== 1) throw new SettingsError(409, "다른 창에서 설정이 변경되었습니다. 다시 불러와 주세요.");
    return adminJson(next);
  } catch (error) {
    if (error instanceof SettingsError) return adminJson({ error: error.message }, error.status);
    return adminFailure(error);
  }
};
