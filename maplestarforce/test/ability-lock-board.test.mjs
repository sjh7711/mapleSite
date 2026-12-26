import test from "node:test";
import assert from "node:assert/strict";
import { calculateAbilityOptimalStrategy, recommendedAbilityStrategy } from "maple-core/ability";
import { abilityPracticalGuide } from "../src/shared/ability-practical-guide.js";
import { abilityLockBoard, abilityLockPlan, lowerAbilityValues, remainingAbilityCost, remainingAbilityTargets } from "../src/shared/ability-lock-board.js";

function setup(mask = 0, swapLower = true) {
  const targets = [
    { type: "cooldown-skip", minimum: 20, grade: "legendary" },
    { type: "abnormal-damage", minimum: 8, grade: "unique" },
    { type: "boss-damage", minimum: 10, grade: "unique" },
  ].map((t, line) => ({ ...t, locked: Boolean(mask & (1 << line)) }));
  return { targets, swapLower };
}

function strategies(state, count) {
  return calculateAbilityOptimalStrategy({
    ...state, honorPricePer5000: 1_000_000, includePractical: true,
    allowBlack: false, allowMiracle: false, allowChaos: count > 0, chaosCount: count,
  });
}

function strategy(state, count) {
  return recommendedAbilityStrategy(strategies(state, count), false);
}

function calculate(state, count = 0) {
  return abilityLockPlan({ ...state, normalCirculatorCount: count }, strategy(state, count));
}

const recommended = plan => plan.rows.filter(r => r.recommended).map(r => r.line);

test("추천 잠금은 실제 전략의 단독 획득 조건을 따르고 이미 잠근 줄을 제외한다", () => {
  const start = calculate(setup());
  assert.deepEqual(recommended(start), [2]);
  assert.equal(start.rows[2].goal, "보공 10%");
  assert.match(start.hint, /^명성치 재설정 · 보공 10% 이상/);
  const afterBoss = calculate(setup(4));
  assert.deepEqual(recommended(afterBoss), [0, 1]);
  assert.match(afterBoss.hint, /먼저 나온/);
  assert.equal(afterBoss.rows[2].locked, true);
  assert.equal(afterBoss.rows[1].line, 1);
  assert.deepEqual(recommended(calculate(setup(6))), [0]);
  assert.deepEqual(recommended(calculate(setup(5))), [1]);
  assert.deepEqual(recommended(calculate(setup(1))), [2]);
  assert.deepEqual(recommended(calculate(setup(2))), [2]);
  assert.deepEqual(recommended(calculate(setup(3))), [2]);
  const complete = calculate(setup(7));
  assert.equal(complete.rows.length, 3);
  assert.ok(complete.rows.every(r => r.locked && !r.recommended));
  assert.match(complete.hint, /달성/);
});

test("순서 고정, 빈 줄, 일부 목표만 설정한 경우의 실제 줄 번호를 보존한다", () => {
  const state = setup(0, false);
  assert.equal(calculate(state).rows[2].line, 2);
  state.targets[0] = {};
  state.targets[1] = {};
  const one = calculate(state);
  assert.deepEqual(recommended(one), [2]);
  assert.equal(one.rows.length, 1);
  assert.deepEqual(recommended(abilityLockPlan(state, null)), []);
});

test("서큘레이터로 보공 수치를 올리기 전의 낮은 수치는 달성 잠금으로 권하지 않는다", () => {
  const plan = calculate(setup(), 5);
  assert.deepEqual(recommended(plan), []);
  assert.ok(plan.rows[2].interim);
  assert.match(plan.hint, /^보공\(유니크\) 옵션을 먼저 확보/);
  assert.doesNotMatch(JSON.stringify(plan), /\d%/);
  assert.match(plan.hint, /최대 5개/);
  assert.equal(plan.rows[2].goal, "보공(유니크)");
  assert.equal(plan.rows[0].goal, "재사용(레전드리)");
  assert.equal(calculate(setup(0, false), 5).hint, plan.hint);
});

test("고급 재설정의 아랫줄 선확보는 첫 줄 달성으로 간주하지 않는다", () => {
  const state = setup();
  const economicGuide = { targets: state.targets, start: { decisions: [
    { found: 1, keep: 1, values: { 0: 20 } },
    { found: 4, keep: 4, values: { 2: 5 } },
    { found: 6, keep: 6, values: { 1: 8, 2: 10 } },
  ] } };
  const plan = abilityLockPlan(state, { steps: [{ method: "advanced", economicGuide }] });
  assert.deepEqual(plan.rows.map(r => r.interim), [true, false, true]);
  assert.deepEqual(recommended(plan), []);
  assert.match(plan.hint, /^고급 재설정 · 재사용 20%, 보공 5%/);
  assert.ok(plan.rows[0].lowerFirst);
  const placed = abilityLockPlan(state, { placementRecommendation: { recommendedTargets: state.targets } });
  assert.match(placed.hint, /추천 배치/);
  assert.deepEqual(recommended(placed), []);
});

