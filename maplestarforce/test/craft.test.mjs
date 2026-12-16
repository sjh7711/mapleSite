import { test } from "node:test";
import assert from "node:assert/strict";
import { filterProducts, groupInput, mesoText } from "../src/shared/craft-format.js";
import { calculate } from "../src/shared/craft-cost.js";
import { products, readPrices, shop, names } from "../src/shared/craft-catalog.js";

test("품목 검색은 공백을 무시하고 순서가 맞는 글자만 찾는다", () => {
  const options = Object.values(products).map(p => ({ label: p.name }));
  for (const query of ["소재","형재","소 재 획","소형재물획득의비약"])
    assert.deepEqual(filterProducts(options,query), [{ label: products.small.name }]);
  for (const query of ["재소","소소","획재"]) assert.deepEqual(filterProducts(options,query), []);
  assert.equal(filterProducts(options,"  ").length, options.length);
  assert.deepEqual(filterProducts(options, "마숄"), [{ label: products.shoulder.name }]);
});
test("메소 합계는 억·만으로, 단가는 1메소까지 표시한다", () => {
  assert.equal(mesoText(3600000000), "36억");
  assert.equal(mesoText(4068000000), "40억 6,800만");
  assert.equal(mesoText(99999999), "1억");
  assert.equal(mesoText(3203889, true), "320만 3,889");
  assert.equal(mesoText(-125000000), "-1억 2,500만");
  assert.equal(mesoText(8000), "8,000");
  assert.equal(mesoText(0), "0");
});
test("실시간 쉼표와 중간 입력 시 커서 보정, 빈칸과 0 구분", () => {
  assert.deepEqual(groupInput("3580000",7), { amount:3580000, text:"3,580,000", caret:9 });
  assert.deepEqual(groupInput("1,2345",3), { amount:12345, text:"12,345", caret:2 });
  assert.equal(groupInput("",0).amount, null);
  assert.equal(groupInput("0",1).amount, 0);
  assert.equal(groupInput("-01",3), null);
});

const prices = { ...shop, small: 2500, seedOil: 1000, seed: 80, crystal: 1000, stone: 200, wealthRecipe: 4000 };
const run = (args = {}, map = prices) => calculate({ id: "small", count: 10, ...args }, map);
const approx = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a + " != " + b);

