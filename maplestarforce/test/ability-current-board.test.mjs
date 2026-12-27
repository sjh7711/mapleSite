import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { boardOrder, positionChoices, changePosition, lowerLinesFirst } from "../src/shared/ability-current-board.js";
import { remainingAbilityTargets } from "../src/shared/ability-lock-board.js";

const targets = ["passive-level", "cooldown-skip", "boss-damage"].map(type => ({ type, grade: "legendary" }));
const settings = { useAdvanced: true, comparePlacements: true, swapLower: true, targets };
const positions = options => options.targets.map((_, i) => positionChoices(options, i));
const all = positions(settings);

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
  assert.deepEqual(positions({ ...settings, targets: locked }), [[0],[1],[2]]);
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
