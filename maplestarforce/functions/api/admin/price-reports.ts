import { adminFailure, adminJson, requireAdmin } from "../../_lib/starforce-admin";
import { readReports, transferSamples } from "../../_lib/price-reports";

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  try {
    await requireAdmin(request,env);
    if (request.method === "POST") return await transferSamples(request,env);
    if (request.method !== "GET") return adminJson({ok:false},405,{Allow:"GET"});
    return await readReports(request,env);
  } catch (error) { return adminFailure(error); }
};