test("보공 종류 확보는 서큘 사용 경로를 유지하고 목표 수치 달성 잠금만 남은 기댓값을 바꾼다", () => {
  const state = { ...setup(), normalCirculatorCount: 5 };
  const start = strategy(state, 5);
  const plan = abilityLockPlan(state, start);
  assert.match(plan.rows[2].afterAcquire, /수치가 부족하면.*최대 5개/);
  assert.equal(state.targets[2].locked, false);
  // 90% chance of acquiring a sub-goal value, then up to five rolls at 10%.
  assert.ok(Math.abs(start.expectedCirculators.chaos - 0.9 * (1 - 0.9 ** 5) / 0.1) < 1e-10);
  const locked = strategy(setup(4), 5);
  assert.equal(locked.expectedCirculators.chaos, 0);
  assert.equal(locked.expectedTotalMeso, strategy(setup(4), 0).expectedTotalMeso);
  assert.equal(strategy(setup(7), 5).expectedCirculators.chaos, 0);
  assert.deepEqual(recommended(calculate(setup(4), 5)), [0, 1]);
});

test("여러 줄을 함께 조정할 때 추천 옵션과 보유량을 반영한다", () => {
  const state = setup();
  const result = strategy(state, 25);
  const plan = abilityLockPlan(state, result);
  assert.ok(plan.rows[2].interim);
  assert.match(plan.rows[2].afterAcquire, /실제 수치/);
  assert.match(plan.hint, /^보공\(유니크\) 옵션을 먼저 확보/);
  assert.doesNotMatch(JSON.stringify(plan), /\d%/);
  assert.ok(result.expectedCirculators.chaos > 0 && result.expectedCirculators.chaos <= 25);
});

test("심서큘은 첫 줄 목표를 아랫줄에서 확보하는 경우와 동순위 후보를 구분한다", () => {
  const state = setup();
  const economicGuide = { targets: state.targets, start: { decisions: [
    { found: 1, keep: 1, values: { 0: 15 } },
    { found: 4, keep: 4, values: { 2: 10 } },
  ] } };
  const plan = abilityLockPlan(state, {
    steps: [{ method: "advanced", economicGuide }], expectedCirculators: { abyss: 3 },
  });
  assert.ok(plan.rows[0].lowerFirst);
  assert.deepEqual(plan.rows.filter(r => r.interim).map(r => r.line), [0, 2]);
  assert.match(plan.hint, /^재사용.*보공.*중 먼저 나온 옵션 하나/);
  assert.doesNotMatch(JSON.stringify(plan), /\d%/);
});

test("심서큘 한 줄 전략은 해당 줄만 먼저 확보하며 사용하지 않는 경로는 목표 수치를 표시한다", () => {
  const state = { ...setup(), useCirculator: true, useAdvanced: true };
  const steps = [{ method: "honor", firstTargetLine: 1, priority: ["아랫줄 상추뎀 7% 이상 확보"] },
    { method: "abyss" }];
  const plan = abilityLockPlan(state, { steps, expectedCirculators: { abyss: 1 } });
  assert.match(plan.hint, /상추뎀.*먼저 확보.*심서큘/);
  assert.doesNotMatch(plan.rows[1].afterAcquire, /모두 확보/);
  assert.doesNotMatch(JSON.stringify(plan), /\d%/);
  assert.equal(calculate(setup(4), 5).rows[2].goal, "보공 10%");
  assert.equal(calculate({ ...setup(), useCirculator: true }, 0).rows[2].goal, "보공 10%");
});

test("추천 줄의 등급은 우선 순위나 잠금 상태와 무관하게 실제 목표 수치를 따른다", () => {
  const state = setup();
  const result = strategy(state, 5);
  const plan = abilityLockPlan(state, result);
  assert.deepEqual(plan.rows.map(row => row.grade), ["legendary", "unique", "unique"]);
  assert.equal(plan.rows.find(row => row.interim).name, "보공");
  state.targets[1].minimum = 5;
  const lowered = abilityLockPlan(state, result);
  assert.equal(lowered.rows[1].grade, "epic");
  assert.equal(lowered.rows[1].goal, "상추뎀(에픽)");
  assert.equal(state.targets[1].grade, "unique");
  state.targets[1].locked = true;
  assert.equal(abilityLockPlan(state, null).rows[1].grade, "epic");
  state.targets[1] = { type: "abnormal-damage", grade: "legendary", minimum: 10 };
  state.useAdvanced = true;
  assert.equal(abilityLockPlan(state, null).rows[1].grade, "legendary");
});

function useDocument(t) {
  const original = globalThis.document;
  class Element extends EventTarget {
    children = [];
    dataset = {};
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    removeAttribute(name) { delete this[name]; }
    click() { if (!this.disabled) this.dispatchEvent(new Event("click")); }
    setAttribute(name, value) { this[name] = value; }
  }
  globalThis.document = { createElement: () => new Element() };
  t.after(() => { globalThis.document = original; });
}

test("서큘레이터 우선 확보 줄만 강조하고 목표 옵션의 표시 순서를 유지한다", t => {
  useDocument(t);
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 5 };
  const result = strategy(state, 5);
  for (const acquiredLine of [null, 2]) {
    const board = abilityLockBoard({ state, result, acquiredLine });
    const content = node => [node.textContent, ...node.children.map(content)].join(" ");
    assert.doesNotMatch(content(board), /첫\s*줄|아랫줄|둘째\s*줄|셋째\s*줄/);
    const rows = board.children.filter(el => el.className === "ability-lock-board__row");
    assert.deepEqual(rows.map(r => r.dataset.key), ["ability-board-lock-0", "ability-board-lock-1", "ability-board-lock-2"]);
    assert.deepEqual(rows.map(r => r.dataset.priority), ["false", "false", "true"]);
  }
});

