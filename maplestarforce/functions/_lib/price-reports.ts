import { AdminError, requireDatabase } from "./starforce-admin";
import { priceItems } from "../../src/shared/price-reports.js";
import { DAY, HOUR, dayOf, summarize } from "./price-statistics";

type Tool = keyof typeof priceItems;
export type Report = { tool: Tool; values: { item: string; price: number }[] };
type Sample = { tool: Tool; item: string; actor: string; time: number; price: number; hits: number };
type State = { secret: string; updated: number; lease: number };
const production = "https://starforce.pages.dev";
const cookieName = "__Secure-sf_prices";

export function productionDb(request: Request, env: Env) {
  if (new URL(request.url).origin !== production) throw new AdminError(404,"지원하지 않는 주소입니다.");
  return requireDatabase(env);
}

// The database is also used by the price editor. Only the reporting tables are
// created on first use. A concurrent first request cannot replace the signing key.
async function state(db: D1Database): Promise<State> {
  const query = db.prepare("SELECT secret,updated,lease FROM price_report_state WHERE id=1");
  try {
    const found = await query.first<State>();
    if (found) return found;
  } catch (err) {
    if (!String(err).includes("no such table: price_report_state")) throw err;
  }
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS price_report_state (id INTEGER PRIMARY KEY,secret TEXT NOT NULL,updated INTEGER NOT NULL,lease INTEGER NOT NULL)"),
    db.prepare("CREATE TABLE IF NOT EXISTS price_report_samples (day INTEGER,tool TEXT,item TEXT,actor TEXT,time INTEGER,price INTEGER,hits INTEGER,PRIMARY KEY(day,tool,item,actor))"),
    db.prepare("CREATE INDEX IF NOT EXISTS price_report_time ON price_report_samples(time)"),
    db.prepare("CREATE TABLE IF NOT EXISTS price_report_snapshots (day INTEGER PRIMARY KEY,time INTEGER,data TEXT)"),
    db.prepare("INSERT OR IGNORE INTO price_report_state VALUES(1,lower(hex(randomblob(32))),0,0)"),
  ]);
  return (await query.first<State>())!;
}

// Per-isolate limits have no persistent network identifiers.
const counts = new Map<string, number>();
let bucket = 0;
export function limit(request: Request, scope: string, limit: number) {
  const next = Math.floor(Date.now()/60000);
  if (next !== bucket) { counts.clear(); bucket = next; }
  const key = scope + "/" + (request.headers.get("CF-Connecting-IP") ?? "unknown");
  const n = (counts.get(key) ?? 0) + 1;
  if (n > limit || (n === 1 && counts.size >= 20000)) throw new AdminError(429,"잠시 뒤 다시 시도해 주세요.");
  counts.set(key,n);
}

export async function record(request: Request, db: D1Database, data: Report) {
  const now = Date.now();
  const { secret, updated, lease } = await state(db);
  const utf8 = new TextEncoder();
  const key = await crypto.subtle.importKey("raw",utf8.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sign = async (s:string) => Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,utf8.encode(s))),
    b=>b.toString(16).padStart(2,"0")).join("");
  const cookie = (request.headers.get("Cookie") ?? "").split(/;\s*/).find(c=>c.startsWith(cookieName+"="))?.slice(cookieName.length+1);
  const parts = /^(\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(cookie ?? "");
  let id: string, setCookie = "";
  if (parts && Number(parts[1]) > now && await sign(parts[1]+"."+parts[2]) === parts[3]) {
    id = parts[2];
  } else {
    limit(request,"new",12);
    id = crypto.randomUUID().replaceAll("-","");
    const token = (now+7*DAY)+"."+id;
    setCookie = cookieName+"="+token+"."+await sign(token)+"; Path=/api/price-reports/; Max-Age=604800; Secure; HttpOnly; SameSite=Strict";
  }
  const insert = db.prepare(`INSERT INTO price_report_samples VALUES(?,?,?,?,?,?,1)
    ON CONFLICT(day,tool,item,actor) DO UPDATE SET
      price=CASE WHEN excluded.time>=time THEN excluded.price ELSE price END,
      time=max(time,excluded.time),hits=hits+1`);
  await db.batch(await Promise.all(data.values.map(async ({item,price}) => insert.bind(
    dayOf(now),data.tool,item,await sign([id,data.tool,item].join("/")),now,price))));
  // Reuse the state read for signing. Only contend for the lease when due.
  return { cookie: setCookie, refreshDue: isDue(updated,lease,Date.now()) };
}

