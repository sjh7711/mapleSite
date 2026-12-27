import assert from "node:assert/strict";
import test from "node:test";
import { calculateAbilityExpected, calculateAbilityOptimalStrategy, createAbilityLinePlanner, recommendedAbilityStrategy } from "../src/ability.js";
import { calculateAbilityStrategyReach, abilityRouteCostForChance } from "../src/ability-route-reach.js";

const normal = [
  {type:"cooldown-skip", minimum:20, grade:"legendary"},
  {type:"abnormal-damage", minimum:8, grade:"unique"},
  {type:"boss-damage", minimum:10, grade:"unique"},
];
const advanced = [
  normal[0], {type:"abnormal-damage", minimum:10, grade:"legendary"},
  {type:"boss-damage", minimum:20, grade:"legendary"},
];
const options = {
  includeReachModel:true, includePractical:true, comparePlacements:true, flexiblePlacement:true,
  honorPricePer5000:3000000, abyssPrice:220000000, allowChaos:true, allowAbyss:true, chaosCount:5,
};
const locked = (rows, mask) => rows.map((t,i) => ({...t, locked:Boolean(mask & (1 << i))}));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < Math.max(1, expected)*1e-9, `${actual} ≠ ${expected}`);

test("서큘 OFF 및 순서 고정 시 미리 잠근 줄은 모든 재설정 단계에 유지된다", () => {
  for (const useAdvanced of [false,true]) {
    for (let mask=1;mask<7;mask++) {
      const targets = locked(useAdvanced ? advanced : normal, mask);
      const setup = { ...options, targets, useAdvanced, allowAbyss:false, allowChaos:false, swapLower:false };
      const result = calculateAbilityOptimalStrategy(setup);
      assert.equal(result.error,null);
      assert.equal(recommendedAbilityStrategy(result,useAdvanced),result);
      assert.equal(result.placementRecommendation,undefined);
      assert.equal(result.reachPlan[0].initialMask,mask);
      assert.equal(result.reachPlan.at(-1).goalMask,7);
      assert.ok(Object.values(result.expectedCirculators).every(n=>n===0));
      assert.ok(result.expectedTotalMeso>0);
      near(result.expectedTotalMeso,result.expectedHonor*600 + result.expectedMeso);
      for (const step of result.steps) {
        for (const state of step.lockRules) {
          assert.equal(state.lockedMask & mask,mask);
          for (const outcome of state.outcomes) assert.equal(outcome.keepMask & mask,mask);
        }
      }
      const reach = calculateAbilityStrategyReach(result,setup,{trials:1000});
      assert.ok(abilityRouteCostForChance(reach,.9) > abilityRouteCostForChance(reach,.5));
      if (result.lockCount === 2) {
        const direct = calculateAbilityExpected({method:useAdvanced ? "advanced" : "honor",targets});
        near(result.expectedHonorResets,direct.expectedResets);
        near(result.expectedHonor,direct.expectedResource);
        near(result.expectedMeso,direct.expectedMeso ?? 0);
      }
    }
  }
});

test("모든 선택 목표가 잠겼으면 빈 줄은 무시하고 비용과 횟수 모두 0", () => {
  for(const targets of [locked(normal,7),[{},...locked(normal,6).slice(1)],locked(advanced,7)]) {
    const result=calculateAbilityOptimalStrategy({...options,targets,useAdvanced:true});
    assert.equal(result.complete,true);
    assert.deepEqual(result.steps,[]);
    assert.deepEqual(result.reachPlan,[]);
    assert.equal(result.expectedTotalMeso,0);
    assert.equal(result.expectedHonorResets,0);
  }
});
test("아랫줄 잠금은 위치 고정, 반값은 명성치에만 적용", () => {
  const targets=locked(advanced,6);
  const calc=(extra)=>calculateAbilityOptimalStrategy({...options,targets,useAdvanced:true,...extra});
  const original=calc({swapLower:true});
  near(original.expectedTotalMeso,calc({swapLower:false}).expectedTotalMeso);
  const half=calc({halfHonor:true});
  near(half.expectedHonor*2,original.expectedHonor);
  near(half.expectedMeso,original.expectedMeso);
  assert.equal(half.expectedNormalResets,0);
  assert.ok(calculateAbilityOptimalStrategy({...options,targets}).error);
});
test("남은 목표에 일반 재설정도 가능한 고급 모드는 잠금 유지 경로를 비교한다", () => {
  const targets=locked(normal,3);
  const result=calculateAbilityOptimalStrategy({...options,targets,useAdvanced:true});
  const regular=calculateAbilityOptimalStrategy({...options,targets,allowChaos:false});
  assert.ok(result.expectedTotalMeso<=regular.expectedTotalMeso);
  const mixed=calculateAbilityOptimalStrategy({...options,targets:locked([normal[0],normal[1],advanced[2]],1),useAdvanced:true});
  assert.ok(mixed.expectedAdvancedResets>0);
  for(const step of mixed.reachPlan) assert.equal(step.initialMask&1,1);
});

