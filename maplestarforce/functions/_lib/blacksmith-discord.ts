import { AdminError, adminJson, digestHex, isRecord, readAdminJson } from "./starforce-admin";
import { inboxLabel, inboxDetails } from "../../src/shared/blacksmith-inbox-schema.js";

type Config = NonNullable<Cloudflare.Env["INBOX_DISCORD"]>;
type Profile = { id: string; name: string | null; listing: string | null; username: string };
const sessionName = "__Secure-sf_profile";
const verifierName = "__Secure-sf_pkce";
const sessionSeconds = 7 * 86400;
const verifierSeconds = 300;
const encode = new TextEncoder();
const random = (length = 32) => Array.from(crypto.getRandomValues(new Uint8Array(length)), b => b.toString(16).padStart(2, "0")).join("");

function readCookie(req: Request, name: string) {
  const values = req.headers.get("cookie")?.split(";").map(s => s.trim()).filter(s => s.startsWith(name + "=")) ?? [];
  const value = values[0]?.slice(name.length + 1);
  return values.length === 1 && value && /^[a-f0-9]{64}$/u.test(value) ? value : null;
}
function cookie(config: Config, name: string, value: string, seconds: number) {
  const path = new URL(config.redirect).pathname.replace(/\/discord\/callback$/u, "");
  return name + "=" + value + "; Path=" + path + "; Secure; HttpOnly; SameSite=Lax; Max-Age=" + seconds;
}
async function sessionHash(req: Request) {
  const raw = readCookie(req, sessionName);
  return raw ? digestHex("session:" + raw) : null;
}
export async function currentProfile(req: Request, db: D1DatabaseSession, env: Cloudflare.Env) {
  if (!env.INBOX_DISCORD?.clientId) return null;
  const hash = await sessionHash(req);
  if (!hash) return null;
  return db.prepare(`SELECT p.id,p.name,p.listing,s.username FROM blacksmith_profile_sessions s
    JOIN blacksmith_profiles p ON p.id=s.profile_id WHERE s.session_hash=? AND s.expires_at>?`)
    .bind(hash, Date.now()).first<Profile>();
}
export async function requireProfile(req: Request, db: D1DatabaseSession, env: Cloudflare.Env, expected: unknown) {
  const profile = await currentProfile(req, db, env);
  if (!profile || profile.id !== expected) throw new AdminError(401, "디스코드 계정을 다시 확인해 주세요.");
  return profile;
}

async function start(db: D1DatabaseSession, config: Config) {
  const verifier = random(), state = random(), now = Date.now();
  const bytes = await crypto.subtle.digest("SHA-256", encode.encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/u,"");
  const saved = await db.prepare(`INSERT INTO blacksmith_discord_states(state_hash,expires_at)
    SELECT ?,? WHERE (SELECT COUNT(*) FROM blacksmith_discord_states WHERE expires_at>?)<1000`)
    .bind(await digestHex(state + ":" + verifier), now + verifierSeconds * 1000, now).run();
  if (!saved.meta.changes) throw new AdminError(429,"로그인 요청이 많습니다. 잠시 후 다시 시도하세요.");
  const url = new URL("https://discord.com/oauth2/authorize");
  url.search = new URLSearchParams({ client_id:config.clientId, redirect_uri:config.redirect, response_type:"code",
    scope:"identify", state, code_challenge:challenge, code_challenge_method:"S256" }).toString();
  return adminJson({ url:url.href }, 200, {"Set-Cookie":cookie(config,verifierName,verifier,verifierSeconds)});
}

