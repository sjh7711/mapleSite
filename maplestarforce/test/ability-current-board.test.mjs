import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { calculateAbilityOptimalStrategy, createAbilityLinePlanner } from "maple-core/ability";
import { valueIsDiscarded, priorityHint, applyAbilityLock, boardOrder, startingOrder, positionChoices, changePosition, lowerLinesFirst } from "../src/shared/ability-current-board.js";
import { remainingAbilityTargets } from "../src/shared/ability-lock-board.js";

const targets = ["passive-level", "cooldown-skip", "boss-damage"].map(type => ({ type, grade: "legendary" }));
const settings = { useAdvanced: true, comparePlacements: true, swapLower: true, targets };
const positions = options => options.targets.map((_, i) => positionChoices(options, i));
const all = positions(settings);

test("고급 우선 확보 두 옵션은 획득 처리 없이 2·3줄에 놓고 실제 줄 입력을 우선한다", () => {
  const indices = [0,1,2];
  const picks = [null, null, null];
  for (const first of indices) {
    const pair = indices.filter(i => i !== first);
    const plan = { action: "start", types: pair.map(i => targets[i].type) };
    const order = startingOrder(settings, plan);
    assert.deepEqual(boardOrder(picks, indices, order), [first, ...pair]);
    const moved = changePosition(picks, all, pair[0], 2);
    assert.deepEqual(boardOrder(moved, indices, order), [first, pair[1], pair[0]]);
    assert.deepEqual(boardOrder(picks, indices, order), [first, ...pair]);
  }
  assert.deepEqual(picks, [null, null, null]);
});

test("일반 재설정, 순서 고정, 잠긴 줄 및 우선 확보 후보가 한 개나 세 개인 경우는 기존 배치를 유지한다", () => {
  const indices = [0,1,2];
  const plan = { action: "start", types: targets.slice(0,2).map(t => t.type) };
  for (const changes of [
    { useAdvanced: false }, { swapLower: false }, { comparePlacements: false },
    { targets: targets.map((t,i) => ({...t, locked: i === 2})) },
    { targets: targets.map((t,i) => i === 2 ? {...t, grade: "unique"} : t) },
  ]) assert.deepEqual(startingOrder({ ...settings, ...changes }, plan), indices);
  for (const count of [0, 1, 3]) {
    assert.deepEqual(startingOrder(settings, { ...plan, types: targets.slice(0,count).map(t => t.type) }), indices);
  }
});

test("아랫줄만 우선인 단계에서 첫 줄을 보류하고 첫 줄이 후보가 되면 허용한다", () => {
  for (const action of ["start", "acquire", "reset", "tune"]) {
    for (const next of [2, 4, 6]) assert.equal(lowerLinesFirst({ action, next }), true);
    for (const next of [0, 1, 3, 5, 7]) assert.equal(lowerLinesFirst({ action, next }), false);
  }
  assert.equal(lowerLinesFirst({ action: "done", next: 6 }), false);
});

test("줄을 선택하면 수치 입력 전에도 카드를 해당 위치에 표시하고 나머지 목표를 보존한다", () => {
  const indices = [0, 1, 2];
  assert.deepEqual(boardOrder([null, null, { slot: 1 }], indices), [0, 2, 1]);
  assert.deepEqual(boardOrder([null, { slot: 0 }, { slot: 1 }], indices), [1, 2, 0]);
  assert.deepEqual(boardOrder([null, { slot: 1 }, null], [0, 2, 1]), [0, 2, 1]);
  assert.deepEqual(boardOrder([null, null, null], indices), indices);
  for (const [a,b,c] of [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]) {
    const picks = [a,b,c].map(slot => ({slot}));
    const order = boardOrder(picks, indices);
    assert.deepEqual(order.map(i => picks[i].slot), [0,1,2]);
  }
});

test("서큘 소진 후 보공을 유지하면 목표 순서는 그대로 두고 실제 둘째 줄에 잠근다", () => {
  const goals = targets.map((t, i) => i === 2 ? { ...t, locked: true, acceptedValue: 8 } : t);
  const ordered = remainingAbilityTargets({ targets: goals, useAdvanced: false }, [null, null, {slot: 1, value: 8}]);
  assert.equal(ordered[1].type, "boss-damage");
  assert.equal(ordered[1].minimum, 8);
  assert.equal(goals[2].type, "boss-damage");
});

