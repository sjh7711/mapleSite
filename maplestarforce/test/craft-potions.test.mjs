import test from "node:test";
import assert from "node:assert/strict";
import { calculate } from "../src/shared/craft-cost.js";
import { buildCatalog, recipeCopy } from "../src/shared/extra-recipes.js";
import { readPrices } from "../src/shared/craft-catalog.js";
import { priceItems } from "../src/shared/price-reports.js";
import { updateSettings } from "../src/shared/calculator-settings.js";

const { products } = buildCatalog({});
const stats = [
  ["enhancedStr", "힘", "str", "wisdom"], ["enhancedDex", "민첩", "dex", "lithium"],
  ["enhancedInt", "지능", "int", "wisdom"], ["enhancedLuk", "행운", "luk", "lithium"],
];

test("향상된 물약은 일반 물약과 별도 시세·레시피를 쓰며 각 5개씩 생산한다", () => {
  for (const [id, stat, base, mineral] of stats) {
    const p = products[id];
    assert.equal(p.name, "향상된 10단계 " + stat + "의 물약");
    assert.deepEqual(p.materials, { [base]: 5, [mineral]: 1 });
    assert.equal(recipeCopy(id).book, "permanent");
    assert.equal(recipeCopy(base).book, "day");
    assert.equal(products[base].intermediateOnly, true);
    assert.equal(priceItems.craft.get(base).kind, "재료");
    assert.equal(priceItems.craft.get(id).kind, "완제품");
    assert.equal(priceItems.craft.get(p.recipe).kind, "레시피");
    const prices = readPrices({ [base]: 100, [mineral]: 20, [p.recipe]: 500 });
    assert.equal(prices[id], undefined);
    const r = calculate({ id, count: 6 }, prices);
    assert.deepEqual([r.quantity, r.plan.main, r.expense, r.recipes, r.recipeCapacity], [10, 10, 1540, 1, 0]);
    const owned = calculate({ id, count: 6, learned: new Set([p.recipe]) }, prices);
    assert.deepEqual([owned.expense, owned.recipes], [1040, 0]);
    assert.equal(calculate({ id, count: 1250 }, prices).recipes, 1);
  }
});

test("일반 물약 직접 제작 시 24시간 책과 보라 가루, 오일과 광물을 중복 없이 계산한다", () => {
  for (const [id, , base, mineral] of stats) {
    const modes = { [base]: "main", [mineral]: "alt", flowerOil: "alt" };
    const r = calculate({ id, count: 6, modes }, {});
    const rows = Object.fromEntries(r.rows.map(row => [row.key, row.amount]));
    assert.equal(rows[base + "Recipe"], 1);
    assert.equal(rows[id + "Recipe"], 1);
    assert.equal(rows.purple, 6);
    assert.equal(rows.black, undefined);
    assert.equal(rows.bottle, 10);
    assert.equal(rows.flower, 40);
    assert.equal(rows[mineral === "wisdom" ? "ore" : "lithiumOre"], 2 / 0.9 * 6);
    assert.equal(rows[base], undefined);
    assert.deepEqual([r.plan.main, r.plan.alt], [20, 10]);
    const large = calculate({ id, count: 1005, modes: { [base]: "main" } }, {});
    assert.equal(large.rows.find(x => x.key === base + "Recipe").amount, 2);
    assert.equal(large.recipes, 1);
  }
});

test("고급 보스 킬러는 일반 비약과 오일을 구입하거나 제작하고 별도 레시피를 쓰지 않는다", () => {
  const input = { id: "advancedBossKiller", count: 5 };
  const prices = { bossKiller: 100, hyssopOil: 10, spell: 20, radiant: 30, bottle: 800, twilight: 1, time: 1, magic: 1 };
  const bought = calculate(input, prices);
  assert.deepEqual([bought.quantity, bought.expense, bought.recipes, bought.plan.main], [6, 750, 0, 30]);
  assert.equal(products.bossKiller.skill, "연금술 장인");
  assert.equal(products.advancedBossKiller.skill, "연금술 명장");
  const made = calculate({ ...input, modes: { bossKiller: "main", hyssopOil: "alt" } }, prices);
  assert.deepEqual([made.needs.bossKiller, made.needs.hyssopOil, made.plan.main, made.plan.alt], [3, 50, 40, 56]);
  assert.equal(made.rows.some(x => ["bossKiller", "hyssopOil", "greatHero"].includes(x.key)), false);
  assert.equal(made.rows.find(x => x.key === "hyssop").amount, 50 / 0.9 * 6);
});

test("관리자 영구 레시피 복원 및 다른 캐릭터의 최초 습득 비용", () => {
  const id = "enhancedStr";
  const value = { ...recipeCopy(id), fatigue: 10 };
  const saved = updateSettings({entries:{}, revision:0}, {section:"recipes", id, value, revision:0});
  assert.equal(buildCatalog(saved.entries).products[id].permanent, true);
  const restored = updateSettings(saved, {section:"recipes", id, value:recipeCopy(id), revision:1});
  assert.deepEqual(restored.entries, {});
  const custom = { ...recipeCopy("str"), book:"permanent" };
  const result = calculate({ id, count:1500, modes:{str:"alt"}, altCount:2, learned:new Set(["strRecipe"]) },
    {}, buildCatalog({str:custom}).products);
  assert.equal(result.rows.find(row => row.key === "strRecipe").amount, 2);
});
