import { AdminError, adminJson, isRecord, readAdminJson } from "./starforce-admin";
import { MODERATION_RETENTION_MS } from "./blacksmith-inbox-expiry";

const DAY = 86400000;
const active = "released_at IS NULL AND (expires_at IS NULL OR expires_at>?)";
const invalid = () => new AdminError(400, "차단 사유와 기간을 확인해 주세요.");
const changed = () => new AdminError(409, "신고 또는 계정 상태가 변경됐습니다. 새로고침 후 확인해 주세요.");

async function history(db: D1DatabaseSession, url: URL, reports: boolean, now: number) {
  const page = url.searchParams.get("page") ?? "0";
  if (!/^\d{1,6}$/u.test(page)) throw new AdminError(400,"페이지를 확인해 주세요.");
  const cutoff = now - MODERATION_RETENTION_MS;
  const table = reports ? "blacksmith_report_history" : "blacksmith_account_blocks";
  const where = reports ? "reported_at>?" : "(COALESCE(released_at,expires_at) IS NULL OR COALESCE(released_at,expires_at)>?)";
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).bind(cutoff).first<{n:number}>())!.n;
  const pages = Math.max(1,Math.ceil(total/20)), index = Math.min(Number(page),pages-1);
  const sql = reports ? `SELECT id,source_name AS name,reason,discord_invite AS discord,promotion,terms,
    reported_at AS reportedAt,reviewed,subject_hash IS NOT NULL AS linked,
    EXISTS(SELECT 1 FROM blacksmith_inboxes b WHERE b.id=r.inbox_id AND b.expires_at>?) AS live,
    EXISTS(SELECT 1 FROM blacksmith_account_blocks a WHERE a.subject_hash=r.subject_hash AND ${active}) AS blocked
    FROM blacksmith_report_history r WHERE ${where} ORDER BY reviewed,id DESC`
    : `SELECT id,source_name AS name,reason,blocked_at AS blockedAt,expires_at AS expiresAt,released_at AS releasedAt
       FROM blacksmith_account_blocks WHERE ${where} ORDER BY (${active}) DESC,blocked_at DESC,id`;
  const args = reports ? [now,now,cutoff] : [cutoff,now];
  const rows = await db.prepare(sql + " LIMIT 20 OFFSET ?").bind(...args,index*20).all();
  return adminJson({items:rows.results,page:index,pages,total});
}

export async function accountModeration(request: Request, db: D1DatabaseSession, parts: string[], now: number) {
  const [resource,id,action] = parts;
  const reports = resource === "report-history";
  if (request.method === "GET" && parts.length === 1)
    return history(db,new URL(request.url),reports,now);
  if (!reports && parts.length === 2 && request.method === "DELETE" && /^[a-f0-9-]{36}$/u.test(id)) {
    const body = await readAdminJson(request,512);
    if (!isRecord(body) || Object.keys(body).length) throw invalid();
    const result = await db.prepare(`UPDATE blacksmith_account_blocks SET released_at=? WHERE id=? AND ${active}`)
      .bind(now,id,now).run();
    if (!result.meta.changes) throw changed();
    return adminJson({ok:true});
  }
  if (parts.length !== 3 || request.method !== "POST" ||
      !(reports ? /^[1-9]\d{0,14}$/u : /^[a-f0-9]{24}$/u).test(id))
    throw new AdminError(404,"기록을 찾을 수 없습니다.");
  const body = await readAdminJson(request,1024);
  if (!isRecord(body)) throw invalid();
  if (reports && action === "review" && !Object.keys(body).length) {
    const result = await db.prepare(`UPDATE blacksmith_report_history SET reviewed=1 WHERE id=? AND reviewed=0
      AND reported_at>? AND NOT EXISTS(SELECT 1 FROM blacksmith_inboxes WHERE id=inbox_id AND expires_at>?)`)
      .bind(id,now-MODERATION_RETENTION_MS,now).run();
    if (!result.meta.changes) throw changed();
    return adminJson({ok:true});
  }
  if (action !== "block" || Object.keys(body).length !== (reports ? 2 : 3) ||
      (!reports && !Number.isSafeInteger(body.revision)) ||
      typeof body.days !== "number" || ![1,7,30,0].includes(body.days) ||
      typeof body.reason !== "string" || !body.reason.trim() || body.reason.length>120 || /[\p{Cc}\p{Cf}]/u.test(body.reason))
    throw invalid();

  // Resolve the account exclusively from the reviewed record, never from a browser-supplied identity.
  const source = reports
    ? "SELECT subject_hash,source_name FROM blacksmith_report_history WHERE id=? AND reported_at>?"
    : `SELECT p.subject_hash,b.name AS source_name FROM blacksmith_inboxes b JOIN blacksmith_profiles p ON b.profile_id=p.id
       WHERE b.id=? AND b.revision=? AND b.expires_at>?`;
  const args = reports ? [id,now-MODERATION_RETENTION_MS] : [id,Number(body.revision),now];
  const result = await db.prepare(`INSERT INTO blacksmith_account_blocks(id,subject_hash,source_name,reason,blocked_at,expires_at)
    SELECT ?,s.subject_hash,s.source_name,?,?,? FROM (${source}) s WHERE s.subject_hash IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM blacksmith_account_blocks a WHERE a.subject_hash=s.subject_hash AND ${active})`)
    .bind(crypto.randomUUID(),body.reason.trim(),now,body.days ? now+body.days*DAY : null,...args,now).run();
  if (!result.meta.changes) throw changed();
  return adminJson({ok:true});
}