test("시세는 상점만 기본 입력, 0은 보유 재료, 빈칸은 미정", () => {
  assert.deepEqual(readPrices({}), shop);
  assert.deepEqual(readPrices({ ...shop, seed: 0, stone: -1, bottle: null, fake: 4 }), { ...shop, seed: 0, bottle: null });
  const r = run({}, shop);
  assert.deepEqual(r.missing, ["seedOil", "crystal", "stone", "wealthRecipe"]);
  assert.deepEqual([r.breakEven, r.profit, r.net], [null, null, null]);
  assert.equal(run({}, { ...prices, small: null }).breakEven, 1755);
});
test("소재비 10개 요청은 2회 12개 전량 판매, 수수료 차감, 올림 판매가", () => {
  const r = run();
  assert.deepEqual([r.batches,r.quantity,r.need,r.recipes,r.cost], [2,12,10,1,20000]);
  assert.deepEqual([r.breakEven,r.revenue,r.net,r.profit,r.roi], [1755,30000,28500,8500,42.5]);
  assert.equal(run({ fee: 3 }).profit, 9100);
  assert.equal(run({}, { ...prices, small: null }).roi, null);
});
test("90% 가공은 기댓값으로 계산하고 중간재 구매비를 중복하지 않는다", () => {
  const r = run({ mode: "alt", recover: true }, { ...prices, purple: 100 });
  assert.equal(r.rows.some(row => row.key === "seedOil"), false);
  approx(r.rows[0].amount, 60/0.9);
  approx(r.rows[1].amount, 10/0.9);
  approx(r.cost, 10000 + (80*6 + 1000 - 0.1*95)*10/0.9);
  assert.deepEqual([r.plan.main,r.plan.alt], [10,12]);
  assert.equal(run({ mode: "main" }).plan.main, 22);
  assert.equal(run({ mode: "buy", recover: true }).missing.length, 0);
});
test("피로도 자정 초기화와 24시간 만료 경계는 서로 독립", () => {
  const r = run({ count: 1200, start: 23 * 3600 });
  assert.equal(r.recipes, 1);
  assert.deepEqual(r.plan.days.map(d => d.main), [500,500]);
  const midnight = run({ count: 1200, start: 0 });
  assert.equal(midnight.recipes, 1);
  assert.ok(midnight.plan.days[0].recipeAt > 100 * 4.5);
  assert.deepEqual(midnight.plan.days.map(d => d.turns), [100,100]);
  const late = run({ count: 1200, start: 86399 });
  assert.deepEqual(late.plan.days.map(d => d.recipes), [0,1,0]);
  assert.deepEqual(late.plan.days.map(d => d.turns), [0,100,100]);
  assert.equal(run({ count: 1206, start: 12 * 3600 }).recipes, 2);
  assert.equal(run({ count: 12, main: 0, active: 1, start: 23 * 3600 }).recipes, 1);
  assert.equal(run({ count: 12, main: 0, active: 2, start: 23 * 3600 }).recipes, 0);
  assert.equal(run({ count: 12, start: 86399 }).plan.days.length, 2);
  assert.equal(run({ count: 12, main: 5, start: 3600 }).plan.days.length, 2);
});
test("본캐의 가공 피로도만 완제품 제작과 공유한다", () => {
  const r = run({ count: 600, mode: "main", start: 18*3600 });
  const a = run({ count: 600, mode: "alt", start: 18*3600 });
  assert.deepEqual([r.plan.days.length,r.recipes,a.plan.days.length,a.recipes], [3,1,2,1]);
  assert.equal(r.expense, a.expense);
  assert.equal(run({ mode:"alt", main: 0 }).plan.days[0].turns, 0);
});
test("오일 1,000개 전량 준비 후 레시피 한 장으로 소형 재획비 600개씩 이틀간 제작", () => {
  const base = { mode: "alt", count: 1200, start: 16 * 3600 + 41 * 60 };
  for (const [altCount,work] of [[1,[500,500,112]], [2,[1000,112]], [3,[1112]]]) {
    const r = run({ ...base, altCount });
    const { days, prepDays, craftDays, main, alt } = r.plan;
    assert.deepEqual([r.need, r.recipeCapacity, r.recipes, main, alt], [1000,1200,1,1000,1112]);
    assert.deepEqual([prepDays, craftDays, days.length], [work.length,2,work.length+1]);
    assert.deepEqual(days.map(d => d.processing), [...work,0]);
    assert.ok(days.every(d => d.alt === d.processing && d.alt <= altCount * 500));
    assert.deepEqual(days.filter(d => d.turns).map(d => d.turns * 6), [600,600]);
    assert.equal(days[prepDays-1].recipes, 1);
    assert.equal(days[prepDays-1].craftAt, days[prepDays-1].recipeAt);
    assert.equal(days.at(-1).craftAt, 0);
    assert.equal(days.at(-1).recipeAt, null);
    assert.ok(days[prepDays-1].recipeAt >= work.at(-1) * 4.5);
    assert.equal(r.rows.find(line => line.kind === "recipe").total, prices.wealthRecipe);
  }
  const direct = run({ ...base, mode: "main" });
  assert.deepEqual(direct.plan.days.map(d => d.main), [500,500,112,500,500]);
  assert.deepEqual(direct.plan.days.map(d => d.recipes), [0,0,0,1,0]);
  assert.equal(direct.cost, run(base).cost);
  const buy = run({ ...base, mode: "buy" });
  assert.deepEqual([buy.plan.prepDays,buy.plan.craftDays,buy.plan.days.length], [0,2,2]);
});
test("다른 캐릭터는 첫날부터 매일 1명당 500을 쓴다", () => {
  const r = run({ mode: "alt", altCount: 3, alt: 100, count: 1200, start: 3600 });
  assert.deepEqual(r.plan.days.map(d => d.alt), [1112,0]);
  assert.deepEqual(r.plan.days.map(d => d.main), [500,500]);
  const late = run({ mode: "alt", altCount: 3, count: 1200, start: 86340 });
  assert.deepEqual(late.plan.days.map(d => d.alt), [13,1099,0]);
  assert.deepEqual(late.plan.days.map(d => d.turns), [0,100,100]);
});
test("기존 레시피는 재료 준비 중에도 만료되고 남은 경우에만 먼저 사용한다", () => {
  const base = { mode: "alt", count: 1200, start: 3600 * 10, active: 24 };
  assert.equal(run({ ...base, altCount: 1 }).recipes, 1);
  assert.equal(run({ ...base, altCount: 3 }).recipes, 0);
  assert.equal(run({ ...base, altCount: 3, active: 1 }).recipes, 1);
  const partial = run({ count: 1206, start: 3600, active: 0.01 });
  assert.deepEqual(partial.plan.days.map(d => d.turns), [8,100,93]);
  assert.equal(partial.recipes, 1);
});
test("남은 피로도와 성공률, 품목별 1장당 상한을 구분한다", () => {
  assert.deepEqual(run({ count: 1200, main: 495 }).plan.days.map(d => d.turns), [0,100,100]);
  assert.deepEqual(run({ count: 1194, main: 495 }).plan.days.map(d => d.turns), [99,100]);
  assert.equal(run({ count: 1200, success: 90 }).recipes, 2);
  assert.equal(run({ count: 1200, success: 90 }).recipeCapacity, 1200);
  assert.equal(run({ id: "str" }).recipeCapacity, 1000);
  assert.equal(run({ id: "hero" }).recipeCapacity, 600);
  assert.equal(run({ fatigue: 6 }).recipeCapacity, 996);
  assert.equal(run({ id: "dominator" }).recipeCapacity, 1);
  assert.equal(run({ id: "ring" }).recipeCapacity, 0);
});
test("도미네이터는 일회용 레시피, 성공한 개수에만 가위를 반영", () => {
  const r = run({ id:"dominator", count:9, success:90, mode:"main" });
  assert.deepEqual([r.recipes, r.need, r.rows.at(-1).amount], [10,100,9]);
  assert.equal(run({ id:"dominator", scissors:false }).rows.some(row => row.key === "scissors"), false);
  assert.equal(run({ id:"ring" }).recipes, 0);
  for (const id of ["str", "int", "dex", "luk"]) {
    assert.equal(run({ id, count:6 }).quantity, 10);
    assert.equal(products[id].intermediate, "flowerOil");
  }
});
test("각 품목별 최소 가격과 일정, 입력 상한 검사", () => {
  for (const id of Object.keys(products)) {
    for (const mode of ["buy", "main", "alt"]) {
      const all = Object.fromEntries(Object.keys(names).map(key => [key, 1400]));
      const base = { id, mode, count: 41, start: 2360, main: 20, recover: true };
      const r = run(base, all);
      assert.equal(r.missing.length, 0);
      assert.ok(run(base, { ...all, [id]: r.breakEven }).profit >= -1e-6);
      assert.ok(run(base, { ...all, [id]: r.breakEven-1 }).profit < 0);
      assert.ok(r.plan.days.every((d, i) => d.main <= (i ? 500 : 20) && d.alt <= 500));
      assert.equal(r.plan.days.reduce((s,d) => s + d.turns,0), r.batches);
    }
  }
  for (const invalid of [{count:0},{success:0},{altCount:0},{altCount:1.2},{altCount:1000},{start:86400},{active:25},{main:501},{count:1.3},{fee:7}])
    assert.throws(() => run(invalid), RangeError);
});
