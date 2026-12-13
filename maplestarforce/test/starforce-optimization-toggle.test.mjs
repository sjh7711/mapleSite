import assert from "node:assert/strict";
import test from "node:test";
import { appliedStrategy, calculateItem, toggleOptimization } from "../src/calc.js";

const settings = { event: "shining", mvp: "diamond", pc: false };
const equipment = (overrides = {}) => ({
  presetId: "whisper-earring", itemLevel: 200, replacementEok: 178,
  startStar: 12, targetStar: 21, optimize: true, destroyPrevention: [], restore: [],
  ...overrides,
});

function turnOff(item) {
  const before = calculateItem(item, settings);
  const displayed = appliedStrategy(before.strategyStages);
  toggleOptimization(item, displayed);
  assert.equal(item.optimize, false);
  return { before, displayed, after: calculateItem(item, settings) };
}

test("첫 수동 전환은 현재 파괴방지·확정복구와 기댓값, 평균 스페어를 유지한다", () => {
  const item = equipment();
  const { before, displayed, after } = turnOff(item);
  assert.deepEqual(item.destroyPrevention, [15, 16, 17]);
  assert.deepEqual(item.restore, [18]);
  assert.equal(after.totalCost, before.totalCost);
  assert.equal(after.totalItems, before.totalItems);
  item.restore.pop();
  assert.deepEqual(displayed.restore, [18]);
});

test("직접 편집하기 전에는 바뀐 스페어값에 맞춰 최신 최적화 선택을 가져온다", () => {
  const item = equipment();
  const first = turnOff(item);
  toggleOptimization(item);
  assert.equal(item.optimize, true);
  item.replacementEok = 0.1;
  const next = turnOff(JSON.parse(JSON.stringify(item)));
  assert.notDeepEqual(first.displayed, next.displayed);
  assert.equal(next.before.totalCost, next.after.totalCost);
});

test("기존 수동 전략과 사용자가 직접 전부 해제한 선택을 보존한다", () => {
  for (const manual of [
    { destroyPrevention: [16], restore: [19] },
    { destroyPrevention: [], restore: [], manualStrategyEdited: true },
  ]) {
    const item = equipment(manual);
    turnOff(item);
    assert.deepEqual(item.destroyPrevention, manual.destroyPrevention);
    assert.deepEqual(item.restore, manual.restore);
  }
});

test("시작 성급 미만 복구 구간도 유지하고 22성 초과의 숨은 복구 선택을 만들지 않는다", () => {
  for (const startStar of [18, 23]) {
    for (const replacementEok of [0.1, 178]) {
      const item = equipment({ startStar, targetStar: 25, replacementEok });
      const { before, after } = turnOff(item);
      assert.deepEqual(after.strategyStages, before.strategyStages);
      assert.ok(item.restore.every((star) => star <= 22));
    }
  }
});
