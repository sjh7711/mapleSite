import assert from "node:assert/strict";
import test from "node:test";
import { calculateAbilityExpected, calculateAbilityOptimalStrategy, recommendedAbilityStrategy } from "../src/ability.js";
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

test("미리 잠근 줄은 시작 상태 및 모든 추천 단계에 유지되고 서큘·배치 변경에서 제외된다", () => {
  for (const useAdvanced of [false,true]) {
    for (let mask=1;mask<7;mask++) {
      const targets = locked(useAdvanced ? advanced : normal, mask);
      const setup = { ...options, targets, useAdvanced, unlimitedCirculators:useAdvanced };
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
  const regular=calculateAbilityOptimalStrategy({...options,targets});
  assert.ok(result.expectedTotalMeso<=regular.expectedTotalMeso);
  const mixed=calculateAbilityOptimalStrategy({...options,targets:locked([normal[0],normal[1],advanced[2]],1),useAdvanced:true});
  assert.ok(mixed.expectedAdvancedResets>0);
  for(const step of mixed.reachPlan) assert.equal(step.initialMask&1,1);
});
