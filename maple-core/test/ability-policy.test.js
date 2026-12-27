import test from "node:test";
import assert from "node:assert/strict";
import { calculateAbilityOptimalStrategy, createAbilityLinePlanner, createAbilityRouteSimulationApi } from "../src/ability.js";
import { automaticAbilityPolicy } from "../src/ability-policy.js";

const settings = {
  optimizePositions: true, useAdvanced: true, allowAbyss: true, halfHonor: false,
  honorPricePer5000: 3000000, abyssPrice: 220000000,
};
const boss = ["passive-level", "boss-damage", "abnormal-damage"].map((type,i) =>
  ({ type, minimum: [1,20,10][i], grade: "legendary" }));
const normal = ["cooldown-skip", "critical", "boss-damage"].map((type,i) =>
  ({ type, minimum: [20,20,10][i], grade: i ? "unique" : "legendary" }));

test("일반·고급과 서큘 ON/OFF에서 잠근 목표와 같은 실제 줄 입력은 같은 다음 행동과 비용을 반환한다", () => {
  for (const advanced of [false, true]) for (const use of [false, true]) for (let mask=0; mask<8; mask++) {
    const targets = (advanced ? boss : normal).map((t,i) => ({ ...t, locked: !!(mask & 1<<i) }));
    const opts = { ...settings, useAdvanced: advanced, targets, allowAbyss: advanced && use,
      allowChaos: !advanced && use, chaosCount: 5, swapLower: false };
    const policy = automaticAbilityPolicy(opts, createAbilityRouteSimulationApi);
    const result = policy.result();
    const rows = targets.map(t => t.locked ? { type: t.type, value: t.minimum } : null);
    assert.deepEqual(result.currentPlan, { ...policy.plan(rows), initial: true });
    assert.equal(result.complete, mask === 7);
    assert.ok(Math.abs(result.expectedTotalMeso - result.expectedHonorMeso -
      result.expectedMeso - result.expectedAbyssMeso) < .01);
    assert.ok(use || result.currentPlan.count === 0);
    if (mask !== 7) assert.ok(result.currentPlan.next && result.currentPlan.types.length, JSON.stringify([advanced,use,mask,result.currentPlan]));
  }
});

test("렌 상추뎀 3줄 잠금 후 2줄 패시브와 보공을 모두 비교하고 18% 보공을 20%로 취급하지 않는다", () => {
  const targets = boss.map((t,i) => ({ ...t, locked: i===2 }));
  const result = calculateAbilityOptimalStrategy({ ...settings, targets });
  assert.equal(result.currentPlan.keep, 4);
  assert.equal(result.currentPlan.next, 2);
  assert.deepEqual(result.currentPlan.types, ["passive-level", "boss-damage"]);
  assert.ok(Math.abs(result.expectedTotalMeso / 1e8 - 452.568645) < .001);
  const low = boss.map((t,i) => ({ ...t, locked: true, lockedValue: i===1 ? 18 : t.minimum }));
  const after = calculateAbilityOptimalStrategy({ ...settings, targets: low });
  assert.equal(after.complete, false);
  assert.ok(after.expectedTotalMeso > 0);
});

test("고급 사냥 드롭률·메획 두 줄과 유니크 두 줄 확보 후 일반 재설정 경로", () => {
  const targets = [{type:"item-drop",minimum:20,grade:"legendary"},
    {type:"meso-drop",minimum:15,grade:"unique"}, {type:"",minimum:0,grade:"unique"}];
  const initial = calculateAbilityOptimalStrategy({ ...settings, targets, halfHonor:true, honorPricePer5000:1e6 });
  assert.equal(initial.currentPlan.positions["item-drop"], 1);
  assert.equal(initial.currentPlan.positions["meso-drop"], 6);
  targets[2] = {type:"normal-damage",minimum:8,grade:"unique"};
  const plan = createAbilityLinePlanner({ ...settings, targets });
  const action = plan([null,{type:"meso-drop",value:15},{type:"normal-damage",value:8}]);
  assert.equal(action.method, "honor");
  assert.equal(action.keep, 6);
  assert.equal(action.next, 1);
  assert.equal(action.count, 0);
});

