import { test } from "node:test";
import assert from "node:assert/strict";
import { priceItems, toMeso, validPrice } from "../src/shared/price-reports.js";
import { summarize, dayOf, DAY, HOUR } from "../functions/_lib/price-statistics.js";
import { validate } from "../functions/_lib/price-report-validation.js";

const now = Date.UTC(2026,11,16,10);
const report = (price=3580000) => ({tool:"craft",values:[{item:"seedOil",price}]});
const row = (price, i, age=0) => ({actor:"a"+i,time:now-age,price});
const rows = (n,price=100) => Array.from({length:n},(_,i)=>row(price,i));


test("억과 메소 단위 정규화, 상점과 가위 및 임의 레벨 제외",()=>{
  assert.equal(toMeso("starforce","0.12"),12000000);
  assert.equal(toMeso("craft","3,580,000"),3580000);
  assert.equal(toMeso("starforce","1e4"),null);
  for (const key of ["bottle","flask","mold","polish","scissors"]) assert(!priceItems.craft.has(key));
  for (const key of ["level-135","astra-secondary","destiny-weapon"]) assert(!priceItems.starforce.has(key));
  for (const key of ["wealthRecipe","seedOil","small","seed"]) assert(priceItems.craft.has(key));
  assert(validPrice("starforce","dreamy-belt",3500000000));
  assert(!validPrice("starforce","seedOil",1));
});
test("가격 외 정보, 초과 수량, 닉네임 등 추가 필드, 잘못된 가격 거절",()=>{
  assert(validate(report()));
  for(const body of [{...report(),consent:false},{...report(),nickname:"x"},{...report(),world:"x"},
    {...report(),tool:"constructor"}, {...report(),values:[]}, {...report(),values:[...report().values,...report().values]},
    {...report(),values:[{item:"seed",price:1,character:"x"}]},report(0),report(-1),report(1.3),report(1e12)]) {
    assert.equal(validate(body),false);
  }
});
test("중복 입력과 72시간 만료, 사분위 범위 밖 가격을 구분한다",()=>{
  const sample = [355,358,359,360,361,35,3580].map((p,i)=>row(p,i));
  const r = summarize([...sample,row(800,0,1000),row(1,9,3*DAY)],now);
  assert.deepEqual([r.count,r.price,r.duplicates,r.excluded,r.status],[5,359,1,2,"부족"]);
  assert.equal(summarize([row(1,0,3*DAY)],now),null);
  assert.equal(summarize([...rows(12),row(1000,20)],now).excluded,1);
});
test("최근 24/48/72시간 100/70/40 가중치 및 표본 기준",()=>{
  const mix = [row(101,0),row(101,1),row(98,2,DAY),row(99,3,DAY),row(100,4,2*DAY)];
  assert.equal(summarize(mix,now).price,101);
  assert.equal(summarize(rows(9),now).status,"부족");
  assert.equal(summarize(rows(10),now).status,"참고");
  assert.equal(summarize(rows(30),now).status,"후보");
  assert.equal(summarize(rows(30),now+DAY).status,"참고");
  const spike = summarize([...rows(25).map(x=>({...x,time:now-DAY})),...rows(5,160).map(x=>({...x,actor:x.actor+"x"}))],now);
  assert.equal(spike.shift,true);
  assert.deepEqual([spike.status,spike.excluded],["검토",0]);
});
