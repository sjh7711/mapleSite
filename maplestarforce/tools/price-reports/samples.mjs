import { createHmac, randomBytes } from "node:crypto";
import { validPrice, worlds } from "../../src/shared/price-reports.js";
import { dayOf } from "./statistics.mjs";

const random = () => randomBytes(32).toString("hex");
const exact = (object, keys) => object && typeof object === "object" && !Array.isArray(object)
  && Object.keys(object).sort().join(",") === keys;

export function validate(body, allowWorld = false) {
  if (!(exact(body,"tool,values") || (allowWorld && exact(body,"tool,values,world") && worlds.includes(body.world))) ||
      typeof body.tool !== "string" || !Array.isArray(body.values) || !body.values.length || body.values.length > 48) return false;
  const seen = new Set();
  for (const row of body.values) {
    if (!exact(row,"item,price") || !validPrice(body.tool,row.item,row.price) || seen.has(row.item)) return false;
    seen.add(row.item);
  }
  return true;
}

export function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try { const value = fn(); db.exec("COMMIT"); return value; }
  catch (error) { db.exec("ROLLBACK"); throw error; }
}

// Bound both the number of waiting HTTP responses and the work per commit.
// No successful acknowledgement is sent before SQLite commits the whole batch.
export function makeBatch(write, {delay=200, maxRows=512, maxRequests=128}={}) {
  let timer;
  const rows = new Map(), waiting = [];
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!waiting.length) return;
    try {
      write(rows.values());
      for (const {resolve} of waiting) resolve();
    } catch (error) {
      for (const {reject} of waiting) reject(error);
    } finally {
      rows.clear();
      waiting.length = 0;
    }
  }
  function add(entries) {
    if (rows.size + entries.length > maxRows) flush();
    for (const row of entries) {
      // Actor already includes the tool, world and item. Never combine across KST midnight.
      const key = row.day + "/" + row.actor;
      const previous = rows.get(key);
      if (!previous) rows.set(key,row);
      else {
        previous.hits += row.hits;
        if (previous.time <= row.time) {
          previous.time = row.time;
          previous.price = row.price;
        }
      }
    }
    const done = new Promise((resolve,reject) => waiting.push({resolve,reject}));
    if (waiting.length >= maxRequests || rows.size >= maxRows) flush();
    else timer ??= setTimeout(flush,delay);
    return done;
  }
  return {add,flush};
}

export function openSamples(db, {allowWorld=false, batchOptions, onCommit}={}) {
  db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS samples (
      day INTEGER, tool TEXT, world TEXT, item TEXT, actor TEXT, time INTEGER, price INTEGER, hits INTEGER,
      PRIMARY KEY(day,tool,world,item,actor)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS samples_time ON samples(time);
    CREATE TABLE IF NOT EXISTS snapshots (day INTEGER PRIMARY KEY, time INTEGER, data TEXT);
    CREATE TABLE IF NOT EXISTS secrets (id INTEGER PRIMARY KEY, value TEXT);`);
  db.prepare("INSERT OR IGNORE INTO secrets VALUES(1,?)").run(random());
  const secret = db.prepare("SELECT value FROM secrets WHERE id=1").get().value;
  const sign = value => createHmac("sha256",secret).update(value).digest("hex");
  const upsert = db.prepare(`INSERT INTO samples VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(day,tool,world,item,actor) DO UPDATE SET
    time=max(time,excluded.time),price=CASE WHEN excluded.time>=time THEN excluded.price ELSE price END,
    hits=hits+excluded.hits`);
  function write(rows) {
    let count = 0;
    transaction(db, () => {
      for (const row of rows) {
        upsert.run(row.day,row.tool,row.world,row.item,row.actor,row.time,row.price,row.hits);
        count++;
      }
    });
    onCommit?.(count);
  }
  const batch = makeBatch(write,batchOptions);
  function browser(cookie) {
    const [token,mac,rest] = (cookie || "").split(".");
    return rest === undefined && /^[a-f0-9]{64}$/.test(token) && sign(token) === mac ? token : null;
  }
  function samples(body,id,now) {
    if (!validate(body,allowWorld)) throw new RangeError("잘못된 시세 입력");
    const {tool,values,world=worlds[0]} = body;
    const day = dayOf(now);
    return values.map(({item,price}) => ({
      day,tool,world,item,actor:sign([id,tool,world,item].join("/")),time:now,price,hits:1
    }));
  }
  function record(body,cookie,now) {
    const id = browser(cookie) ?? random();
    write(samples(body,id,now));
    return id+"."+sign(id);
  }
  async function enqueue(body,id,now) {
    await batch.add(samples(body,id,now));
  }
  async function collect(body,cookie,now) {
    const id = browser(cookie) ?? random();
    await enqueue(body,id,now);
    return id+"."+sign(id);
  }
  return {browser,record,collect,enqueue,flush:batch.flush};
}