test("모든 재설정·서큘 후보의 비용을 종료 비용순으로 재합산하여 오차 0.1% 이내인지 확인", () => {
  for (const adv of [false,true]) {
    const opts = { ...settings, targets: adv ? boss : normal, useAdvanced: adv,
      allowAbyss: adv, allowChaos: !adv, chaosCount: 5 };
    automaticAbilityPolicy(opts, createAbilityRouteSimulationApi, ({ states, resets, groups }, nodes, previous) => {
      const best = states.map(s => s.done ? 0 : Infinity);
      for (const reset of resets) {
        let p = 0, collision = reset.collision, future = 0, optimum = Infinity;
        for (const edge of [...reset.edges].sort((a,b) => a.to.v - b.to.v)) {
          p += edge.p;
          collision -= edge.c;
          future += edge.p * edge.to.v;
          const excluded = p < 1 - 1e-12 ? collision / (1-p) : 0;
          optimum = Math.min(optimum, (reset.step * (1-excluded) + future) / p);
        }
        assert.ok(Math.abs(1-p) < 1e-10);
        for (const t of reset.eligible) best[t.id] = Math.min(best[t.id], optimum);
      }
      for (const g of groups) if (g.mask) {
        const ordered = [...g.states].sort((a,b) => a.v - b.v);
        const roll = previous ? ordered.reduce((sum,t) => sum+t.p*previous[t.id].v,0) : Infinity;
        for (const s of ordered) if (s.met !== g.mask) {
          best[s.id] = Math.min(best[s.id], roll);
          let p = 0, future = s.tuneStep;
          for (const t of ordered) if (t !== s) {
            p += t.p;
            future += t.p * t.v;
            best[s.id] = Math.min(best[s.id], future / p);
          }
        }
      }
      for (const s of states) {
        assert.ok(Math.abs(best[s.id] - nodes[s.id].v) <= Math.max(1,best[s.id]) * .001);
      }
    });
  }
});

test("추천 전략의 비용 분포는 매번 같고 0.01%부터 99.99%까지 오름차순이다", () => {
  for (const advanced of [false,true]) {
    const opts = { ...settings, useAdvanced: advanced, allowAbyss: advanced, allowChaos: !advanced,
      chaosCount: 5, targets: advanced ? boss : normal, includeReachModel: true };
    const result = calculateAbilityOptimalStrategy(opts);
    const { averageChance, quantiles } = result.goalReach;
    assert.ok(averageChance > 0 && averageChance < 1);
    assert.equal(quantiles.length,10001);
    for (let i=1; i<10000; i++) assert.ok(Number.isFinite(quantiles[i]) && quantiles[i] >= quantiles[i-1]);
    assert.deepEqual(calculateAbilityOptimalStrategy(opts).goalReach, result.goalReach);
    const single = calculateAbilityOptimalStrategy({ ...opts, targets: opts.targets.map((t,i) =>
      ({ ...t, locked:i>0 })), allowChaos:false, allowAbyss:false });
    const cost = createAbilityRouteSimulationApi(advanced ? "advanced" : "honor").resetCost(2);
    const price = cost[0] * opts.honorPricePer5000 / 5000 + cost[1];
    const p = price / single.expectedTotalMeso;
    const trials = Math.ceil(Math.log(.01)/Math.log1p(-p));
    assert.equal(single.goalReach.quantiles[9900], price*trials);
  }
});

