import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSamples, makeBatch } from "../tools/price-reports/samples.mjs";
import { createReader } from "../tools/price-reports/reader.mjs";
import { dayOf } from "../tools/price-reports/statistics.mjs";

const pet=price=>({tool:"pet",values:[{item:"lunaSweetEokPrice",price}]});
test("시세 일괄 저장은 브라우저·품목·한국 날짜를 구분하고 중복 횟수와 최신 값만 남긴다",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const commits=[];
  const q=openSamples(db,{onCommit:n=>commits.push(n)});
  const midnight=Date.UTC(2026,11,16,15);
  const pending=[
    q.enqueue(pet(3),"a",midnight-1),
    q.enqueue(pet(4),"a",midnight),
    q.enqueue(pet(5),"b",midnight),
    q.enqueue(pet(6),"a",midnight+2),
    q.enqueue(pet(7),"a",midnight+1),
    q.enqueue({tool:"craft",values:[{item:"seedOil",price:8}]},"a",midnight+1)
  ];
  assert.equal(db.prepare("SELECT COUNT(*) n FROM samples").get().n,0);
  q.flush();
  await Promise.all(pending);
  assert.deepEqual(commits,[4]);
  assert.deepEqual(db.prepare("SELECT day,price,hits FROM samples ORDER BY price").all()
    .map(r=>[r.day-dayOf(midnight),r.price,r.hits]),[[-1,3,1],[0,5,1],[0,6,3],[0,8,1]]);
  assert.equal(db.prepare("SELECT count(*) n FROM samples WHERE actor IN ('a','b')").get().n,0);
});

test("저장 실패 시 묶음을 전부 롤백하며 다음 요청은 다시 저장한다",async t=>{
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  const q=openSamples(db,{batchOptions:{maxRequests:2,delay:10}});
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON samples WHEN NEW.price=9 BEGIN SELECT RAISE(ABORT,'fixture'); END;");
  const result=await Promise.allSettled([q.enqueue(pet(8),"a",50),q.enqueue(pet(9),"b",51)]);
  assert.deepEqual(result.map(r=>r.status),["rejected","rejected"]);
  assert.equal(db.prepare("SELECT count(*) n FROM samples").get().n,0);
  await q.enqueue(pet(10),"a",52);
  assert.equal(db.prepare("SELECT price FROM samples").get().price,10);
});
test("최대 행과 요청 수 각각에서 타이머를 기다리지 않고 저장한다",async()=>{
  const writes=[];
  const q=makeBatch(rows=>writes.push([...rows].length),{maxRows:2,maxRequests:3});
  const row=actor=>({day:1,actor,hits:1});
  await Promise.all(["a","b","c","c","c"].map(id=>q.add([row(id)])));
  assert.deepEqual(writes,[2,1]);
});

test("별도 집계 작업에서 동시에 조회하고 DB 재개방 후에도 승인된 가격은 유지된다",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"prices-read-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,"prices.sqlite");
  const db=new DatabaseSync(path);
  const q=openSamples(db);
  const now=Date.now()-100;
  const pending=q.enqueue(pet(200),"a",now);
  q.flush();await pending;
  db.close();
  const reader=createReader(path);
  try {
    const [a,b]=await Promise.all([reader.query("live"),reader.query("live")]);
    assert.equal(a.rows[0].price,200);
    assert.equal(a.rows[0].today?.price ?? a.rows[0].price,200);
    assert.equal(b.time,a.time);
    assert(!JSON.stringify(a).includes("actor"));
    assert.equal((await reader.query(-1)).rows[0].count,1);
  } finally {await reader.close();}
});