const ren = {
  ...options, useAdvanced:true, unlimitedCirculators:true, compareAcquisition:true, swapLower:true,
  halfHonor:true, honorPricePer5000:1000000, allowChaos:false,
  targets: [{type:"passive-level", minimum:1, grade:"legendary"}, advanced[2], advanced[1]],
};

test("렌 3번째 상추뎀 10% 잠금과 실제 입력은 같은 2번째 후보, 비용, 심서큘 횟수를 추천한다", () => {
  const get = extra => calculateAbilityOptimalStrategy({...ren, ...extra});
  const targets = locked(ren.targets,4);
  const result = get({targets});
  const actual = createAbilityLinePlanner(ren, {cost:get({}).expectedTotalMeso})(
    [null,null,{type:"abnormal-damage",value:10}]);
  assert.deepEqual(result.currentPlan,actual);
  assert.equal(actual.keep,4);
  assert.equal(actual.next,2);
  assert.deepEqual(actual.types,["passive-level","boss-damage"]);
  near(result.expectedTotalMeso,actual.cost);
  near(result.expectedCirculators.abyss,actual.count);
  near(result.expectedTotalMeso,result.expectedMeso + result.expectedHonorMeso + result.expectedAbyssMeso);
  assert.equal((actual.cost / 1e8).toFixed(2),"193.32");
  assert.equal(actual.count.toFixed(1),"13.6");
  const fixed = get({targets, swapLower:false});
  assert.ok(fixed.expectedTotalMeso > actual.cost && fixed.expectedCirculators.abyss > 0);
  const off = get({targets,allowAbyss:false});
  assert.equal(off.expectedCirculators.abyss,0);
  assert.ok(off.expectedTotalMeso > actual.cost);
  assert.equal(get({targets,abyssPrice:1e15}).expectedCirculators.abyss,0);
  const accepted = targets.map(t => t.locked ? {...t,keepCurrent:true} : t);
  assert.equal(get({targets:accepted}).expectedCirculators.abyss,0);
});

test("잠근 상태의 도달 확률은 이미 확보한 줄의 비용을 빼고 서큘 후에는 모든 수치를 다시 판정한다", () => {
  for (const setup of [
    {...ren,targets:locked(ren.targets,4)},
    {...ren,targets:locked(ren.targets,1)},
    {...ren,targets:locked(ren.targets,5),swapLower:false},
    {...options,targets:locked(normal,1),chaosCount:20},
  ]) {
    const result = calculateAbilityOptimalStrategy(setup);
    assert.ok(result.currentPlan.count > 0);
    if (!setup.useAdvanced) {
      assert.ok(result.expectedCirculators.chaos <= setup.chaosCount);
      assert.equal(calculateAbilityOptimalStrategy({...setup,chaosCount:0}).expectedCirculators.chaos,0);
    }
    const reach = calculateAbilityStrategyReach(result,setup,{trials:12000});
    const mean = reach.quantiles.reduce((a,b) => a+b,0) / reach.quantiles.length;
    assert.ok(Math.abs(mean/result.expectedTotalMeso-1)<0.05);
    assert.ok(abilityRouteCostForChance(reach,.9)>abilityRouteCostForChance(reach,.5));
  }
  const opts = {...ren,targets:locked(ren.targets,4),trackCirculatorValues:true};
  const solve = createAbilityLinePlanner(opts,{cost:0});
  const lines = ren.targets.map(t => ({type:t.type,value:t.minimum}));
  assert.equal(solve(lines).action,"done");
  lines[2].value=9;
  const changed = solve(lines);
  assert.ok(changed.cost>0 && changed.action!=="done");
});

test("첫 줄 패시브를 우선 잠갔을 때도 다음 유효옵 획득 비용을 같은 기준으로 계산한다", () => {
  const result = calculateAbilityOptimalStrategy({...ren, targets:locked(ren.targets,1)});
  const observed = createAbilityLinePlanner(ren,{cost:Infinity})([{type:"passive-level",value:1},null,null]);
  assert.deepEqual(result.currentPlan,observed);
  assert.equal(observed.keep,1);
  assert.equal(observed.next,6);
});
