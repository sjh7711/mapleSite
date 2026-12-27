import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { positionChoices, changePosition } from "../src/shared/ability-current-board.js";
import { remainingAbilityTargets } from "../src/shared/ability-lock-board.js";

const targets = ["passive-level", "cooldown-skip", "boss-damage"].map(type => ({ type, grade: "legendary" }));
const settings = { comparePlacements: true, swapLower: true, targets };
const positions = options => options.targets.map((_, i) => positionChoices(options, i));
const all = positions(settings);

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

test("일반과 고급의 줄 배치 제한, 목표 잠금, 순서 고정을 구분한다", () => {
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

test("수치가 하나면 자동 적용하고 미리 고른 수치도 보존한다", () => {
  const start = [null, {slot: null, value: 19}, null];
  const first = changePosition(start, all, 0, 2, 1);
  assert.deepEqual(first[0], {slot: 2, value: 1});
  const second = changePosition(first, all, 1, 0);
  assert.deepEqual(second[1], {slot: 0, value: 19});
  assert.deepEqual(changePosition(second, all, 2, 1)[2], {slot: 1, value: null});
});