function startGuide(t, count, progress = {}, state = setup()) {
  useDocument(t);
  // Exercise the staged guide even when adaptive locks win the cost comparison.
  const result = strategies(state, count).practicalStrategy;
  const guide = result.steps[0].economicGuide;
  const view = { progress, result };
  abilityPracticalGuide(guide, progress, stage => {
    view.stage = stage;
    view.board = abilityLockBoard({ state, result, stage,
      onCirculatorEstimate: text => { view.estimate = text; },
      onAccept: (kept, first) => { view.kept = kept; view.first = first; } });
  });
  const all = node => [node, ...node.children.flatMap(all)];
  view.button = key => all(view.board).find(node => node.dataset.key === "ability-board-" + key);
  view.check = (kind, index) => {
    assert.equal(view.board.dataset.step, kind);
    assert.equal(view.board.dataset.stepIndex, String(index));
    assert.ok(!all(view.board).some(n => /^(잠금 조건 |목표 .+ 이상$)/u.test(n.textContent)));
    assert.ok(!all(view.board).some(n => n.textContent === "현재 수치로 만족" || n.textContent === "상세 진행 방법"));
  };
  return view;
}

function estimateRows(board) {
  return board.children.find(el => el.className === "ability-lock-board__estimates")
    .children.map(row => row.children.map(child => child.textContent));
}

test("일반 재설정에서 크확을 먼저 선택해야 보공 동시 잠금이 열리고 미달 수치는 숨긴다", t => {
  const state = { ...setup(), useCirculator: false };
  state.targets[1] = { type: "critical", minimum: 20, grade: "unique" };
  const v = startGuide(t, 0, {}, state);
  function checkChoices(expected) {
    assert.deepEqual(v.stage.rows.filter(row => row.editable).map(row => row.name), expected);
    assert.ok(!v.board.children.some(el => el.className === "ability-board-values"));
  }
  checkChoices(["크확"]);
  assert.equal(v.button("lock-2").children.at(-1).textContent, "대기");
  assert.match(v.stage.hint, /크확 20%/);
  v.button("lock-1").click();
  checkChoices(["크확", "보공"]);
  assert.equal(v.button("lock-2").children.at(-1).textContent, "동시 잠금");
  assert.match(v.stage.hint, /보공 10%/);
  v.button("lock-2").click();
  assert.ok(Math.abs(v.stage.remainingVector[0] - 8_349_670.90) < 1);
  v.button("lock-1").click();
  checkChoices(["크확"]);
  assert.equal(v.button("next"), undefined);
  assert.equal(v.stage.rows[2].value, null);
  v.button("lock-1").click();
  v.button("next").click();
  checkChoices(["보공"]);
  v.button("lock-2").click();
  v.button("next").click();
  checkChoices(["재사용"]);
  v.button("previous").click();
  v.button("previous").click();
  v.button("lock-2").click();
  v.button("next").click();
  v.check("honor", 1);
  checkChoices(["재사용"]);
  v.button("lock-0").click();
  v.button("next").click();
  v.check("done", 2);
});

test("캡틴은 편집 가능한 수치를 모두 표시하고 현재 수치에 맞춰 남은 서큘레이터 필요량을 갱신한다", t => {
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 20 };
  const v = startGuide(t, 20, {}, state);
  const check = (count) => {
    const [cost, items, chance] = estimateRows(v.board);
    assert.equal(cost[0], "목표 완성까지 남은 평균 비용");
    assert.deepEqual(items, ["예상 서큘레이터 필요량", count]);
    assert.equal(v.estimate, count);
    assert.deepEqual(chance, count === "0개" ? undefined : ["보유량 내 성공 확률", "39.73%"]);
    const panels = v.board.children.filter(el => el.className === "ability-board-values");
    assert.equal(panels.length, 2);
    assert.ok(panels.every(panel => !panel.hidden));
    assert.deepEqual(panels.map(p => p.children[0]["aria-label"]), ["상추뎀 실제 수치", "보공 실제 수치"]);
    assert.equal(v.button("lock-2")["aria-expanded"], undefined);
    assert.ok(!v.button("value-0-20"));
  };
  assert.equal(v.result.expectedCirculators.chaos.toFixed(1), "7.9");
  check("40개");
  v.button("value-1-8").click();
  v.button("value-2-9").click();
  v.button("next").click();
  v.check("chaos", 1);
  assert.equal(v.stage.remainingVector[6].toFixed(1), "8.8");
  check("40개");
  assert.equal(v.button("value-2-9")["aria-pressed"], "true");
  v.button("exhausted").click();
  assert.equal(estimateRows(v.board)[1][1], "0개");
  assert.equal(v.estimate, "0개");
  assert.equal(estimateRows(v.board).length, 2);
  v.button("previous").click();
  check("40개");
  v.button("value-1-7").click();
  v.button("value-2-10").click();
  check("40개");
  v.button("value-1-8").click();
  check("0개");
  assert.equal(v.button("value-2-10")["aria-pressed"], "true");
});

