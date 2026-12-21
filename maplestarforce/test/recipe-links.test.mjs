import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCatalog, recipeCopy } from "../src/shared/extra-recipes.js";
import { updateSettings } from "../src/shared/calculator-settings.js";
import { readPrices } from "../src/shared/craft-catalog.js";
import { calculate } from "../src/shared/craft-cost.js";

const empty = { revision: 0, entries: {} };
const save = (doc, id, value) => updateSettings(doc, { section: "recipes", revision: doc.revision, id, value });
const material = (name, amount, source = "auto") => ({ name, amount, price: null, source });
const item = (name, materials) => ({ ...recipeCopy("whetstone"), name, materials });

test("기본 품목 수정·개별 복원은 저장한 다른 품목과 기존 시세 키를 유지한다", () => {
  const small = { ...recipeCopy("small"), yield: 8 };
  const first = save(empty, "small", small);
  const second = save(first, "seedOil", { ...recipeCopy("seedOil"), yield: 2, success: 50, fatigue: 3,
    byproduct: { name: "새 가루", chance: 25, amount: 2 } });
  const { products, names } = buildCatalog(second.entries);
  const key = products.seedOil.byproduct.key;
  assert.equal(names[key], "새 가루");
  const result = calculate({ id: "small", count: 10, modes: { seedOil: "alt" }, recover: true },
    { seed: 2, flask: 3, [key]: 10, bottle: 1, crystal: 1, stone: 2, wealthRecipe: 3 }, products);
  assert.deepEqual([result.quantity, result.needs.seedOil, result.plan.alt, result.plan.main], [16, 10, 30, 10]);
  assert.equal(result.byproducts[key], 5);
  assert.equal(result.credit, 47.5);
  assert.equal(result.expense, 163);
  assert.equal(result.units.seedOil, 10.25);
  const restored = save(second, "seedOil", recipeCopy("seedOil"));
  assert.deepEqual(Object.keys(restored.entries), ["small"]);
  assert.equal(buildCatalog(restored.entries).products.seedOil.success, 90);
  assert.deepEqual(save(restored, "small", recipeCopy("small")).entries, {});
  assert.throws(() => save(first, "small", { ...small, name: "바뀐 이름" }), { status: 400 });
  assert.throws(() => save(first, "__proto__", small), { status: 400 });
});

test("중간재·완제품 자동 연결, 합산 후 묶음 올림, 동일 재료의 구매 전용 수량 분리", () => {
  const a = save(empty, "", { ...item("중간 가공품", [material("현자의 돌", 4)]), intermediateOnly: true, yield: 3 });
  const b = save(a, "", item("가공 비약", [material("중간가공품", 2)]));
  const c = save(b, "", item("주문 비약", [material("중간 가공품", 1, "buy")]));
  const final = save(c, "", item("최종 비약", [
    material("중간 가공품", 1), material("가공 비약", 1), material("주문 비약", 1),
  ]));
  const { products } = buildCatalog(final.entries);
  const modes = { [a.id]: "alt", [b.id]: "main", [c.id]: "main" };
  const result = calculate({ id: final.id, count: 1, modes }, { stone: 3, [a.id]: 5 }, products);
  assert.equal(result.needs[a.id], 3);
  assert.deepEqual(result.rows.map(row => [row.key, row.amount]), [["stone", 4], [a.id, 1]]);
  assert.deepEqual([result.plan.main, result.plan.alt, result.expense], [30, 10, 17]);
  assert.deepEqual(products[c.id].links, []);
  assert.equal(result.units[b.id], 8);
  assert.throws(() => save(final, a.id, { ...a.entries[a.id], materials: [material("최종 비약", 1)] }), /순환/);
  const deleted = save(final, a.id, null);
  const next = buildCatalog(deleted.entries);
  assert.deepEqual(next.products[b.id].links, []);
});

test("기본 레시피의 구매 전용 설정과 복원, 기존 추가 품목의 자동 연결", () => {
  const original = recipeCopy("small");
  original.materials[0].source = "buy";
  const doc = save(empty, "small", original);
  const result = calculate({ id: "small", count: 6, modes: { seedOil: "main" } }, {}, buildCatalog(doc.entries).products);
  assert.equal(result.rows[0].key, "seedOil");
  assert.equal(result.plan.main, 5);
  const restored = save(doc, "small", null);
  assert.deepEqual(buildCatalog(restored.entries).products.small.links, ["seedOil"]);
  const prev = save(restored, "", item("새 완제품", [{ name: "새 중간재", amount: 1 }]));
  const added = save(prev, "", { ...item("새 중간재", [material("현자의 돌", 1)]), intermediateOnly: true });
  const previousKey = Object.keys(buildCatalog(prev.entries).products[prev.id].materials)[0];
  const next = buildCatalog(added.entries);
  assert.deepEqual(next.products[prev.id].links, [added.id]);
  assert.equal(readPrices({ [previousKey]: 750 }, next)[added.id], 750);
  assert.equal(readPrices({ [previousKey]: 750, [added.id]: 0 }, next)[added.id], 0);
});

test("중간재별 피로도 한도, 24시간 레시피와 1회용 레시피를 개별 계산한다", () => {
  const oil = { ...recipeCopy("seedOil"), fatigue: 300, success: 100, book: "day", bookName: "가공법" };
  const doc = save(empty, "seedOil", oil);
  const run = entries => calculate({ id: "small", count: 6, modes: { seedOil: "alt" }, altCount: 2 }, {}, buildCatalog(entries).products);
  const result = run(doc.entries);
  assert.deepEqual(result.plan.days.map(d => d.alt), [600, 600, 300]);
  assert.equal(result.stages[0].recipes, 3);
  assert.equal(result.recipes, 1);
  assert.equal(run(save(doc, "seedOil", { ...oil, book: "once" }).entries).stages[0].recipes, 5);
});

test("잘못된 조달 방식과 부산물 데이터는 저장할 수 없다", () => {
  const oil = recipeCopy("seedOil");
  for (const patch of [{ chance: 101 }, { amount: -1 }, { chance: 0 }, { name: "<script>" }]) {
    assert.throws(() => save(empty, "seedOil", { ...oil, byproduct: { ...oil.byproduct, ...patch } }), { status: 400 });
  }
  assert.throws(() => save(empty, "seedOil", { ...oil, materials: [material("현자의 돌", 2, "invalid")] }), { status: 400 });
});

test("낱개 가공은 소수 수요를 반올림하지 않고 피로도만 올림한다", () => {
  const result = calculate({ id: "small", count: 6, success: 90, modes: { seedOil: "main" } }, {});
  assert.ok(Math.abs(result.rows.find(r => r.key === "seed").amount - 30 / 0.9 / 0.9) < 1e-8);
  assert.equal(result.plan.processed, 7);
});
