/*
 * 목표 도달 확률 조절기의 공통 골격과 입력 동작.
 *
 * 계산기마다 확률로부터 계산하는 값은 다르지만, 평균/확률 모드 표시와
 * 슬라이더·숫자 입력·평균 복귀 동작은 같아야 한다. 각 페이지는 metric과
 * 계산 콜백만 넘기고 이 파일이 나머지 상호작용을 책임진다.
 */

function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== "") node.textContent = String(text);
  return node;
}

function finiteNumber(value) {
  if (value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function formatReachChancePercent(value) {
  return value.toLocaleString("ko-KR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + "%";
}

export function formatReachChanceHeading(value) {
  return value === null ? "도달 기준" : formatReachChancePercent(value) + " 이내 성공";
}

export function createReachChanceControl({
  id,
  label = "목표 도달 확률",
  className = "",
  value,
  min,
  max,
  step = 0.01,
  average = false,
  averageValue = value,
  averageLabel = "평균",
  keepManualValueInAverage = false,
  averagePlaceholder = "—",
  resetTitle = "평균 기댓값으로 돌아갑니다.",
  rangeKey = "",
  numberKey = "",
  comparison = null,
  normalize = (next) => next,
  deriveAverage = ({ requestedAverage }) => requestedAverage,
  onChange = () => {},
  onCommit = () => {},
} = {}) {
  const control = element(
    "section",
    `reach-control${className ? ` ${className}` : ""}`,
  );
  const labelNode = element("label", "reach-control__label", label);
  labelNode.htmlFor = id;
  const modeStatus = element("span", "reach-control__mode", averageLabel);
  const reset = element("button", "reach-control__reset", "평균으로 보기");
  reset.type = "button";
  reset.title = resetTitle;
  const actions = element("div", "reach-control__actions");
  actions.append(modeStatus, reset);
  const head = element("div", "reach-control__head");
  head.append(labelNode, actions);

  const range = document.createElement("input");
  range.id = id;
  range.type = "range";
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  range.setAttribute("aria-label", "목표 도달 확률 슬라이더");
  if (rangeKey) range.dataset.key = rangeKey;

  const number = document.createElement("input");
  number.type = "number";
  number.min = String(min);
  number.max = String(max);
  number.step = String(step);
  number.inputMode = "decimal";
  number.setAttribute("aria-label", "목표 도달 확률 직접 입력");
  if (numberKey) number.dataset.key = numberKey;

  const numberControl = element("span", "reach-control__number");
  numberControl.append(number, element("span", "reach-control__unit", "%"));
  const inputs = element("div", "reach-control__inputs");
  inputs.append(range, numberControl);

  let currentValue = Number(value);
  let manualValue = currentValue;
  let averageMode = Boolean(average);

  const normalizeCandidate = (raw, { live = false, mean = false } = {}) => {
    if (raw === null || raw === undefined) return null;
    const numeric = finiteNumber(raw);
    if (numeric === null) return null;
    if (mean) return Math.round(Math.min(100, Math.max(0, numeric)) * 100) / 100;
    if (live && (numeric < min || numeric > max)) return null;
    const normalized = Number(normalize(numeric, currentValue));
    if (!Number.isFinite(normalized)) return null;
    return Math.min(max, Math.max(min, normalized));
  };

  const paintMode = () => {
    control.dataset.mode = averageMode ? "average" : "chance";
    control.dataset.chance = averageMode || currentValue === null ? "" : formatReachChancePercent(currentValue);
    modeStatus.hidden = !averageMode;
    reset.hidden = averageMode;
    reset.disabled = averageMode;
    // A mean budget can have exactly 0/100% CDF. The retained manual value uses the regular range.
    const showAverageChance = averageMode && currentValue !== null;
    for (const input of [range, number]) {
      input.min = String(showAverageChance ? 0 : min);
      input.max = String(showAverageChance ? 100 : max);
    }
    number.placeholder = averagePlaceholder;
    range.disabled = averageMode && currentValue === null && !keepManualValueInAverage;
  };

  const apply = (next, {
    requestedAverage = false,
    syncNumber = false,
    phase = "input",
    source = "number",
  } = {}) => {
    currentValue = next;
    averageMode = Boolean(deriveAverage({
      value: next,
      requestedAverage,
      source,
      phase,
    }));
    if (!averageMode && next !== null) manualValue = next;
    paintMode();
    const displayedValue = next ?? (keepManualValueInAverage ? manualValue : null);
    range.value = String(displayedValue ?? 50);
    if (syncNumber) number.value = displayedValue === null ? "" : String(displayedValue);
    onChange(next, {
      average: averageMode,
      phase,
      source,
      control,
      inputs,
      range,
      number,
    });
  };

  const commit = (phase, source) => {
    onCommit(currentValue, {
      average: averageMode,
      phase,
      source,
      control,
      inputs,
      range,
      number,
    });
  };

  range.addEventListener("input", () => {
    const next = normalizeCandidate(range.value);
    if (next === null) return;
    apply(next, { syncNumber: true, phase: "input", source: "range" });
  });
  range.addEventListener("change", () => commit("change", "range"));

  number.addEventListener("input", () => {
    const next = normalizeCandidate(number.value, { live: true });
    if (next === null) return;
    apply(next, { phase: "input", source: "number" });
  });
  number.addEventListener("change", () => {
    const next = normalizeCandidate(number.value) ?? currentValue;
    if (averageMode && currentValue === null && keepManualValueInAverage && (next === null || next === manualValue)) {
      number.value = String(manualValue);
      return;
    }
    if (next === null) return;
    apply(next, { syncNumber: true, phase: "change", source: "number" });
    commit("change", "number");
  });

  reset.addEventListener("click", () => {
    const raw = typeof averageValue === "function" ? averageValue() : averageValue;
    const next = normalizeCandidate(raw, { mean: true });
    apply(next, {
      requestedAverage: true,
      syncNumber: true,
      phase: "reset",
      source: "reset",
    });
    commit("reset", "reset");
  });

  control.append(head, inputs);
  if (comparison) control.append(comparison);
  const meanValue = typeof averageValue === "function" ? averageValue() : averageValue;
  const initial = average ? normalizeCandidate(meanValue, { mean: true })
    : normalizeCandidate(currentValue) ?? min;
  number.value = String(initial);
  apply(initial, {
    requestedAverage: average,
    syncNumber: true,
    phase: "initial",
    source: "initial",
  });
  return control;
}
