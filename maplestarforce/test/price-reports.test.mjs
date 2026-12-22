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
test("자석펫 경매장 다섯 품목만 묶음·마리·개당 메소 단위로 받는다", () => {
  const values = [
    ["wonderBerryAuctionBundleEokPrice","27.01"], ["wonderBlackEokPrice","17"],
    ["lunaSweetEokPrice","18"], ["lunaDreamEokPrice","0.325"], ["lunaKeyEokPrice","10"]
  ].map(([item, value]) => ({ item, price: toMeso("pet", value) }));
  assert.deepEqual(values.map(v=>v.price), [2701000000,1700000000,1800000000,32500000,1000000000]);
  assert(validate({ tool:"pet", values }));
  assert.equal(priceItems.pet.size,5);
  assert(!validate({ tool:"pet", values:[values[0],values[0]] }));
  for (const item of ["cashWonPerEok","mesoMarketMaplePointsPerEok","lunaCrystalMaplePoints",
    "wonderBerryBundleMaplePoints","auctionFeeRate","wonderBlackEventIncreasePercent","seedOil"]) {
    assert(!validate({ tool:"pet", values:[{item,price:12345}] }));
  }
  for (const price of [0,-1,1.5,1e14+1]) assert(!validPrice("pet","lunaSweetEokPrice",price));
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

test("유효 분포와 제외 가격의 합계는 중복 제거 후 표본 수와 일치하며 식별값은 남기지 않는다",()=>{
  const sample = [100,100,101,102,102,103,103,104,105,1,1000].map((v,i)=>row(v,i,i*DAY/5));
  const stat = summarize([...sample,{...row(999,0,DAY),hits:4}],now);
  const { bins, rules, min, q1, median, q3, max, middle } = stat.detail;
  assert.deepEqual([min,q1,median,q3,max],[100,101,102,103,105]);
  assert.equal(bins.reduce((n,b)=>n+b.count,0),stat.count);
  assert.deepEqual([stat.latest,middle,stat.duplicates,stat.excluded],[5,4,4,2]);
  assert.deepEqual(rules[0].below,[{from:1,to:1,count:1}]);
  assert.deepEqual(rules[0].above,[{from:1000,to:1000,count:1}]);
  assert.doesNotMatch(JSON.stringify(stat.detail),/actor|"time"|"hits"/);
  assert.equal(summarize([row(987654,1)],now).detail.rules[0].enabled,false);
  assert.deepEqual(summarize(rows(50),now).detail.bins,[{from:100,to:100,count:50}]);
});

test("정확히 20% 변동한 시점에서 급변을 감지하고 각 기간별로 이상치를 검사한다",()=>{
  const data = [...rows(10,100).map(x=>({...x,time:now-DAY})),...rows(10,120).map(x=>({...x,actor:"new"+x.actor})),row(999,50),row(5,60,2*DAY)];
  const stat=summarize(data,now);
  assert.equal(stat.status,"검토");
  assert.deepEqual([stat.shift,stat.count,stat.excluded,stat.detail.middle],[true,20,2,10]);
  assert.deepEqual(stat.detail.rules.map(r=>[r.median,r.below.length,r.above.length]),[[120,0,1],[100,1,0]]);
  assert.equal(summarize(data.map(r=>r.price===120?{...r,price:119}:r),now).shift,false);
});

test("표본 분포 크기는 가격 종류와 관계없이 제한되고 최저·최고 가격을 포함한다",()=>{
  const stat=summarize(rows(501).map((r,i)=>({...r,price:(i+1)*1000000000})),now);
  assert.equal(stat.detail.bins.length,8);
  assert.equal(stat.detail.bins.at(-1).to,501000000000);
  assert.equal(stat.detail.bins.reduce((n,b)=>n+b.count,0),501);
  assert.equal(stat.status,"검토");
});
