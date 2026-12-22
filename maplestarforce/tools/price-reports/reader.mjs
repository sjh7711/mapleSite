import { Worker, parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
import { openSummary } from "./summary.mjs";

// Keep full-window queries off the HTTP request loop. Share concurrent
// requests for the same view and cache only the live summary for ten seconds.
export function createReader(path) {
  let worker;
  const pending=new Map();
  let cached,closed=false;
  function start() {
    worker=new Worker(new URL(import.meta.url),{workerData:{path}});
    worker.on("message",({key,ok,value})=>{
      const job=pending.get(key);
      if (!job) return;
      pending.delete(key);
      if (!ok) return job.reject(new Error("시세 집계 실패"));
      if (key==="live") cached=value;
      if (key==="refresh") cached=undefined;
      job.resolve(value);
    });
    worker.on("error",()=>console.error("시세 집계 작업 오류"));
    worker.on("exit",()=>{
      for (const job of pending.values()) job.reject(new Error("시세 집계 작업 종료"));
      pending.clear();
      worker=undefined;
    });
  }
  async function query(view) {
    if (closed) throw new Error("시세 집계 작업 종료");
    const key=typeof view==="object" ? JSON.stringify(view) : String(view);
    if (key==="live" && cached && Date.now()-cached.time<10000) return cached;
    if (pending.has(key)) return pending.get(key).promise;
    if (pending.size>=16) throw new Error("조회 대기 한도 초과");
    if (!worker) start();
    const job=Promise.withResolvers();
    pending.set(key,job);
    worker.postMessage({key,view});
    return job.promise;
  }
  const refresh=()=>query("refresh").catch(()=>console.error("시세 통계 갱신 실패"));
  const timer=setInterval(refresh,3600000);
  void refresh();
  return {query,close:async()=>{
    clearInterval(timer);
    closed=true;
    if (!worker) return;
    worker.postMessage({key:"close"});
    await new Promise(resolve=>worker.once("exit",resolve));
  }};
}

if (parentPort && workerData?.path) {
  const db=new DatabaseSync(workerData.path);
  db.exec("PRAGMA busy_timeout=3000; PRAGMA secure_delete=ON;");
  const stats=openSummary(db);
  parentPort.on("message",({key,view})=>{
    if (key==="close") { db.close(); parentPort.close(); return; }
    try {
      const now=Date.now();
      const value=key==="refresh" ? stats.refresh(now) : typeof view==="object"
        ? stats.history(view) : {...stats.dashboard(now,view),dates:stats.dates()};
      parentPort.postMessage({key,ok:true,value});
    } catch { parentPort.postMessage({key,ok:false}); }
  });
}
