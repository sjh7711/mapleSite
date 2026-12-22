import { adminFailure, adminJson, readAdminJson, requireSameOrigin } from "../../_lib/starforce-admin";
import { limit, productionDb, record, refresh, type Report } from "../../_lib/price-reports";
import { validate } from "../../_lib/price-report-validation";

export const onRequest: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  try {
    const db = productionDb(request,env);
    if (request.method !== "POST") return adminJson({ok:false},405,{Allow:"POST"});
    requireSameOrigin(request);
    limit(request,"submit",100);
    const data = await readAdminJson(request,8192) as Report;
    if (!validate(data)) return adminJson({ok:false},400);
    const {cookie, refreshDue} = await record(request,db,data);
    if (refreshDue) waitUntil(refresh(db).catch(() => console.warn("시세 통계 갱신 실패")));
    return adminJson({accepted:data.values.length},200,cookie ? {"Set-Cookie":cookie} : {});
  } catch (error) { return adminFailure(error); }
};