test("메카닉은 5개 보유 시에도 상단과 추천 단계에 평균 16개를 표시한다", t => {
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 5 };
  state.targets[0].type = "boss-damage";
  state.targets[2] = { type: "attack", minimum: 21, grade: "unique", locked: false };
  const v = startGuide(t, 5, {}, state);
  assert.equal(v.result.expectedCirculators.chaos.toFixed(1), "3.2");
  assert.equal(v.estimate, "16개");
  v.button("value-1-8").click();
  v.button("next").click();
  v.button("value-2-15").click();
  v.button("next").click();
  v.check("chaos", 2);
  assert.equal(v.estimate, "16개");
  assert.equal(estimateRows(v.board)[1][1], v.estimate);
  assert.equal(estimateRows(v.board)[2][1], "27.58%");
  v.button("value-2-21").click();
  assert.equal(v.estimate, "0개");
  v.button("value-2-15").click();
  assert.equal(v.estimate, "16개");
});

test("같은 두 줄 목표는 보유량이 달라도 상단과 추천 단계에 평균 40개를 표시한다", t => {
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 50 };
  const v = startGuide(t, 50, {}, state);
  assert.equal(v.result.expectedCirculators.chaos.toFixed(1), "24.5");
  assert.equal(v.estimate, "40개");
  assert.equal(estimateRows(v.board)[1][1], "40개");
  assert.equal(estimateRows(v.board)[2][1], "71.80%");
  v.button("value-1-8").click();
  v.button("value-2-10").click();
  assert.equal(estimateRows(v.board)[1][1], "0개");
});

test("세 줄 동시 목표는 두 줄이 맞아도 첫 줄까지 포함한 평균을 표시한다", t => {
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 200 };
  const v = startGuide(t, 200, {}, state);
  assert.equal(estimateRows(v.board)[1][1], "400개");
  assert.equal(estimateRows(v.board)[2][1], "39.38%");
  v.button("value-1-8").click();
  v.button("value-2-10").click();
  assert.equal(estimateRows(v.board)[1][1], "400개");
});

test("순서를 고정한 수치 재설정도 보유량으로 제한하지 않은 평균을 표시한다", t => {
  useDocument(t);
  const state = { ...setup(0, false), useCirculator: true, normalCirculatorCount: 1000 };
  const result = strategy(state, 1000);
  assert.ok(result.expectedCirculators.chaos < 400);
  assert.equal(estimateRows(abilityLockBoard({ state, result }))[1][1], "400개");
  assert.equal(estimateRows(abilityLockBoard({ state, result }))[2][1], "91.82%");
});

test("단일 옵션 전략은 계산 대기와 소진을 구분하고 사용을 끄면 필요량을 숨긴다", t => {
  useDocument(t);
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 5 };
  const result = strategy(state, 5);
  const view = opts => estimateRows(abilityLockBoard({ state, result, ...opts }));
  assert.equal(result.expectedCirculators.chaos.toFixed(1), "3.7");
  assert.equal(view({})[1][1], "10개");
  assert.equal(view({ acquiredLine: 2 })[1][1], "10개");
  assert.equal(view({ acquiredLine: 2 })[2][1], "40.95%");
  assert.equal(view({ state: { ...state, normalCirculatorCount: 9999 } })[2][1], "99.99% 초과");
  assert.equal(view({ result: null }).length, 2);
  assert.equal(view({ singleExhausted: true }).length, 2);
  assert.equal(view({ result: { complete: true } }).length, 2);
  assert.equal(view({ state: { ...state, useAdvanced: true },
    result: { steps: [], expectedCirculators: { abyss: 12 } } }).length, 2);
  assert.equal(view({ result: null })[1][1], "계산 중…");
  assert.equal(view({ singleExhausted: true, result: null })[1][1], "0개");
  assert.equal(view({ result: { complete: true } })[1][1], "0개");
  assert.equal(view({ state: { ...state, useCirculator: false } }).length, 1);
});

test("추천 진행 순서에서 확보, 서큘레이터, 명성치와 완료 단계를 오간다", t => {
  const v = startGuide(t, 25);
  v.check("lower", 0);
  assert.ok(!v.button("next"));
  assert.ok(!v.button("skip"));
  v.button("value-2-6").click();
  v.button("next").click();
  v.check("lower", 1);
  assert.equal(v.stage.rows[2].locked, true);
  assert.equal(v.stage.savedLocks, 0);
  assert.equal(v.button("lock-1").dataset.priority, "true");
  v.button("value-1-7").click();
  v.button("next").click();
  v.check("chaos", 2);
  assert.ok(!v.button("skip"));
  assert.equal(v.stage.savedLocks, 0);
  assert.ok(v.stage.rows.every(row => !row.locked));
  v.button("value-1-8").click();
  v.button("value-2-10").click();
  v.button("next").click();
  v.check("honor", 3);
  assert.ok(!v.button("skip"));
  assert.equal(v.stage.finishing.kept, 6);
  assert.equal(v.stage.savedLocks, 6);
  v.button("lock-0").click();
  assert.equal(orderLines(v.board).at(-1), "세 목표 달성");
  v.button("next").click();
  v.check("done", 4);
  assert.equal(v.stage.savedLocks, 7);
  v.button("previous").click();
  v.check("honor", 3);
  assert.equal(v.stage.savedLocks, 6);
  v.button("previous").click();
  v.check("chaos", 2);
  v.button("value-2-5").click();
  v.button("value-1-7").click();
  assert.equal(v.stage.next, null);
  v.button("exhausted").click();
  v.check("honor", 3);
  assert.equal(v.stage.finishing.kept, 0);
  assert.equal(v.stage.savedLocks, 0);
  v.button("skip").click();
  assert.deepEqual([...v.kept], [[1, 7], [2, 5]]);
  assert.equal(v.first, "cooldown-skip");
  v.button("previous").click();
  assert.ok(!v.button("skip"));
  v.check("chaos", 2);
  assert.ok(v.button("exhausted"));
  v.button("exhausted").click();
  v.check("honor", 3);
  assert.ok(v.button("skip"));
  v.button("value-2-10").click();
  assert.ok(!v.button("skip"));
});

