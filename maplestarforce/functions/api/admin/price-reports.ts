import { adminFailure, adminJson, requireAdmin } from "../../_lib/starforce-admin";
import { dashboard, productionDb } from "../../_lib/price-reports";

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    await requireAdmin(request,env);
    if (request.method !== "GET") return adminJson({ok:false},405,{Allow:"GET"});
    const date = new URL(request.url).searchParams.get("date") ?? "live";
    return adminJson(await dashboard(productionDb(request,env),date));
  } catch (error) { return adminFailure(error); }
};