// Exchange on the server. Neither Discord tokens nor the raw Discord ID enter the page, logs or database.
async function finish(req: Request, db: D1DatabaseSession, config: Config) {
  const params = new URL(req.url).searchParams;
  const verifier = readCookie(req,verifierName), state = params.get("state"), code = params.get("code");
  const redirect = (status: string, session?: string) => {
    const base = new URL("../../../",config.redirect);
    base.hash = "smith-login-" + status;
    const headers = new Headers({Location:base.href, "Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
    if (status !== "expired") headers.append("Set-Cookie",cookie(config,verifierName,"",0));
    if (session) headers.append("Set-Cookie",cookie(config,sessionName,session,sessionSeconds));
    return new Response(null,{status:303,headers});
  };
  if (!verifier || !state || !/^[a-f0-9]{64}$/u.test(state)) return redirect("expired");
  const consumed = await db.prepare("DELETE FROM blacksmith_discord_states WHERE state_hash=? AND expires_at>?")
    .bind(await digestHex(state + ":" + verifier),Date.now()).run();
  if (!consumed.meta.changes) return redirect("expired");
  if (params.has("error") || !code || code.length > 1024) return redirect("cancel");
  try {
    const upstream = await fetch("https://discord.com/api/oauth2/token",{
      method:"POST",signal:AbortSignal.timeout(8000),redirect:"error",
      body:new URLSearchParams({client_id:config.clientId, code, code_verifier:verifier,
        grant_type:"authorization_code",redirect_uri:config.redirect})
    });
    if (!upstream.ok) return redirect("error");
    const token = await upstream.json() as { access_token?:string; token_type?:string; scope?:string };
    if (!token.access_token || token.token_type?.toLowerCase() !== "bearer" || !token.scope?.split(" ").includes("identify")) return redirect("error");
    const user = await fetch("https://discord.com/api/v10/users/@me",{
      headers:{Authorization:"Bearer "+token.access_token},signal:AbortSignal.timeout(8000),redirect:"error"
    });
    if (!user.ok) return redirect("error");
    const data = await user.json() as { id?:string; username?:string };
    if (typeof data.id !== "string" || !/^\d{15,20}$/u.test(data.id) || typeof data.username !== "string") return redirect("error");
    const key = await crypto.subtle.importKey("raw",encode.encode(config.salt),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const subject = await crypto.subtle.sign("HMAC",key,encode.encode("discord:" + data.id));
    const hash = Array.from(new Uint8Array(subject),b=>b.toString(16).padStart(2,"0")).join("");
    const session = random();
    // Test the stable Discord identity and issue the session in the same transaction.
    const allowed = `NOT EXISTS(SELECT 1 FROM blacksmith_account_blocks WHERE subject_hash=?
      AND released_at IS NULL AND (expires_at IS NULL OR expires_at>?))`;
    const now = Date.now();
    const [, , issued] = await db.batch([
      db.prepare(`INSERT OR IGNORE INTO blacksmith_profiles(id,subject_hash) SELECT ?,? WHERE ${allowed}`).bind(random(12),hash,hash,now),
      db.prepare(`DELETE FROM blacksmith_profile_sessions WHERE session_hash=? AND ${allowed}`).bind(await sessionHash(req),hash,now),
      db.prepare(`INSERT INTO blacksmith_profile_sessions(session_hash,profile_id,username,expires_at)
        SELECT ?,id,?,? FROM blacksmith_profiles WHERE subject_hash=? AND ${allowed}`)
        .bind(await digestHex("session:" + session),data.username.slice(0,64),now+sessionSeconds*1000,hash,hash,now)
    ]);
    return issued.meta.changes ? redirect("ok",session) : redirect("blocked");
  } catch { return redirect("error"); }
}

export async function profileRoom(db: D1DatabaseSession, profileId: string) {
  const room = await db.prepare("SELECT id,name FROM blacksmith_inboxes WHERE profile_id=? AND expires_at>?")
    .bind(profileId,Date.now()).first<{id:string;name:string}>();
  return room ? {...room,managedByProfile:true} : null;
}

export async function discordAction(req: Request, db: D1DatabaseSession, env: Cloudflare.Env, action: string) {
  const config = env.INBOX_DISCORD;
  if (action === "profile" && req.method === "GET") {
    const profile = await currentProfile(req,db,env);
    if (!profile) return adminJson({ enabled:Boolean(config?.clientId),profile:null });
    return adminJson({enabled:true,profile:{...profile,listing:profile.listing ? JSON.parse(profile.listing) : null},
      room:await profileRoom(db,profile.id)});
  }
  if (!config?.clientId) throw new AdminError(503,"디스코드 앱 연결 준비 중입니다.");
  if (action === "start" && req.method === "POST") return start(db,config);
  if (action === "callback" && req.method === "GET") return finish(req,db,config);
  const clear = () => adminJson({ok:true},200,{"Set-Cookie":cookie(config,sessionName,"",0)});
  if (action === "logout" && req.method === "POST") {
    await db.prepare("DELETE FROM blacksmith_profile_sessions WHERE session_hash=?").bind(await sessionHash(req)).run();
    return clear();
  }
  if (action === "profile" && ["PATCH","DELETE"].includes(req.method)) {
    const body = await readAdminJson(req,32768);
    if (!isRecord(body)) throw new AdminError(400,"프로필을 확인해 주세요.");
    const profile = await requireProfile(req,db,env,body.profileId);
    if (req.method === "DELETE") {
      const now = Date.now();
      const [,result] = await db.batch([
        db.prepare("DELETE FROM blacksmith_inboxes WHERE profile_id=? AND expires_at<=?").bind(profile.id,now),
        db.prepare("DELETE FROM blacksmith_profiles WHERE id=? AND NOT EXISTS (SELECT 1 FROM blacksmith_inboxes WHERE profile_id=?)")
          .bind(profile.id,profile.id)
      ]);
      if (!result.meta.changes) throw new AdminError(409,"열린 대장장이를 먼저 종료해 주세요.");
      return clear();
    }
    const name = inboxLabel(body.name);
    let listing;
    try { listing = inboxDetails(body.listing); }
    catch (e) { throw new AdminError(400,e instanceof Error ? e.message : "공개 정보를 확인해 주세요."); }
    await db.prepare("UPDATE blacksmith_profiles SET name=?,listing=? WHERE id=?")
      .bind(name,listing ? JSON.stringify(listing) : null,profile.id).run();
    return adminJson({ok:true});
  }
  throw new AdminError(404,"요청을 확인해 주세요.");
}