test("서큘레이터 후 목표에 도달한 줄과 미달한 줄만 유지하고 미확보 옵션은 남긴다", t => {
  const v = startGuide(t, 25);
  v.button("value-2-9").click();
  v.button("next").click();
  v.button("value-1-7").click();
  v.button("next").click();
  v.button("value-1-8").click();
  (v.button("exhausted") ?? v.button("next")).click();
  assert.equal(v.stage.kind, "honor");
  assert.equal(v.button("skip").textContent, "그대로 넘어가기");
  v.button("skip").click();
  assert.deepEqual([...v.kept], [[1, 8], [2, 9]]);
});

test("보공 한 줄 전략은 실제 수치를 바로 선택하고 달성 여부에 따라 남은 비용과 잠금 동작을 바꾼다", t => {
  useDocument(t);
  const state = { ...setup(), useCirculator: true, normalCirculatorCount: 5 };
  const result = strategy(state, 5);
  const fallback = strategy(state, 0);
  let selection = {}, locked, kept;
  const board = () => abilityLockBoard({
    state, result: selection.singleExhausted ? fallback : result, ...selection,
    onAcquire(line, exhausted = false, value = null) {
      selection = { acquiredLine: line, acquiredValue: value, singleExhausted: exhausted };
    },
    onToggle: line => { locked = line; }, onAccept: values => { kept = values; },
  });
  const all = el => [el, ...el.children.flatMap(all)];
  const action = key => all(board()).find(el => el.dataset.key === "ability-board-" + key);
  const cost = () => Math.round(remainingAbilityCost(state, result, null, selection.acquiredLine, selection.acquiredValue) / 1e6);
  const values = () => all(board()).filter(n => n.dataset.key?.startsWith("ability-board-value-")).map(n => n.textContent);
  assert.deepEqual(values(), ["10%", "9%", "8%", "7%", "6%", "5%"]);
  action("lock-2").click();
  assert.equal(cost(), 7654);
  assert.equal(values().length, 6);
  action("value-2-9").click();
  assert.equal(action("value-2-9")["aria-pressed"], "true");
  assert.equal(cost(), 7752);
  assert.equal(estimateRows(board())[2][1], "40.95%");
  assert.ok(!action("complete-2"));
  action("exhausted").click();
  assert.equal(values().length, 0);
  action("skip").click();
  assert.deepEqual([...kept], [[2, 9]]);
  action("previous").click();
  assert.equal(action("value-2-9")["aria-pressed"], "true");
  action("lock-2").click();
  assert.equal(cost(), 8209);
  action("value-2-10").click();
  const afterLock = strategy({ ...state, ...setup(4) }, 5);
  assert.equal(cost(), Math.round(afterLock.expectedTotalMeso / 1e6));
  assert.equal(estimateRows(board())[1][1], "0개");
  assert.equal(estimateRows(board()).length, 2);
  assert.ok(!action("exhausted"));
  assert.equal(locked, undefined);
  action("complete-2").click();
  assert.equal(locked, 2);
});

test("한 옵션을 먼저 맞추는 전략에서도 서큘레이터를 다 쓰기 전에는 넘어가기를 제공하지 않는다", t => {
  useDocument(t);
  const state = { ...setup(), normalCirculatorCount: 5 };
  let singleExhausted = false, kept;
  const board = () => abilityLockBoard({ state, result: strategy(state, singleExhausted ? 0 : 5),
    acquiredLine: 2, singleExhausted, onAcquire: (line, exhausted) => { singleExhausted = exhausted; },
    onAccept: values => { kept = values; } });
  const all = node => [node, ...node.children.flatMap(all)];
  const action = key => all(board()).find(n => n.dataset.key === "ability-board-" + key);
  assert.ok(!action("skip"));
  action("exhausted").click();
  assert.ok(singleExhausted);
  assert.match(orderLines(board()).join(" "), /소진.*보공 10% 맞추기.*재사용.*상추뎀.*순서 무관/);
  action("skip").click();
  assert.deepEqual([...kept], [[2, null]]);
  action("previous").click();
  assert.ok(!action("skip"));
});

test("서큘레이터를 끄면 목표 미만 선택지를 숨기고 동시 잠금과 이전 단계 수정을 지원한다", t => {
  const v = startGuide(t, 0);
  v.button("lock-2").click();
  assert.ok(!v.button("value-2-5"));
  assert.ok(!v.button("skip"));
  v.button("lock-1").click();
  v.button("next").click();
  v.check("honor", 1);
  assert.ok(!v.button("skip"));
  assert.equal(v.stage.savedLocks, 6);
  v.button("previous").click();
  v.button("lock-1").click();
  v.button("next").click();
  v.check("lower", 1);
  assert.equal(v.stage.savedLocks, 4);
  assert.equal(v.stage.rows[1].value, null);
});

