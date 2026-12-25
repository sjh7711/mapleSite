import assert from "node:assert/strict";
import test from "node:test";
import { calculateAbilityExpected, calculateAbilityOptimalStrategy, getAbilityChaosStageUnlimitedAverage } from "../src/ability.js";
import { calculateAbilityStationaryPolicy, compareAbilityVectors } from "../src/ability-economy.js";

const normal = [
  { type: "cooldown-skip", minimum: 20, grade: "legendary" },
  { type: "abnormal-damage", minimum: 8, grade: "unique" },
  { type: "boss-damage", minimum: 10, grade: "unique" },
];
const advanced = [
  { type: "passive-level", minimum: 1, grade: "legendary" },
  { type: "boss-damage", minimum: 20, grade: "legendary" },
  { type: "abnormal-damage", minimum: 10, grade: "legendary" },
];
const base = {
  unlimitedCirculators: true, honorPricePer5000: 3_000_000,
  allowMiracle: false, allowBlack: false, allowChaos: false, allowAbyss: false,
};

test("무제한 미서큘의 한 줄 획득은 정확한 기하분포 평균을 사용한다", () => {
  const targets = normal.slice(0, 1);
  const result = calculateAbilityOptimalStrategy({ ...base, targets, allowMiracle: true, miracleCount: 0 });
  const roll = calculateAbilityExpected({ method: "miracle", targets });
  assert.equal(result.expectedCirculators.miracle, 1 / roll.probability);
  assert.equal(result.expectedHonor, 0);
  assert.ok(!Number.isFinite(result.steps[0].maximumUses));
});

test("카서큘은 성공할 때까지 새 결과를 적용하고 평균은 보유량에 독립적이다", () => {
  const plan = calculateAbilityOptimalStrategy({ ...base, targets: normal, allowChaos: true, chaosCount: 0 });
  const edited = calculateAbilityOptimalStrategy({ ...base, targets: normal, allowChaos: true, chaosCount: 250 });
  assert.equal(plan.error, null);
  assert.deepEqual(edited, plan);
  assert.ok(plan.expectedCirculators.chaos > 0);
  assert.equal(plan.expectedCirculators.black, 0);
  assert.ok(plan.steps.some(step => step.method === "chaos" || step.economicGuide?.itemMethod === "chaos" && step.economicGuide.unlimited));

  const states = [{ mask: 0, probability: 0.75 }, { mask: 7, probability: 0.25 }];
  const model = calculateAbilityStationaryPolicy(states, {
    itemMethod: "chaos", itemIndex: 6, compare: (a, b) => compareAbilityVectors(a, b, 5000),
  }, state => ({ vector: [state.mask ? 0 : 100, 0, 0, 0, 0, 0, 0, 0, 0], action: "direct" }),
  state => state.mask === 7);
  assert.deepEqual(model.actionBands[0].actions, ["roll", "direct"]);
  assert.equal(model.stateValues[0][6], 4);
});

test("고급 재설정의 심서큘 평균은 무제한 경로에서 보유량의 영향을 받지 않는다", () => {
  const settings = { ...base, targets: advanced, useAdvanced: true, allowAbyss: true, abyssPrice: 220_000_000,
    includeRouteComparison: true, comparePlacements: true };
  const zero = calculateAbilityOptimalStrategy({ ...settings, abyssCount: 0 });
  const many = calculateAbilityOptimalStrategy({ ...settings, abyssCount: 250 });
  assert.equal(zero.error, null);
  assert.deepEqual(zero.expectedCirculators, many.expectedCirculators);
  assert.ok(zero.expectedCirculators.abyss > 0);
  assert.deepEqual(zero.routeComparison.routes.map(({ id }) => id), ["reference"]);
  assert.equal(zero.routeComparison.routes[0].result.expectedTotalMeso, zero.expectedTotalMeso);
  assert.equal(zero.expectedTotalMeso, many.expectedTotalMeso);
  assert.ok(zero.steps.every(step => !Number.isFinite(step.maximumUses)));
  assert.equal(calculateAbilityOptimalStrategy({ ...settings, allowAbyss: false }).expectedCirculators.abyss ?? 0, 0);
});

