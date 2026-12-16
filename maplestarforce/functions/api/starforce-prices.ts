import { adminFailure, adminJson } from "../_lib/starforce-admin";
import { refresh } from "../_lib/price-reports";
import { readPriceDocument } from "../_lib/starforce-prices";

export const onRequest: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (!["GET", "HEAD"].includes(request.method)) return adminJson({ ok: false }, 405, { Allow: "GET, HEAD" });
  try {
    const document = await readPriceDocument(env);
    // Low-traffic hours still prune expired samples on the next calculator visit.
    if (new URL(request.url).origin === "https://starforce.pages.dev" && env.STARFORCE_CONFIG) {
      waitUntil(refresh(env.STARFORCE_CONFIG).catch(() => console.warn("시세 통계 갱신 실패")));
    }
    const response = adminJson(document);
    response.headers.set("Cache-Control", "public, max-age=30, must-revalidate");
    response.headers.set("ETag", `"starforce-prices-${document.revision}"`);
    return request.method === "HEAD" ? new Response(null, response) : response;
  } catch (error) { return adminFailure(error); }
};