test("만족 잠금은 목표를 보존하고 같은 등급의 실제 수치로 남은 비용을 계산한다", () => {
  const state = setup(4);
  state.targets[2].acceptedValue = 9;
  assert.deepEqual(lowerAbilityValues(state.targets[2], 2, false), [9, 8, 7, 6, 5]);
  assert.deepEqual(lowerAbilityValues({ type: "passive-level", minimum: 1 }, 0, false), []);
  const targets = remainingAbilityTargets(state);
  assert.equal(targets[2].minimum, 9);
  assert.equal(state.targets[2].minimum, 10);
  const result = strategy({ ...state, targets }, 25);
  assert.equal(result.expectedCirculators.chaos, 0);
  assert.equal(result.expectedTotalMeso, strategy(setup(4), 0).expectedTotalMeso);
  const plan = abilityLockPlan(state, result);
  assert.equal(plan.rows[2].accepted, "보공 9%");
  assert.deepEqual(recommended(plan), [0, 1]);
  state.targets[2].locked = false;
  assert.equal(remainingAbilityTargets(state)[2].minimum, 10);
});

test("만족한 줄이 있는 완료 상태와 고급의 실제 배치가 목표 표시 순서와 구분된다", () => {
  const state = { ...setup(7), useAdvanced: true, acceptedFirstType: "boss-damage" };
  state.targets.forEach((t, i) => Object.assign(t, { grade: "legendary", minimum: [20, 10, 20][i] }));
  state.targets[0].acceptedValue = 17;
  const targets = remainingAbilityTargets(state);
  assert.equal(targets[0].type, "boss-damage");
  assert.equal(targets[2].minimum, 17);
  const plan = abilityLockPlan(state, { complete: true });
  assert.deepEqual(plan.rows.map(row => row.name), ["재사용", "상추뎀", "보공"]);
  assert.equal(plan.rows[0].accepted, "재사용 17%");
  assert.match(plan.hint, /현재 수치를 유지/);
  assert.doesNotMatch(plan.hint, /모든 목표를 달성/);
});

function orderLines(board) {
  const details = board.children.at(-1);
  assert.equal(details.dataset.detailsKey, "ability-order");
  assert.equal(Boolean(details.open), false);
  assert.equal(details.children[0].textContent, "전체 순서 요약");
  return details.children[1].children.map(li => li.textContent);
}

test("접힌 전체 순서 요약은 단일 옵션 조정과 이미 잠근 목표, 동순위를 구별한다", t => {
  useDocument(t);
  const state = { ...setup(), normalCirculatorCount: 5 };
  const lines = orderLines(abilityLockBoard({ state, result: strategy(state, 5) }));
  assert.deepEqual(lines, [
    "명성치로 보공 확보", "필요 시 서큘레이터 최대 5개로 수치 조정", "보공 목표 달성 후 잠금",
    "명성치로 상추뎀 8% 맞추기", "명성치로 재사용 20% 맞추기",
  ]);
  const kept = setup(4);
  kept.targets[2].acceptedValue = 9;
  const result = strategy({ ...kept, targets: remainingAbilityTargets(kept) }, 5);
  const after = orderLines(abilityLockBoard({ state: kept, result }));
  assert.equal(after[0], "보공 9% 유지");
  assert.match(after[1], /재사용.*상추뎀.*순서 무관/);
  assert.doesNotMatch(after.join(" "), /서큘|보공 10%/);
});

test("전체 순서 요약은 실제 확보 경로를 따르고 이미 충족한 수치 조정을 생략한다", t => {
  const v = startGuide(t, 25);
  const start = orderLines(v.board);
  assert.deepEqual(start, ["명성치로 보공 확보", "상추뎀 추가 확보", "필요 시 서큘레이터 최대 25개로 수치 조정", "명성치로 재사용 맞추기"]);
  v.button("value-2-9").click();
  v.button("next").click();
  v.button("value-1-7").click();
  v.button("next").click();
  assert.deepEqual(orderLines(v.board), start);
  v.button("exhausted").click();
  assert.deepEqual(orderLines(v.board).slice(-2), ["명성치로 보공 맞추기", "명성치로 재사용 · 상추뎀 맞추기 (순서 무관)"]);
  v.button("previous").click();
  assert.deepEqual(orderLines(v.board), start);
  v.button("previous").click();
  v.button("previous").click();
  v.button("value-2-10").click();
  v.button("value-1-8").click();
  v.button("next").click();
  assert.deepEqual(orderLines(v.board), ["명성치로 상추뎀 · 보공 함께 확보", "명성치로 재사용 맞추기"]);
});

