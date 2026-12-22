import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { openSamples, validate } from "./samples.mjs";
import { createReader } from "./reader.mjs";
import { dayOf } from "./statistics.mjs";
import { priceItems } from "../../src/shared/price-reports.js";

const origin = "https://starforce.pages.dev";

function reportView(params) {
  if (!params.has("tool") && !params.has("item")) {
    const date=params.get("date") ?? "live";
    if (!/^(live|-1|\d{1,6})$/.test(date)) return null;
    return date==="live" ? date : Number(date);
  }
  const tool=params.get("tool"), item=params.get("item");
  const days=Number(params.get("days")), end=Number(params.get("end"));
  if (!Object.hasOwn(priceItems,tool) || !priceItems[tool].has(item) ||
    ![7,30,90,365].includes(days) || !Number.isInteger(end) || end<1 || end>dayOf(Date.now())) return null;
  return {tool,item,days,end};
}

async function parse(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "text/plain" ||
      Number(req.headers["content-length"])>8192) return null;
  let size=0;
  const chunks=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if (size>8192) return null;
    chunks.push(chunk);
  }
  try {return JSON.parse(Buffer.concat(chunks).toString("utf8"));} catch {return null;}
}

export function createCollector(samples, reader, token) {
  if (!/^[a-f0-9]{64}$/.test(token ?? "")) throw new Error("Missing price reporting bridge token");
  const counts=new Map();
  let minute;
  const server=createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Type","application/json");
    res.setHeader("X-Content-Type-Options","nosniff");
    const reply=(status,body={})=>{res.writeHead(status);res.end(JSON.stringify(body));};
    try {
      const url=new URL(req.url,origin);
      if (url.pathname==="/starforce-prices/internal/data" && req.method==="GET") {
        const auth=req.headers.authorization ?? "";
        if (!/^Bearer [a-f0-9]{64}$/.test(auth) ||
            !timingSafeEqual(Buffer.from(auth.slice(7)),Buffer.from(token))) return reply(403);
        const view=reportView(url.searchParams);
        if (view===null) return reply(400);
        return reply(200,await reader.query(view));
      }
      if (url.pathname!=="/starforce-prices/api/report" || req.method!=="POST") return reply(404);
      if (req.headers.origin!==origin) return reply(403);
      res.setHeader("Access-Control-Allow-Origin",origin);
      res.setHeader("Vary","Origin");
      const next=Math.floor(Date.now()/60000);
      if (minute!==next) {counts.clear();minute=next;}
      // Only the loopback reverse proxy can set this header.
      const ip=req.headers["x-real-ip"] ?? req.socket.remoteAddress;
      if (!counts.has(ip) && counts.size>=20000) return reply(429);
      const usage=counts.get(ip) ?? {requests:0,clients:new Set()};
      counts.set(ip,usage);
      if (++usage.requests>100) return reply(429);
      const body=await parse(req);
      if (!body || typeof body.client!=="string" || !/^[a-f0-9]{32}$/.test(body.client)) return reply(400);
      const {client,...report}=body;
      if (!validate(report)) return reply(400);
      if (!usage.clients.has(client) && usage.clients.size>=12) return reply(429);
      usage.clients.add(client);
      await samples.enqueue(report,client,Date.now());
      return reply(200,{accepted:report.values.length});
    } catch { return reply(503); }
  });
  server.requestTimeout=15000;
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  process.umask(0o077);
  const path=process.env.PRICE_DB;
  if (!path) throw new Error("Missing PRICE_DB");
  const db=new DatabaseSync(path);
  const samples=openSamples(db);
  const reader=createReader(path);
  const server=createCollector(samples,reader,process.env.PRICE_BRIDGE_TOKEN);
  server.listen(4284,"127.0.0.1");
  process.once("SIGTERM",()=>{
    server.close(()=>{db.close();void reader.close();});
    samples.flush();
  });
}