test("레테 아랫줄 단계의 무제한 평균은 보유량과 첫 줄 수치에 관계없이 40개다", () => {
  for (const chaosCount of [10, 40]) {
    const result = calculateAbilityOptimalStrategy({
      ...base, targets: normal, unlimitedCirculators: false, includePractical: true,
      allowChaos: true, chaosCount,
    }).practicalStrategy;
    const [pair] = result.steps[0].economicGuide.pairs;
    assert.equal(pair.practical.mode, "lower");
    const withoutFirstLine = Object.values(pair.models)[0];
    for (const model of [withoutFirstLine, pair.full]) {
      const average = getAbilityChaosStageUnlimitedAverage(model.states, pair.practical.focusMask);
      assert.ok(Math.abs(average - 40) < 1e-9);
    }
    assert.ok(Math.abs(getAbilityChaosStageUnlimitedAverage(pair.full.states, 7) - 400) < 1e-9);
  }
});

test("레테의 서큘 10개는 보공 한 줄부터 맞추는 경로가 더 저렴하다", () => {
  const result = calculateAbilityOptimalStrategy({
    ...base, targets: normal, unlimitedCirculators: false, includePractical: true,
    allowChaos: true, chaosCount: 10,
  });
  assert.equal(result.strategyMode, "ordered-refinement");
  assert.ok(result.expectedTotalMeso < result.practicalStrategy.expectedTotalMeso);
  const [step] = result.steps;
  assert.match(step.priority[0], /보공 5% 이상 \(유니크\) 확보/u);
  assert.ok(Math.abs(step.circulatorRefinement.unlimitedAverage - 10) < 1e-9);
});

test("서큘과 심서큘 보유량은 실전 예상 비용의 각 사용 한도를 결정한다", () => {
  for (const useAdvanced of [false, true]) {
    const family = useAdvanced ? "abyss" : "chaos";
    const options = {
      ...base, unlimitedCirculators: false, includePractical: true,
      targets: useAdvanced ? advanced : normal, useAdvanced,
      allowChaos: !useAdvanced, allowAbyss: useAdvanced, abyssPrice: 220_000_000,
    };
    const ten = calculateAbilityOptimalStrategy({ ...options, [family + "Count"]: 10 }).practicalStrategy;
    const hundred = calculateAbilityOptimalStrategy({ ...options, [family + "Count"]: 100 }).practicalStrategy;
    assert.ok(ten.expectedCirculators[family] > 0 && ten.expectedCirculators[family] <= 10);
    assert.ok(hundred.expectedCirculators[family] > ten.expectedCirculators[family]);
    assert.ok(hundred.expectedTotalMeso < ten.expectedTotalMeso);
  }
});

test("유효옵 우선 진행은 아랫줄 두 개를 잠그고 남은 종류를 띄운 뒤에만 심서큘을 쓴다", () => {
  const targets = ["boss-damage", "abnormal-damage", "attack"].map((type, i) =>
    ({ type, grade: "legendary", minimum: [20, 10, 30][i] }));
  const result = calculateAbilityOptimalStrategy({ ...base, targets, honorPricePer5000: 1_000_000,
    useAdvanced: true, swapLower: true, comparePlacements: true, flexiblePlacement: true,
    allowAbyss: true, abyssPrice: 200_000_000, acquireBeforeTuning: true });
  const guide = result.steps[0].economicGuide;
  assert.ok(guide.reference && guide.unlimited);
  assert.equal(guide.pairs.length, 3);
  for (const pair of guide.pairs) {
    const other = Object.values(pair.models);
    assert.ok(other.length > 0);
    for (const model of other) {
      assert.ok(model.actionBands[0].actions.every(action => action === "acquire"));
      assert.ok(model.stateValues.every(vector => vector[3] > 0));
    }
    assert.ok(pair.full.actionBands[0].actions.includes("roll"));
    assert.ok(pair.full.actionBands[0].actions.includes("direct"));
  }
  assert.ok(Number.isFinite(result.expectedTotalMeso) && result.expectedCirculators.abyss > 0);
});