test("서큘레이터가 없으면 더 싼 경로를 표시하고 보공 잠금 후 재사용과 상추뎀 순서를 고정하지 않는다", t => {
  useDocument(t);
  for (const reverse of [false, true]) {
    const state = setup();
    if (reverse) [state.targets[1], state.targets[2]] = [state.targets[2], state.targets[1]];
    const options = strategies(state, 0);
    const result = recommendedAbilityStrategy(options, false);
    assert.ok(result.expectedTotalMeso < options.practicalStrategy.expectedTotalMeso);
    assert.ok(Math.abs(result.expectedTotalMeso - 10_022_572_887) < 1);
    const lines = orderLines(abilityLockBoard({ state, result }));
    assert.equal(lines.length, 2);
    assert.match(lines[0], /보공 10%/);
    assert.match(lines[1], /재사용 20%.*상추뎀 8%.*순서 무관/);
    state.targets[reverse ? 1 : 2].locked = true;
    assert.deepEqual(recommended(calculate(state)), [0, reverse ? 2 : 1]);
  }
});

test("일반 공격력 12 이상은 저장 등급과 무관하게 에픽 12와 유니크 15·18·21을 모두 인정한다", () => {
  for (const grade of ["epic", "unique"]) {
    const state = setup();
    state.targets[1] = { type: "attack", grade, minimum: 12 };
    const result = strategy(state, 0);
    assert.ok(Math.abs(result.expectedTotalMeso - 7_309_481_724) < 1);
    assert.equal(abilityLockPlan(state, result).rows[1].grade, "epic");
    assert.ok(Math.abs(strategy({ ...state, halfHonor: true }, 0).expectedTotalMeso * 2 - result.expectedTotalMeso) < 1);
    state.targets[2].locked = true;
    assert.deepEqual(recommended(calculate(state)), [0, 1]);
    assert.ok(Math.abs(strategy(state, 0).expectedTotalMeso - 1_762_350_482) < 1);
  }
});

test("서큘레이터 사용 횟수 입력 없이 수치만 바꾸고 소진 또는 목표 달성으로 진행한다", t => {
  const state = setup();
  state.targets[0].type = "boss-damage";
  state.targets[2] = { type: "attack", grade: "unique", minimum: 21 };
  const v = startGuide(t, 5, {}, state);
  v.button("value-2-18").click();
  v.button("next").click();
  v.button("value-1-7").click();
  v.button("next").click();
  v.check("chaos", 2);
  const cost = () => Math.round(remainingAbilityCost(state, v.result, v.stage) / 1e6);
  assert.equal(cost(), 4027);
  v.button("value-2-21").click();
  assert.ok(!v.button("use-chaos"));
  assert.ok(!v.button("remaining"));
  assert.doesNotMatch(v.stage.hint, /남은 개수/);
  assert.equal(v.stage.next, null);
  v.button("exhausted").click();
  v.check("honor", 3);
  assert.equal(v.stage.savedLocks, 4);
  assert.equal(cost(), 4358);
  v.button("previous").click();
  assert.equal(cost(), 4027);
  v.check("chaos", 2);
  v.button("value-1-8").click();
  assert.equal(cost(), 1317);
  assert.ok(!v.button("exhausted"));
  v.button("next").click();
  v.check("honor", 3);
  assert.equal(v.stage.savedLocks, 6);
});

test("고급 재설정은 아랫줄 두 개를 잠그고 첫 줄의 남은 유효옵 수치만 입력받는다", () => {
  const types = ["boss-damage", "abnormal-damage", "attack"];
  const targets = types.map((type, i) => ({ type, grade: "legendary", minimum: [20, 10, 30][i] }));
  const names = ["보공", "상추뎀", "공격력"];
  const guide = {
    method: "advanced", reference: true, unlimited: true, itemMethod: "abyss", acquisitionLines: 3,
    names, targets, units: ["%", "%", ""], values: [[17, 20], [9, 10], [27, 30]],
    start: { mask: 0, decisions: [17, 9, 27].map((value, i) =>
      ({ found: 1 << i, keep: 1 << i, values: { [i]: value } })) },
    one: [{ mask: 1, targetIndex: 0, value: 17, decisions: [
      { found: 3, keep: 3, values: { 1: 9 } }, { found: 5, keep: 5, values: { 2: 27 } },
    ] }],
    pairs: [3, 5, 6].map(pairMask => ({ pairMask, targets, names })),
  };
  guide.pairs[0].targets = [targets[2], targets[0], targets[1]];
  guide.pairs[0].names = ["공격력", "보공", "상추뎀"];
  let stage;
  abilityPracticalGuide(guide, {}, current => { stage = current; });
  assert.match(stage.order[0], /2·3번째 줄.*레전 보공 · 상추뎀 · 공격력 중 하나/);
  assert.match(stage.order[1], /잠그고.*유효옵/);
  assert.equal(stage.order.length, 4);
  assert.match(stage.order[2], /두 줄 잠그고 첫 줄에 남은 유효옵 띄우기/);
  assert.match(stage.order[3], /심서큘로 수치작/);
  stage.rows[0].select(17);
  stage.next();
  assert.match(stage.order[1], /상추뎀 · 공격력 중 하나/);
  stage.rows[1].select(9);
  stage.next();
  assert.equal(stage.kind, "reference");
  assert.equal(stage.title, "첫 줄 유효옵 띄우기");
  assert.match(stage.hint, /첫 줄에 공격력 옵션이 뜨면 수치를 선택/);
  assert.match(stage.order[2], /첫 줄에 공격력 띄우기/);
  assert.doesNotMatch(stage.order.join(" ") + stage.hint, /잡옵|실제 종류/);
  assert.deepEqual(stage.rows.filter(r => r.locked).map(r => r.value), [17, 9]);
  assert.deepEqual(stage.rows.filter(r => r.editable).map(r => r.name), ["공격력"]);
  assert.deepEqual(stage.rows[2].values, [27, 30]);
  assert.equal(stage.rows[2].priority, true);
  assert.equal(stage.rows[2].selectType, undefined);
  assert.ok(!stage.next && !stage.exhaust);
});

