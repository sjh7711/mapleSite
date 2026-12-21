import { readCalculatorSettings } from "../_lib/calculator-settings";
import { adminFailure, adminJson, requireDatabase } from "../_lib/starforce-admin";
import { SettingsError, sectionName } from "../../src/shared/calculator-settings.js";

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    if (request.method !== "GET") return adminJson({ ok: false }, 405, { Allow: "GET" });
    const section = sectionName(new URL(request.url).searchParams.get("section"));
    const result = await readCalculatorSettings(requireDatabase(env), section);
    return adminJson(result, 200, { "Cache-Control": "public, max-age=30, must-revalidate" });
  } catch (error) {
    if (error instanceof SettingsError) return adminJson({ error: error.message }, error.status);
    return adminFailure(error);
  }
};
