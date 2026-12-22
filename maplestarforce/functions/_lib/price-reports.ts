import { AdminError, adminJson, digestHex, requireDatabase, requireSameOrigin } from "./starforce-admin";

// The VM is given only a scoped, derived read token. Keep the session and
// the underlying bridge secret on Pages. Never forward arbitrary headers.
export async function readReports(request:Request, env:Env) {
  const url = new URL(request.url);
  if (url.origin!=="https://starforce.pages.dev") throw new AdminError(404,"지원하지 않는 주소입니다.");
  if (!/^[a-f0-9]{64}$/.test(env.INBOX_VM_TOKEN ?? "")) throw new AdminError(503,"시세 서버 연결 설정을 확인해 주세요.");
  const key=await digestHex("price-reports-read-v1/"+env.INBOX_VM_TOKEN);
  const params=new URLSearchParams();
  for (const name of ["date","tool","item","days","end"]) {
    const value=url.searchParams.get(name);
    if (value===null) continue;
    if (value.length>100) throw new AdminError(400,"조회 조건을 확인하세요.");
    params.set(name,value);
  }
  const result=await fetch("https://maple.hoegifarm.duckdns.org/starforce-prices/internal/data?"+params,{
    headers:{Authorization:"Bearer "+key},redirect:"manual",signal:AbortSignal.timeout(12000),cache:"no-store",
  });
  if (!result.ok) {
    await result.body?.cancel();
    if (result.status===400) throw new AdminError(400,"조회 조건을 확인하세요.");
    throw new AdminError(503,"시세 통계를 불러오지 못했습니다.");
  }
  return adminJson(await result.json());
}

// One-time, authenticated cutover. The browser never receives sample rows.
// Only the short-lived importer accepts this credential, not the read API.
export async function transferSamples(request:Request,env:Env) {
  const url=new URL(request.url);
  if (url.origin!=="https://starforce.pages.dev" || Date.now()>=Date.UTC(2026,11,24) ||
      !/^[a-f0-9]{64}$/.test(env.INBOX_VM_TOKEN ?? "")) return adminJson({ok:false},405);
  requireSameOrigin(request);
  if (request.headers.get("X-Price-Transfer")!=="d1-v1") return adminJson({ok:false},403);
  const after=Number(url.searchParams.get("after")??0);
  if (!Number.isSafeInteger(after) || after<0) return adminJson({ok:false},400);
  const db=requireDatabase(env);
  const {results}=await db.prepare(`SELECT rowid AS seq,day,tool,item,actor,time,price,hits
    FROM price_report_samples WHERE rowid>? AND time>? ORDER BY rowid LIMIT 250`)
    .bind(after,Date.now()-96*3600000).all<{seq:number}>();
  if (results.length) {
    const token=await digestHex("price-reports-import-v1/"+env.INBOX_VM_TOKEN);
    const result=await fetch("https://maple.hoegifarm.duckdns.org/starforce-prices/internal/import",{
      method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(12000),body:JSON.stringify(results),
    });
    await result.body?.cancel();
    if (result.status!==204) throw new AdminError(503,"시세 이전 대상이 준비되지 않았습니다.");
  }
  return adminJson({rows:results.length,after:results.at(-1)?.seq??after,done:results.length<250});
}
