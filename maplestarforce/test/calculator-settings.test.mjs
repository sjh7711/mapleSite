import test from "node:test";
import assert from "node:assert/strict";
import { ABILITY_JOB_PRESETS } from "../src/data/ability-job-presets.js";
import { originalJob, validatedJob } from "../src/shared/job-defaults.js";
import { buildCatalog, recipeCopy } from "../src/shared/extra-recipes.js";
import { calculate } from "../src/shared/craft-cost.js";
import { readPrices } from "../src/shared/craft-catalog.js";
import { updateSettings } from "../src/shared/calculator-settings.js";

function start() {
  const store = { ability: { revision: 0, entries: {} }, recipes: { revision: 0, entries: {} } };
  return {
    settings: section => store[section],
    saveSettings(section, body) {
      store[section] = updateSettings(store[section], { ...body, section });
      return store[section];
    },
  };
}

test("직업별 일반·고급·사냥 기본 조합은 등급별 유효 수치 세 줄이고 개별 복원된다", () => {
  const db = start();
  for (const job of ABILITY_JOB_PRESETS) {
    const defaults = originalJob(job.id);
    assert.deepEqual(validatedJob(defaults), defaults);
  }
  const id = "나이트로드";
  const value = originalJob(id);
  value.boss[0].minimum = 17;
  const write = revision => db.saveSettings("ability", { revision, id, value });
  assert.deepEqual(write(0).entries[id], value);
  assert.throws(() => write(0), { status: 409 });
  value.hunt[2] = value.hunt[1];
  assert.throws(() => write(1), { status: 400 });
  value.hunt = originalJob(id).hunt;
  value.advanced[2].minimum = 9999;
  assert.throws(() => write(1), { status: 400 });
  assert.throws(() => db.saveSettings("ability", { id: "__proto__", revision: 1, value }), { status: 400 });
  assert.deepEqual(db.saveSettings("ability", { revision: 1, id, value: originalJob(id) }).entries, {});
});

test("추가한 레시피의 새 재료·공통 레시피·시세·생산량을 유지하고 수정/삭제한다", () => {
  const db = start();
  const value = { ...recipeCopy("small"), name: "시험용 비약", yield: 4, fatigue: 10 };
  value.materials.push({ name: "시험용 병", amount: 2, price: 99 });
  const first = db.saveSettings("recipes", { id: "", revision: 0, value });
  const id = first.id;
  const cat = buildCatalog(db.settings("recipes").entries);
  const item = cat.products[id];
  assert.equal(item.recipe, "wealthRecipe");
  assert.equal(item.intermediate, "seedOil");
  const key = Object.keys(item.materials).at(-1);
  const prices = readPrices({ [id]: 50000, seedOil: 10, crystal: 20, stone: 30, wealthRecipe: 100 }, cat);
  assert.equal(prices[key], 99);
  const result = calculate({ id, count: 5 }, prices, cat.products);
  assert.deepEqual([result.batches, result.quantity, result.plan.main, result.recipes], [2, 8, 20, 1]);
  assert.equal(result.expense, 2 * (50 + 40 + 30 + 800 + 198) + 100);
  const change = { ...value, book: "once", bookName: "새 제작 레시피" };
  const second = db.saveSettings("recipes", { id, revision: 1, value: change });
  assert.equal(second.id, id);
  assert.equal(calculate({ id, count: 5 }, prices, buildCatalog(second.entries).products).recipes, 2);
  assert.deepEqual(db.saveSettings("recipes", { id, revision: 2, value: null }).entries, {});
  assert.equal(readPrices(prices)[id], 50000);
});

test("기존 품목 덮어쓰기와 중복 재료, 잘못된 이름·가격·피로도는 저장하지 않는다", () => {
  const db = start();
  const base = { ...recipeCopy("small"), name: "시험용" };
  for (const bad of [{ name: "소형재물획득의비약" }, { name: "<img>" }, { fatigue: 0 }, { yield: -1 },
      { materials: [] }, { success: 101 }, { book: "other" }, { materials: [...base.materials, base.materials[0]] },
      { materials: [{ name: "최고급 포션 빈 병", amount: 1, price: 999 }] }]) {
    assert.throws(() => db.saveSettings("recipes", { revision: 0, id: "", value: { ...base, ...bad } }), { status: 400 });
  }
  assert.throws(() => db.saveSettings("recipes", { revision: 0, id: "hero", value: null }), { status: 400 });
  assert.deepEqual(db.settings("recipes").entries, {});
});

test("고급 대영웅의 비약은 2개씩 생산하고 일반 비약·오일·피로도를 중복 계산하지 않는다", () => {
  const input = { id: "advancedHero", count: 5 };
  const prices = { greatHero: 100, hyssopOil: 10, spell: 20, radiant: 30, bottle: 800, twilight: 1, time: 1, magic: 1 };
  const bought = calculate(input, prices);
  assert.deepEqual([bought.quantity, bought.plan.main, bought.recipes, bought.expense], [6, 30, 0, 750]);
  assert.deepEqual(bought.rows.map(r => [r.key, r.amount]), [["greatHero", 3], ["hyssopOil", 30], ["spell", 3], ["radiant", 3]]);
  const made = calculate({ ...input, makeBase: true, main: 5 }, prices);
  assert.equal(made.expense, 50*10 + 2*(800 + 3 + 15 + 10) + 3*(20 + 30));
  assert.equal(made.plan.main, 40);
  assert.equal(made.baseTurns, 2);
  assert.deepEqual(made.plan.days.map(d => d.main), [5, 35]);
  const alt = calculate({ ...input, makeBase: true, mode: "alt" }, prices);
  assert.deepEqual([alt.need, alt.plan.alt, alt.plan.main], [50, 56, 40]);
  assert.ok(!alt.rows.some(row => ["greatHero", "hyssopOil"].includes(row.key)));
  assert.equal(alt.rows.find(row => row.key === "hyssop").amount, 50 / 0.9 * 6);
});
