import test from "node:test";
import assert from "node:assert/strict";
import { calculateAbilityOptimalStrategy, createAbilityLinePlanner, recommendedAbilityStrategy } from "../src/ability.js";

const passive = { type: "passive-level", value: 1 };
const reuse = { type: "cooldown-skip", value: 19 };
const boss = { type: "boss-damage", value: 17 };
const targets = [passive, reuse, boss].map(({ type }, i) =>
  ({ type, grade: "legendary", minimum: i ? 20 : 1, locked: false }));
const advanced = {
  targets, useAdvanced: true, comparePlacements: true, flexiblePlacement: true, unlimitedCirculators: true,
  compareAcquisition: true, includePractical: false, swapLower: true, halfHonor: false,
  honorPricePer5000: 3500000, abyssPrice: 220000000, allowMiracle: false, allowBlack: false,
  allowChaos: false, allowAbyss: true, chaosCount: 0,
};
const normal = {
  ...advanced, useAdvanced: false, comparePlacements: false, flexiblePlacement: false,
  unlimitedCirculators: false, compareAcquisition: false, includePractical: true,
  allowChaos: true, allowAbyss: false, chaosCount: 5,
  targets: [reuse.type, "abnormal-damage", boss.type].map((type, i) =>
    ({ type, grade: i ? "unique" : "legendary", minimum: [20, 8, 10][i], locked: false })),
};
function planner(options) {
  const result = recommendedAbilityStrategy(calculateAbilityOptimalStrategy(options), options.useAdvanced);
  return createAbilityLinePlanner(options, {
    action: "start", cost: result.expectedTotalMeso, count: result.expectedCirculators.abyss ?? 0,
  });
}
const solve = planner(advanced);

test("아크 보스용은 실제로 뜬 줄을 기준으로 잠금과 재설정을 구분한다", () => {
  const start = solve([null, null, null]);
  assert.equal(start.count.toFixed(1), "82.6");
  assert.deepEqual(solve([reuse, null, null]), start);
  for (const i of [1, 2]) {
    const lines = [null, null, null];
    lines[i] = reuse;
    const plan = solve(lines);
    assert.equal(plan.keep, 1 << i);
    assert.equal(plan.next, 6 & ~plan.keep);
    assert.equal(plan.count.toFixed(1), "76.2");
    assert.equal((plan.cost / 1e8).toFixed(2), "682.82");
  }
});

test("남은 두 줄의 실제 수치에 따라 두 줄 확보와 세 줄 확보를 다시 비교한다", () => {
  const one = solve([null, reuse, boss]);
  assert.equal(one.route, "three");
  assert.equal(one.keep, 6);
  assert.equal(one.next, 1);
  assert.equal((one.cost / 1e8).toFixed(2), "270.38");
  const two = solve([null, reuse, passive]);
  assert.equal(two.route, "two");
  assert.equal(two.next, 2);
  assert.equal(two.count.toFixed(1), "9.6");
});

test("같은 수치라도 첫 줄 배치에 따라 심서큘 종료 조건과 남은 비용이 바뀐다", () => {
  const both = solve([passive, reuse, boss]);
  assert.equal(both.next, 6);
  assert.equal(both.count.toFixed(1), "97.8");
  assert.equal((both.cost / 1e8).toFixed(2), "215.09");
  const lower = solve([boss, passive, reuse]);
  assert.equal(lower.next, 4);
  assert.equal(lower.finish, 1);
  assert.equal(lower.count.toFixed(1), "9.7");
  assert.equal((lower.cost / 1e8).toFixed(2), "183.29");
  const hit = { ...reuse, value: 20 };
  const last = solve([boss, passive, hit]);
  assert.equal(last.keep, 6);
  assert.equal(last.count, 0);
  assert.equal(last.next, 1);
  const done = solve([{ ...boss, value: 20 }, passive, hit]);
  assert.equal(done.action, "done");
  assert.equal(done.count, 0);
  assert.equal(done.cost, 0);
  assert.deepEqual(solve([passive, reuse, boss]), both);
});

test("일반 재설정은 실제 아랫줄을 반영하고 보유량과 무제한 필요량을 구분한다", () => {
  const calculate = planner(normal);
  const unique = { ...boss, value: 8 };
  const reached = { ...reuse, value: 20 };
  const current = calculate([null, unique, null]);
  assert.equal(current.action, "tune");
  assert.equal(current.next, 2);
  assert.equal(current.count, 10);
  assert.equal(current.stockChance.toFixed(5), "0.40951");
  assert.equal(calculate([null, null, unique]).next, 4);
  const pending = calculate([reached, null, null]);
  assert.ok(pending.count > normal.chaosCount);
  assert.equal(pending.stockChance.toFixed(5), "0.40951");
  const without = planner({ ...normal, allowChaos: false, chaosCount: 0 });
  assert.equal(without([null, unique, null]).count, 0);
  assert.equal(without([reached, { ...unique, value: 10 }, { type: "abnormal-damage", value: 8 }]).cost, 0);
});

test("잘못된 값, 중복 옵션, 고정 순서 위반 및 잠금 해제를 허용하지 않는다", () => {
  assert.throws(() => solve([null, reuse, reuse]), /수치/);
  assert.throws(() => solve([null, { ...reuse, value: 24 }, null]), /수치/);
  const fixed = planner({ ...advanced, swapLower: false });
  assert.throws(() => fixed([boss, null, null]), /수치/);
  const locked = planner({ ...normal, targets: normal.targets.map((t, i) => ({ ...t, locked: i === 0 })) });
  assert.throws(() => locked([null, null, null]), /잠근/);
  assert.throws(() => locked([reuse, null, null]), /잠근/);
  const plan = locked([{ ...reuse, value: 20 }, null, { ...boss, value: 10 }]);
  assert.equal(plan.keep, 5);
  assert.equal(plan.count, 0);
});
