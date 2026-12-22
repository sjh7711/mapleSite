import { DAY, HOUR, dayOf, summarize } from "./statistics.mjs";
import { priceItems } from "../../src/shared/price-reports.js";

export function openSummary(db) {
  // The primary key starts with day/tool/world/item. Stream one item at a
  // time instead of retaining the entire 72-hour sample window in JS.
  const groups = db.prepare("SELECT DISTINCT tool,world,item FROM samples WHERE day BETWEEN ? AND ?");
  const read = db.prepare(`SELECT actor,time,price,hits FROM samples
    WHERE day=? AND tool=? AND world=? AND item=? AND time>? AND time<=?`);
  const persist = db.prepare("INSERT OR REPLACE INTO snapshots VALUES (?,?,?)");
  const dates = () => db.prepare("SELECT day FROM snapshots WHERE day>=0 ORDER BY day DESC LIMIT 366").all().map(x=>x.day);
  function aggregate(now,since) {
    const first=dayOf(since+1), last=dayOf(now), result=[];
    for (const {tool,world,item} of groups.iterate(first,last)) {
      const rows=[];
      for (let day=first; day<=last; day++) {
        for (const row of read.iterate(day,tool,world,item,since,now)) rows.push(row);
      }
      if (!rows.length) continue;
      const today = now-since === 3*DAY ? summarize(rows.filter(x=>dayOf(x.time)===last),now) : null;
      result.push({tool,world,item,...priceItems[tool].get(item),...summarize(rows,now),
        today: today ? {day:last,price:today.price,count:today.count} : undefined});
    }
    return result;
  }
  function dashboard(now,date) {
    if (date==="live") return {time:now,rows:aggregate(now,now-3*DAY)};
    const row=db.prepare("SELECT time,data FROM snapshots WHERE day=?").get(date);
    return row ? {time:row.time,rows:JSON.parse(row.data)} : {time:null,rows:[]};
  }
  function history({tool,item,end,days}) {
    const points=db.prepare(`SELECT s.day AS day,json_extract(r.value,'$.price') AS price,
        json_extract(r.value,'$.count') AS count FROM snapshots s,json_each(s.data) r
      WHERE s.day BETWEEN ? AND ? AND s.day>=0 AND json_extract(r.value,'$.tool')=?
        AND json_extract(r.value,'$.item')=? ORDER BY s.day`).all(end-days+1,end,tool,item);
    return {points};
  }
  function refresh(now) {
    const last=db.prepare("SELECT time FROM snapshots WHERE day=-1").get();
    if (!last || dayOf(last.time)!==dayOf(now)) {
      const pending=db.prepare(`SELECT DISTINCT day FROM samples WHERE day<?
        AND day NOT IN (SELECT day FROM snapshots WHERE day>=0)`).all(dayOf(now));
      for (const {day} of pending) {
        const start=day*DAY-9*HOUR;
        persist.run(day,now,JSON.stringify(aggregate(start+DAY-1,start-1)));
      }
    }
    // No write lock during the scans or percentile calculations. Prune in short commits.
    persist.run(-1,now,JSON.stringify(aggregate(now,now-3*DAY)));
    const prune=db.prepare(`DELETE FROM samples WHERE (day,tool,world,item,actor) IN
      (SELECT day,tool,world,item,actor FROM samples WHERE time<=? ORDER BY time LIMIT 500)`);
    while (prune.run(now-4*DAY).changes === 500) { /* next chunk */ }
  }
  return {dashboard,refresh,history,dates};
}