test("서큘로 무료 완성하는 비율이 높아도 소진 후 유료 재설정의 긴 꼬리를 포함한다", () => {
  const targets = [{...normal[0],locked:true,lockedValue:19},{type:""},{type:""}];
  const opts = { ...settings, useAdvanced:false, allowAbyss:false, allowChaos:true, chaosCount:60,
    targets, includeReachModel:true };
  const roll = calculateAbilityOptimalStrategy(opts);
  const reset = calculateAbilityOptimalStrategy({ ...opts, allowChaos:false });
  const miss = .9**60;
  assert.ok(Math.abs(roll.expectedTotalMeso/reset.expectedTotalMeso - miss) < 1e-10);
  assert.equal(roll.goalReach.quantiles[9900],0);
  assert.ok(roll.goalReach.quantiles[9999] > 2 * reset.expectedTotalMeso);
});

test("캡틴 보공 유지 후 낮은 수치는 제외하고 보유량이 충분해 서큘을 권할 때는 다시 허용한다", () => {
  for (const [minimum, stock, use] of [[9, 5, false], [10, 5, true], [10, 120, true]]) {
    const targets = [normal[0], { type: "abnormal-damage", grade: "unique", minimum: 8 },
      { ...normal[2], minimum, locked: true }];
    const opts = { ...settings, targets, useAdvanced: false, halfHonor: true,
      allowAbyss: false, allowChaos: use, chaosCount: stock };
    const original = calculateAbilityOptimalStrategy(opts);
    const policy = automaticAbilityPolicy({ ...opts, includeValueChoices: true }, createAbilityRouteSimulationApi);
    const { valueSlots, ...plan } = policy.result().currentPlan;
    assert.deepEqual(plan, original.currentPlan);
    assert.deepEqual(valueSlots[0], { 20: 1 });
    assert.deepEqual(valueSlots[1], stock === 120 ? { 7: 2, 8: 2 } : { 8: 2 });
    const hit = policy.plan([null, { type: "abnormal-damage", value: 7 }, { type: "boss-damage", value: minimum }]);
    assert.equal(hit.action === "tune", stock === 120);
  }
});

test("고급 재설정은 심서큘 전략과 실제 위치에 따라 선택 가능한 수치를 다시 판정한다", () => {
  for (const allowAbyss of [false, true]) {
    const opts = { ...settings, targets: boss, allowAbyss, includeValueChoices: true };
    const plan = createAbilityLinePlanner(opts);
    const initial = plan([null, null, null]);
    assert.equal(initial.valueSlots[1][20], 0b110);
    assert.equal(initial.valueSlots[1][18], allowAbyss ? 0b110 : undefined);
    for (const held of [1, 2]) {
      const lines = [null, null, null];
      lines[held] = { type: "boss-damage", value: 20 };
      const after = plan(lines);
      const free = 3 - held;
      assert.equal(after.valueSlots[0][1], 1 << free);
      assert.equal(after.valueSlots[2][10], 1 << free);
      lines[free] = { type: "abnormal-damage", value: 10 };
      assert.equal(plan(lines).valueSlots[0][1], 1);
      lines[0] = { type: "passive-level", value: 1 };
      assert.equal(plan(lines).action, "done");
    }
  }
});

test("패스파인더 고급 보공 2줄 잠금은 같은 재사용 수치도 실제 줄별로 구분한다", () => {
  const targets = [normal[0], { ...boss[1], locked: true }, { type: "critical", minimum: 30, grade: "legendary" }];
  const policy = createAbilityLinePlanner({ ...settings, targets, includeValueChoices: true });
  const held = { type: "boss-damage", value: 20 };
  const { valueSlots } = policy([null, held, null]);
  for (const slot of [0, 2]) {
    for (const value of [19, 20]) {
      const lines = [null, held, null];
      lines[slot] = { type: "cooldown-skip", value };
      const result = policy(lines);
      assert.equal(Boolean(valueSlots[0][value] & (1 << slot)),
        result.action === "tune" || Boolean(result.keep & (1 << slot)));
    }
  }
  assert.equal(valueSlots[0][20], 4);
});
