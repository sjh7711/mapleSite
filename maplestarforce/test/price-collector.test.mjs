import { once } from "node:events";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { strict as assert } from "node:assert";
import { openSamples } from "../tools/price-reports/samples.mjs";
import { openSummary } from "../tools/price-reports/summary.mjs";
import { createCollector } from "../tools/price-reports/collector.mjs";
import { DAY, dayOf } from "../tools/price-reports/statistics.mjs";

test("운영 전용 시세 API는 출처와 품목을 검증하고 집계·그래프는 인증 후에만 반환한다",async t=>{
  const db=new DatabaseSync(":memory:");
  const writes=[];
  const samples=openSamples(db,{onCommit:n=>writes.push(n)});
  const stats=openSummary(db);
  const token="a".repeat(64), now=Date.now(),day=dayOf(now);
  const reader={query:async view=>typeof view==="object"?stats.history(view):stats.dashboard(Date.now(),view)};
  const server=createCollector(samples,reader,token);
  server.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(()=>{server.close();db.close();});
  const base="http://127.0.0.1:"+server.address().port+"/starforce-prices";
  const origin="https://starforce.pages.dev";
  const post=(body,site=origin)=>fetch(base+"/api/report",{method:"POST",headers:{Origin:site},body:JSON.stringify(body)});
  const admin=(query,auth=token)=>fetch(base+"/internal/data?"+query,{headers:{Authorization:"Bearer "+auth}});
  const client="1".repeat(32);
  const pet=price=>({client,tool:"pet",values:[{item:"lunaSweetEokPrice",price}]});
  assert.equal((await post(pet(1),"https://preview.starforce.pages.dev")).status,403);
  for(const data of [{...pet(3),world:"미지정"},{...pet(1),nick:"name"},pet(0),{...pet(2),client:"none"}])
    assert.equal((await post(data)).status,400);
  const saved=await Promise.all([post(pet(1234)),post(pet(1234)),post({...pet(1234),client:"2".repeat(32)})]);
  for (const res of saved) {
    assert.equal(res.status,200);
    assert.equal(res.headers.get("access-control-allow-origin"),origin);
    assert(!res.headers.has("set-cookie"));
    assert.deepEqual(await res.json(),{accepted:1});
  }
  assert.deepEqual(writes,[2]);
  assert.equal((await admin("date=live","0".repeat(64))).status,403);
  const live=await (await admin("date=live")).json();
  assert.deepEqual([live.rows[0].name,live.rows[0].count,live.rows[0].duplicates],["루나 스윗",2,1]);
  assert.doesNotMatch(JSON.stringify(live),/actor|secret|client/);
  const past=day-5;
  db.prepare("UPDATE samples SET time=?,day=?").run(now-5*DAY,past);
  stats.refresh(now);
  assert.equal((await (await admin("date=-1")).json()).rows.length,0);
  const archived=await (await admin("date="+past)).json();
  assert.equal(archived.rows[0].detail.bins[0].count,2);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM samples").get().n,0);
  const query="tool=pet&item=lunaSweetEokPrice&days=7&end="+day;
  assert.deepEqual((await (await admin(query)).json()).points,[{day:past,price:1234,count:2}]);
  for(const extra of ["days=99","end=999999","tool=constructor","item=dreamy-belt","item="]){
    const params=new URLSearchParams(query);
    const [key,value]=extra.split("=");
    params.set(key,value);
    assert.equal((await admin(params)).status,400);
  }
});

test("D1 이전은 완료된 일별 통계와 96시간 내 표본만 보존하며 중복 합산하지 않는다",async t=>{
  const {importReports}=await import("../tools/price-reports/import-d1.mjs");
  const src=new DatabaseSync(":memory:"), dst=new DatabaseSync(":memory:");
  t.after(()=>{src.close();dst.close();});
  openSamples(dst);
  src.exec("CREATE TABLE price_report_snapshots(day,time,data); CREATE TABLE price_report_samples(day,tool,item,actor,time,price,hits);");
  const now=Date.UTC(2026,11,16,6), day=dayOf(now);
  const item="lunaSweetEokPrice",tool="pet";
  for(const age of [0,5]) {
    src.prepare("INSERT INTO price_report_samples VALUES(?,?,?,?,?,?,?)")
      .run(day-age,tool,item,"a".repeat(64),now-age*DAY,880,3);
  }
  for(const key of [-1,day-5]) {
    src.prepare("INSERT INTO price_report_snapshots VALUES(?,?,?)")
      .run(key,now,JSON.stringify([{tool,item,price:700,count:6}]));
  }
  assert.deepEqual(importReports(src,dst,now),{samples:1,days:1});
  assert.deepEqual(importReports(src,dst,now),{samples:0,days:0});
  const stats=openSummary(dst);
  assert.equal(stats.dashboard(now,"live").rows[0].duplicates,2);
  assert.equal(stats.dashboard(now,-1).time,null);
  assert.deepEqual(stats.history({tool,item,days:7,end:day}).points.map(row=>({...row})),[{day:day-5,price:700,count:6}]);
});
