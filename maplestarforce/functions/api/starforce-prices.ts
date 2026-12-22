import { adminFailure, adminJson } from "../_lib/starforce-admin";
import { readPriceDocument } from "../_lib/starforce-prices";

let nextPrune=0;
export const onRequest: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (!["GET", "HEAD"].includes(request.method)) return adminJson({ ok: false }, 405, { Allow: "GET, HEAD" });
  try {
    const document = await readPriceDocument(env);
    // Keep the previous 96-hour retention rule while D1 ages out. No new
    // reports go into D1. This bounded cleanup retires after the cutover.
    const now=Date.now();
    if (new URL(request.url).origin==="https://starforce.pages.dev" && now<Date.UTC(2026,11,29)
        && env.STARFORCE_CONFIG && now>=nextPrune) {
      nextPrune=now+3600000;
      waitUntil(env.STARFORCE_CONFIG.prepare("DELETE FROM price_report_samples WHERE time<=?")
        .bind(now-96*3600000).run().catch(()=>{ nextPrune=Date.now()+60000; }));
    }
    const response = adminJson(document);
    response.headers.set("Cache-Control", "public, max-age=30, must-revalidate");
    response.headers.set("ETag", `"starforce-prices-${document.revision}"`);
    return request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) { return adminFailure(error); }
};