async function aggregate(db:D1Database, now:number, since:number) {
  const groups = new Map<string,Sample[]>();
  // Seek by rowid. A time-index range scan followed by a sort would
  // re-read the entire time window for every page with a bound LIMIT.
  const pageSize = 4000;
  let cursor = 0;
  for (;;) {
    const { results } = await db.prepare(`SELECT rowid AS seq,tool,item,actor,time,price,hits
      FROM price_report_samples NOT INDEXED WHERE time>? AND time<=? AND rowid>? ORDER BY rowid LIMIT ?`)
      .bind(since,now,cursor,pageSize).all<Sample & {seq:number}>();
    for (const row of results) {
      const key = row.tool+"/"+row.item;
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(row);
      cursor = row.seq;
    }
    if (results.length < pageSize) break;
  }
  return Array.from(groups.values(), rows => {
    const { tool,item } = rows[0];
    // A partial KST day is distinct from the rolling, weighted 72-hour price.
    const today = now-since === 3*DAY ? summarize(rows.filter(x => dayOf(x.time) === dayOf(now)),now) : null;
    return { tool,item,world:"미지정",...priceItems[tool].get(item),...summarize(rows,now),
      today: today ? { day:dayOf(now), price:today.price, count:today.count } : undefined };
  });
}

function isDue(updated:number, lease:number, now:number) {
  return updated < Math.floor(now/HOUR)*HOUR && lease <= now;
}

// Only one edge request rolls the hourly snapshot forward. Expired leases are
// reclaimable after an interrupted run. Finish daily summaries before pruning.
export async function refresh(db:D1Database, now=Date.now()) {
  const {updated,lease} = await state(db);
  const hour = Math.floor(now/HOUR)*HOUR;
  if (!isDue(updated,lease,now)) return;
  const lock = await db.prepare("UPDATE price_report_state SET lease=? WHERE id=1 AND updated<? AND lease<=?")
    .bind(now+60000,hour,now).run();
  if (!lock.meta.changes) return;
  // On failure the one-minute lease prevents a retry on every submission.
  const save = db.prepare("INSERT OR REPLACE INTO price_report_snapshots VALUES (?,?,?)");
  // A completed KST day can only be added when the date changes. Check
  // all missing days then, including any missed while there were no requests.
  if (dayOf(updated) !== dayOf(now)) {
    const pending = await db.prepare(`SELECT DISTINCT day FROM price_report_samples WHERE day<?
      AND day NOT IN (SELECT day FROM price_report_snapshots WHERE day>=0)`).bind(dayOf(now)).all<{day:number}>();
    for (const {day} of pending.results) {
      const start = day*DAY-9*HOUR;
      await save.bind(day,now,JSON.stringify(await aggregate(db,start+DAY-1,start-1))).run();
    }
  }
  const rows = await aggregate(db,now,now-3*DAY);
  await db.batch([
    save.bind(-1,now,JSON.stringify(rows)),
    db.prepare("DELETE FROM price_report_samples WHERE time<=?").bind(now-4*DAY),
    db.prepare("UPDATE price_report_state SET updated=?,lease=0 WHERE id=1 AND lease=?").bind(now,now+60000),
  ]);
  return rows;
}

export async function dashboard(db:D1Database, date:string) {
  if (!/^(?:live|-1|\d{1,6})$/.test(date)) throw new AdminError(400,"날짜를 확인해 주세요.");
  const now = Date.now();
  const refreshed = await refresh(db,now);
  const {results} = await db.prepare("SELECT day FROM price_report_snapshots WHERE day>=0 ORDER BY day DESC LIMIT 366").all<{day:number}>();
  const dates = results.map(x=>x.day);
  if (date === "live") return {time:now,rows:refreshed ?? await aggregate(db,now,now-3*DAY),dates};
  const row = await db.prepare("SELECT time,data FROM price_report_snapshots WHERE day=?").bind(Number(date)).first<{time:number;data:string}>();
  return {time:row?.time ?? null, rows:row ? JSON.parse(row.data) : [], dates};
}

// Filter inside D1 so a chart never transfers other items or full daily histograms.
export async function priceHistory(db:D1Database, params:URLSearchParams) {
  const tool = params.get("tool"), item = params.get("item");
  const days = Number(params.get("days")), end = Number(params.get("end"));
  if ((tool !== "starforce" && tool !== "craft" && tool !== "pet") || !item || !priceItems[tool].has(item)
      || ![7,30,90,365].includes(days) || !Number.isInteger(end) || end < 1 || end > dayOf(Date.now())) {
    throw new AdminError(400,"품목과 조회 기간을 확인해 주세요.");
  }
  await state(db);
  const {results} = await db.prepare(`SELECT s.day AS day,
    json_extract(r.value,'$.price') AS price, json_extract(r.value,'$.count') AS count
    FROM price_report_snapshots AS s, json_each(s.data) AS r
    WHERE s.day BETWEEN ? AND ? AND s.day >= 0
    AND json_extract(r.value,'$.tool') = ? AND json_extract(r.value,'$.item') = ?
    ORDER BY s.day`).bind(end-days+1,end,tool,item).all();
  return { points: results };
}
