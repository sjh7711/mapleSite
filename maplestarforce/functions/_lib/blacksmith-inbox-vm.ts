import { AdminError, adminJson, requireSameOrigin } from "./starforce-admin";

type VmEnv = { INBOX_VM_ORIGIN?: string; INBOX_VM_TOKEN?: string; INBOX_VM_MAINTENANCE?: string };

// Account sessions stay on the Pages origin. Anonymous discovery and applicant
// traffic still go directly to the VM. Never forward administrator cookies.
export async function proxyInboxRequest(request: Request, env: VmEnv, kind: "admin" | "public") {
  if (env.INBOX_VM_MAINTENANCE === "true") return adminJson({error:"대장장이 서버를 이전 중입니다. 잠시 후 다시 시도해 주세요."},503,{"Retry-After":"30"});
  if (!env.INBOX_VM_ORIGIN) return null;
  const base = new URL(env.INBOX_VM_ORIGIN);
  const source = new URL(request.url);
  const paths: Record<string,string> = { "preview.starforce.pages.dev":"/starforce-preview-api", "starforce.pages.dev":"/starforce-api" };
  if (base.origin !== "https://maple.hoegifarm.duckdns.org" || base.pathname !== paths[source.hostname] || base.search || base.hash || !/^[a-f0-9]{64}$/u.test(env.INBOX_VM_TOKEN ?? "")) throw new AdminError(503,"대장장이 서버 연결 설정을 확인해 주세요.");
  const headers = new Headers(request.headers);
  headers.delete("cookie");headers.delete("host");
  const callback = kind === "public" && request.method === "GET" &&
    source.pathname === "/api/blacksmith-inboxes/discord/callback";
  if (kind === "public") {
    if (request.method !== "GET") requireSameOrigin(request);
    const origin = request.headers.get("Origin");
    if (!callback && ((origin && origin !== source.origin) || request.headers.get("Sec-Fetch-Site") === "cross-site"))
      throw new AdminError(403, "이 사이트에서 다시 요청해주세요.");
    const cookies = (request.headers.get("Cookie") ?? "").split(";").map(v => v.trim())
      .filter(v => /^__Secure-sf_(?:profile|pkce)=[a-f0-9]{64}$/u.test(v));
    if (cookies.length) headers.set("Cookie", cookies.join("; "));
  }
  headers.set("X-Inbox-Bridge",env.INBOX_VM_TOKEN!);
  headers.set("X-Inbox-Frontend",source.origin);
  // Trust visitor IP only on the authenticated server-to-server bridge.
  headers.set("X-Inbox-Visitor-IP",request.headers.get("CF-Connecting-IP") ?? "");
  const response = await fetch(`${base.href}/internal/${kind}${source.pathname}${source.search}`, {
    method:request.method,headers,redirect:"manual",signal:AbortSignal.timeout(20000),
    ...(["GET","HEAD"].includes(request.method)?{}:{body:request.body}),
  });
  const destination = response.headers.get("Location");
  const loginReturn = callback && response.status === 303 &&
    ["ok", "cancel", "error", "expired"].some(state => destination === source.origin + "/#smith-login-" + state);
  if(response.status>=300 && response.status<400 && !loginReturn){await response.body?.cancel();throw new AdminError(503,"대장장이 서버 연결을 확인해 주세요.");}
  const output = new Headers(response.headers);
  output.delete("access-control-allow-origin");output.delete("access-control-allow-headers");
  return new Response(response.body,{status:response.status,headers:output});
}
