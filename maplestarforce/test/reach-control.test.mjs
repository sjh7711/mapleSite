import assert from "node:assert/strict";
import test from "node:test";
import { createReachComparison } from "../src/shared/calculator-ui.js";
import { createReachChanceControl } from "../src/shared/reach-control.js";

class Element extends EventTarget {
  constructor(tag) {
    super();
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.attributes = new Map();
    this.classList = { add() {} };
  }
  get lastElementChild() { return this.children.at(-1); }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes.set(name, value); }
}
function descendants(node) { return [node, ...node.children.flatMap(descendants)]; }

test("mean endpoints remain exact; moving the slider selects a finite manual quantile", () => {
  const original = globalThis.document;
  globalThis.document = { createElement: (tag) => new Element(tag) };
  try {
    let selected;
    const control = createReachChanceControl({ id: "test", value: 63.21, min: .01, max: 99.99,
      average: true, averageValue: 100, averageLabel: "검환불 평균",
      onChange: (value, { average }) => { selected = { value, average }; } });
    const nodes = descendants(control);
    const range = nodes.find((n) => n.type === "range");
    const number = nodes.find((n) => n.type === "number");
    const reset = nodes.find((n) => n.textContent === "평균으로 보기");
    assert.deepEqual(selected, { value: 100, average: true });
    assert.equal(nodes.find((n) => n.className === "reach-control__mode").textContent, "검환불 평균");
    assert.equal(number.value, "100");
    range.value = "100";
    range.dispatchEvent(new Event("input"));
    assert.deepEqual(selected, { value: 99.99, average: false });
    assert.equal(control.dataset.chance, "99.99%");
    reset.dispatchEvent(new Event("click"));
    assert.equal(control.dataset.chance, "");
    assert.deepEqual(selected, { value: 100, average: true });
    range.value = "0";
    range.dispatchEvent(new Event("input"));
    assert.deepEqual(selected, { value: .01, average: false });
    const pending = createReachChanceControl({ id: "pending", value: 63.21, min: .01, max: 99.99,
      average: true, averageValue: null });
    assert.equal(descendants(pending).find((n) => n.type === "number").value, "");
    assert.equal(descendants(pending).find((n) => n.type === "range").disabled, true);

    const comparison = createReachChanceControl({ id: "comparison", value: 65.19, min: .01, max: 99.99,
      average: true, averageValue: null, keepManualValueInAverage: true,
      onChange: (value, { average }) => { selected = { value, average }; } });
    const comparisonNodes = descendants(comparison);
    const comparisonRange = comparisonNodes.find((n) => n.type === "range");
    const comparisonNumber = comparisonNodes.find((n) => n.type === "number");
    assert.equal(comparisonRange.disabled, false);
    assert.equal(comparisonRange.value, "65.19");
    assert.equal(comparisonNumber.value, "65.19");
    assert.equal(comparisonRange.min, "0.01");
    assert.equal(comparisonRange.max, "99.99");
    comparisonNumber.dispatchEvent(new Event("change"));
    assert.deepEqual(selected, { value: null, average: true });
    comparisonRange.value = "72.5";
    comparisonRange.dispatchEvent(new Event("input"));
    assert.deepEqual(selected, { value: 72.5, average: false });
    comparisonNodes.find((n) => n.textContent === "평균으로 보기").dispatchEvent(new Event("click"));
    assert.deepEqual(selected, { value: null, average: true });
    assert.equal(comparisonRange.value, "72.5");
    assert.equal(comparisonNumber.value, "72.5");
    comparisonNumber.value = "";
    comparisonNumber.dispatchEvent(new Event("change"));
    assert.equal(comparisonNumber.value, "72.5");
    assert.deepEqual(selected, { value: null, average: true });
  } finally { globalThis.document = original; }
});

test("평균에서는 비교 열을 숨기고 확률을 입력하면 비교 값을 다시 표시한다", () => {
  const original = globalThis.document;
  globalThis.document = { createElement: (tag) => new Element(tag) };
  try {
    const comparison = createReachComparison([
      { label: "재설정 횟수", average: "40회" },
      { label: "비용", average: "20억 메소", highlight: true },
    ]);
    const [average, heading, attempts, needed, cost, budget] = comparison.node.children;
    assert.equal(average.textContent, "평균");
    comparison.update(null);
    assert.equal(heading.hidden, true);
    assert.equal(needed.lastElementChild.attributes.get("aria-hidden"), "true");
    comparison.update(90, "93회", "46.5억 메소");
    assert.equal(heading.hidden, false);
    assert.equal(heading.textContent, "90.00% 이내 성공");
    assert.equal(needed.lastElementChild.attributes.get("aria-hidden"), "false");
    assert.equal(needed.lastElementChild.textContent, "93회");
    assert.equal(budget.lastElementChild.textContent, "46.5억 메소");
    comparison.update(null);
    assert.equal(needed.lastElementChild.textContent, "93회");
    assert.equal(budget.lastElementChild.attributes.get("aria-hidden"), "true");
    assert.equal(attempts.lastElementChild.textContent, "40회");
    assert.equal(cost.lastElementChild.textContent, "20억 메소");
    assert.equal(comparison.node.children.length, 6);
  } finally { globalThis.document = original; }
});
