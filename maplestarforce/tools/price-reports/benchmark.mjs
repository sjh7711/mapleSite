// Local synthetic write benchmark. Never open a configured database or send a network request.
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { openSamples } from "./samples.mjs";
import { openSummary } from "./summary.mjs";
import { priceItems } from "../../src/shared/price-reports.js";
const dir=mkdtempSync(join(tmpdir(),"prices-load-"));
const path=join(dir,"scratch.sqlite");
const db=new DatabaseSync(path);
try {
  const clients=2000, rounds=100;
  const items=[...priceItems.pet.keys()];
  let commits=0, upserts=0;
  const q=openSamples(db,{onCommit:n=>{commits++;upserts+=n;}});
  const stats=openSummary(db);
  // Spread the virtual time over 1,000 s in one KST day. Submit bursts without real-time delays.
  const start=Date.UTC(2026,11,17,3);
  const began=performance.now();
  for(let j=0;j<rounds;j++) {
    const jobs=[];
    for(let i=0;i<clients;i++){
      const values=[{item:items[j%items.length],price:1000000+i+j}];
      jobs.push(q.enqueue({tool:"pet",values},String(i),start+j*10000));
    }
    q.flush();await Promise.all(jobs);
    await new Promise(resolve=>setImmediate(resolve));
  }
  const ms=Math.round(performance.now()-began);
  const {rows,hits}=db.prepare("SELECT count(*) rows, sum(hits) hits FROM samples").get();
  assert.equal(rows,clients*items.length);
  assert.equal(hits,clients*rounds);
  const t=performance.now();
  const dashboard=stats.dashboard(start+rounds*10000,"live");
  assert.equal(dashboard.rows.reduce((n,r)=>n+r.duplicates,0),hits-rows);
  const readMs=Math.round(performance.now()-t);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  console.log({clients,rounds,hits,commits,upserts,rows,writeMs:ms,readMs,dbKiB:statSync(path).size/1024});
} finally {db.close();rmSync(dir,{recursive:true,force:true});}
