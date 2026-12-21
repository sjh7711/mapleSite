import { adminFailure, adminJson, requireAdmin } from "../../_lib/starforce-admin";
import { dashboard, priceHistory, productionDb } from "../../_lib/price-reports";

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    await requireAdmin(request,env);
    if (request.method !== "GET") return adminJson({ok:false},405,{Allow:"GET"});
    const params = new URL(request.url).searchParams;
    const db = productionDb(request,env);
    if (params.has("item") || params.has("tool")) return adminJson(await priceHistory(db,params));
    return adminJson(await dashboard(db,params.get("date") ?? "live"));
  } catch (error) { return adminFailure(error); }
};