test("두 줄 추천은 결과 비교 없이 바뀐 수치만 선택하고 두 목표를 달성하면 첫 줄로 넘어간다", () => {
  const targets = ["cooldown-skip", "boss-damage", "critical"].map((type, i) =>
    ({ type, grade: "legendary", minimum: [20, 20, 30][i] }));
  const lowerStates = [{ values: [17, 26], mask: 0 }, { values: [20, 26], mask: 2 }, { values: [20, 30], mask: 6 }];
  const pair = {
    pairMask: 5, targets: [targets[1], targets[0], targets[2]], names: ["보공", "재사용", "크확"],
    lowerStates, keepMasks: [0, 1, 2, 3, 4, 5, 6, 7], continuations: { 6: { targetGroups: [[0]] } },
    lowerOnly: { states: lowerStates.map(s => ({ ...s, values: [0, ...s.values] })),
      actionBands: [{ actions: ["roll", "roll", "direct"] }], stateValues: [[8], [5], [2]] },
  };
  const guide = {
    method: "advanced", reference: true, unlimited: true, itemMethod: "abyss", acquisitionLines: 2,
    names: ["재사용", "보공", "크확"], targets, units: ["%", "%", "%"], values: [[17, 20], [15, 20], [26, 30]],
    start: { mask: 0, decisions: [{ found: 5, keep: 5, values: { 0: 17, 2: 26 } }] }, pairs: [pair],
  };
  let stage;
  abilityPracticalGuide(guide, {}, current => { stage = current; });
  stage.rows[2].select(26);
  stage.rows[0].select(17);
  stage.next();
  assert.equal(stage.comparison, undefined);
  assert.doesNotMatch(stage.hint, /비교/);
  assert.deepEqual(stage.remainingVector, [8]);
  assert.equal(stage.rows[1].value, null);
  assert.ok(stage.rows[1].optional);
  assert.match(stage.order.join(" "), /심서큘.*첫 줄 보공 맞추기/);
  stage.rows[0].select(20);
  assert.deepEqual(stage.remainingVector, [5]);
  assert.deepEqual(stage.rows.map(r => r.value), [20, null, 26]);
  stage.rows[2].select(30);
  assert.equal(stage.rows[1].value, null);
  assert.match(stage.hint, /아랫줄 두 개를 잠그고 첫 줄 보공/);
  assert.ok(!stage.exhaust && stage.next);
  stage.previous();
  assert.deepEqual(stage.rows.map(r => r.value), [17, null, 26]);
});

test("한 줄을 먼저 확보한 경우 해당 줄을 띄우는 비용을 제외한다", () => {
  const state = setup();
  const result = strategy(state, 5);
  assert.equal(Math.round(remainingAbilityCost(state, result) / 1e6), 8209);
  assert.equal(Math.round(remainingAbilityCost(state, result, null, 2) / 1e6), 7654);
});

test("패스파인더는 실제 아랫줄 수치와 단계에 따라 남은 평균 비용과 심서큘 필요량을 갱신한다", t => {
  useDocument(t);
  const targets = ["cooldown-skip", "boss-damage", "critical"].map((type, i) =>
    ({ type, grade: "legendary", minimum: [20, 20, 30][i] }));
  const result = calculateAbilityOptimalStrategy({
    targets, useAdvanced: true, comparePlacements: true, swapLower: true, unlimitedCirculators: true,
    compareAcquisition: true, allowAbyss: true, allowBlack: false, allowChaos: false, allowMiracle: false,
    abyssPrice: 220_000_000, honorPricePer5000: 1_000_000,
  });
  const guide = result.steps[0].economicGuide;
  assert.equal(guide.acquisitionLines, 2);
  let stage;
  abilityPracticalGuide(guide, {}, current => { stage = current; });
  const cost = () => Math.round(remainingAbilityCost({}, result, stage) / 1e6);
  const state = { targets, useAdvanced: true, useCirculator: true };
  const usage = () => estimateRows(abilityLockBoard({ state, result, stage }))[1];
  assert.deepEqual(usage(), ["예상 심서큘 필요량", "98.4개"]);
  assert.equal(cost(), 78092);
  stage.rows[2].select(29);
  assert.equal(usage()[1], "99.4개");
  assert.equal(cost(), 47035);
  stage.next();
  assert.equal(cost(), 47035);
  stage.rows[0].select(19);
  stage.next();
  assert.equal(cost(), 31521);
  assert.equal(stage.comparison, undefined);
  stage.rows[0].select(20);
  stage.rows[2].select(30);
  assert.equal(cost(), 9648);
  assert.equal(usage()[1], "0개");
  stage.next();
  assert.equal(cost(), 9648);
  stage.rows[1].select(20);
  assert.equal(cost(), 0);
  stage.next();
  assert.equal(cost(), 0);
  stage.previous();
  stage.previous();
  assert.equal(cost(), 9648);
});