test("추천 진행 순서가 뜬 줄을 바로 선택하는 유일한 입력 화면이다", async () => {
  const source = await readFile(new URL("../src/pages/ability.js", import.meta.url), "utf8");
  const board = await readFile(new URL("../src/shared/ability-current-board.js", import.meta.url), "utf8");
  assert.match(source, /=> actualLineBoard\(/);
  assert.doesNotMatch(source + board, /기본 안내|실제 줄 입력|onOpenLines|current-type-|abilityLockBoard\(/);
  assert.match(board, /current-slot-/);
  assert.match(board, /current-value-/);
});

test("일반 재설정은 수치만 선택하면 각 목표 위치에 자동 입력한다", () => {
  const normal = { useAdvanced: false, comparePlacements: false, targets, swapLower: true };
  assert.deepEqual(positions(normal), [[0], [1], [2]]);
  assert.deepEqual(positions({ ...normal, swapLower: false }), [[0], [1], [2]]);
  assert.deepEqual(positions({ ...normal, targets: [targets[0], {}, targets[2]] }), [[0], [], [2]]);
});

test("고급 재설정의 줄 배치 제한, 목표 잠금, 순서 고정을 구분한다", () => {
  assert.deepEqual(all, [[0,1,2],[0,1,2],[0,1,2]]);
  assert.deepEqual(positions({ ...settings, comparePlacements: false }), [[0],[1,2],[1,2]]);
  assert.deepEqual(positions({ ...settings, swapLower: false }), [[0],[1],[2]]);
  const mixed = targets.map((t,i) => i === 1 ? { ...t, grade: "unique" } : t);
  assert.deepEqual(positions({ ...settings, targets: mixed }), [[0,1,2],[1,2],[0,1,2]]);
  const locked = targets.map((t,i) => ({ ...t, locked: i === 2 }));
  assert.deepEqual(positions({ ...settings, targets: locked }), [[0,1],[0,1],[2]]);
  assert.deepEqual(positions({ ...settings, swapLower: false, targets: locked }), [[0],[1],[2]]);
  assert.deepEqual(positions({ ...settings, targets: locked.map((t, i) =>
    i === 1 ? { ...t, grade: "unique" } : t) }), [[0],[1],[2]]);
});

test("줄을 교환할 때 수치를 유지하고 직전 입력은 변경하지 않는다", () => {
  const picks = [{slot: 0, value: 1}, {slot: 1, value: 19}, {slot: 2, value: 17}];
  const moved = changePosition(picks, all, 2, 0);
  assert.deepEqual(moved, [{slot: 2, value: 1}, picks[1], {slot: 0, value: 17}]);
  assert.equal(picks[0].slot, 0);
  assert.equal(picks[2].slot, 2);
  assert.deepEqual(changePosition(moved, all, 1, 1), [moved[0], null, moved[2]]);
  assert.equal(changePosition([null,picks[1],picks[2]], all, 0, 1), null);
  assert.equal(changePosition(picks, [[0,1,2],[1,2],[0,1,2]], 0, 1), null);
});

test("추천 잠금을 확인한 실제 줄은 해제하기 전까지 이동, 삭제, 교환할 수 없다", () => {
  const picks = [null, { slot: 2, value: 19 }, { slot: 1, value: 18 }];
  const confirmed = 1 << 1;
  for (const slot of [0, 1, 2]) {
    assert.equal(changePosition(picks, all, 2, slot, null, confirmed), null);
  }
  assert.equal(changePosition(picks, all, 1, 1, null, confirmed), null);
  assert.deepEqual(changePosition(picks, all, 0, 0, 1, confirmed), [{ slot: 0, value: 1 }, ...picks.slice(1)]);
  assert.deepEqual(changePosition(picks, all, 2, 1, null, 0), [null, picks[1], null]);
});

test("수치가 하나면 자동 적용하고 미리 고른 수치도 보존한다", () => {
  const start = [null, {slot: null, value: 19}, null];
  const first = changePosition(start, all, 0, 2, 1);
  assert.deepEqual(first[0], {slot: 2, value: 1});
  const second = changePosition(first, all, 1, 0);
  assert.deepEqual(second[1], {slot: 0, value: 19});
  assert.deepEqual(changePosition(second, all, 2, 1)[2], {slot: 1, value: null});
});

test("목표와 추천 모두 실제 위치와 수치를 보존하며 잠금을 해제하면 관측값만 지운다", () => {
  const goals = targets.map((t,i) => ({ ...t, minimum: i ? 20 : 1, locked: false }));
  const placed = applyAbilityLock(goals, [null, null, { slot: 1, value: 18 }], 2);
  assert.equal(placed.targets[1].type, "boss-damage");
  assert.equal(placed.targets[1].locked, true);
  assert.equal(placed.targets[1].lockedValue, 18);
  assert.equal(placed.targets[1].minimum, 20);
  assert.deepEqual(placed.picks[1], { slot:1, value:18 });
  const clear = applyAbilityLock(placed.targets, placed.picks, 1);
  assert.equal(clear.targets[1].locked, false);
  assert.equal(clear.targets[1].lockedValue, undefined);
  assert.deepEqual(clear.picks, [null,null,null]);
  assert.deepEqual(applyAbilityLock(goals, undefined, 1),
    applyAbilityLock(goals, [null, {slot:1,value:20}, null], 1));
});

test("캡틴 보공 잠금 시 상추뎀을 먼저 추천하고 재사용도 목표 수치면 잠근다", () => {
  const targets = ["cooldown-skip", "abnormal-damage", "boss-damage"].map((type, i) => ({
    type, minimum:[20,8,10][i], grade:i ? "unique" : "legendary", locked:i===2,
  }));
  const opts = { targets, useAdvanced:false, optimizePositions:true, honorPricePer5000:3000000, abyssPrice:220000000 };
  const { currentPlan } = calculateAbilityOptimalStrategy(opts);
  const hint = "상추뎀 8% 우선 확보 · 재사용 20%가 먼저 떠도 잠금";
  assert.equal(priorityHint(currentPlan, targets, false), hint);
  const boss = { type:"boss-damage", value:10 };
  const plan = createAbilityLinePlanner({ ...opts, targets:targets.map(t => ({ ...t, locked:false })) });
  assert.equal(priorityHint(plan([null,null,boss]), targets, false), hint);
  assert.equal(plan([{ type:"cooldown-skip", value:20 },null,boss]).keep,5);
  assert.equal(plan([null,{ type:"abnormal-damage", value:8 },boss]).keep,6);
  const stocked = calculateAbilityOptimalStrategy({ ...opts, allowChaos:true, chaosCount:120 });
  assert.equal(priorityHint(stocked.currentPlan, targets, false), "");
});

test("줄을 고르기 전에는 가능한 위치 중 하나, 고른 뒤에는 실제 위치에서 유효한 수치만 허용한다", () => {
  const slots = { 20: 7, 19: 4 };
  assert.equal(valueIsDiscarded(slots, 6, null, 19), false);
  assert.equal(valueIsDiscarded(slots, 2, null, 19), true);
  assert.equal(valueIsDiscarded(slots, 6, { slot: 1 }, 19), true);
  assert.equal(valueIsDiscarded(slots, 6, { slot: 2 }, 19), false);
  assert.equal(valueIsDiscarded(slots, 6, { slot: 2 }, 18), true);
  assert.equal(valueIsDiscarded(slots, 6, { slot: 1 }, 20), false);
});

test("입력 취소와 서큘 사용 결과 입력은 재설정 판정으로 막지 않는다", () => {
  const pick = { slot: 1, value: 7 };
  assert.equal(valueIsDiscarded({}, 2, pick, 7, false), false);
  assert.equal(valueIsDiscarded({}, 2, pick, 6, true), false);
  assert.equal(valueIsDiscarded({}, 2, null, 6, true), true);
  assert.equal(valueIsDiscarded(undefined, 2, null, 6), false);
});
