import { element } from "./calculator-ui.js";
import { switchButton, toggleChip } from "./ui.js";
import { formatPotentialTargetSummary } from "./potential-target-ui.js";

// 잠재능력과 소울의 공통 UI. 계산 규칙과 입력 상태는 각 페이지가 관리한다.
export function potentialSelectorGroup(label, picker, variant = "grade") {
  const group = element("div", `potential-selector-group potential-selector-group--${variant}`);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", label);
  group.append(element("p", "potential-selector-group__label", label), picker);
  return group;
}

export function emptyTargetPrompt() {
  const prompt = element("div", "result-empty target-prompt");
  const choose = element("button", "button button--quiet", "목표 옵션 선택");
  choose.type = "button";
  choose.addEventListener("click", () => {
    const input = document.querySelector(".calculator-targets .target-row .search-select__input:enabled");
    if (!input) return;
    const row = input.closest(".target-row");
    row.scrollIntoView({ block: "center" });
    const value = row.querySelector(".target-value input:enabled");
    if (value && !value.value) value.focus({ preventScroll: true });
    else input.closest(".search-select").openSelect();
  });
  prompt.append(element("span", "", "목표 옵션을 하나 이상 선택해 주세요."), choose);
  return prompt;
}

export function potentialTargetItem({ select, value, unit = "", disabled = false }) {
  const valueControl = element("span", "target-value");
  valueControl.append(value, element("span", "target-value__unit", unit));
  const controls = element("div", "target-row");
  controls.append(select, valueControl);
  const item = element("div", "target-item");
  item.dataset.disabled = String(disabled);
  item.append(controls);
  return item;
}

export function potentialEquivalenceSwitch(available, checked, onClick) {
  const button = switchButton("%급 표시", Boolean(available && checked), onClick,
    { key: "potential-equivalence", disabled: !available });
  button.title = available
    ? "%급 계산 결과 표시 전환"
    : "내 캐릭터 정보를 불러오면 사용할 수 있습니다.";
  return button;
}

export function potentialIgnoreDefenseSwitch(checked, onClick) {
  const button = switchButton("방무 가치 반영", checked, onClick, { key: "include-ignore-defense" });
  button.title = "모든 옵션 세트에 적용됩니다.";
  return button;
}

export function potentialPresetPreviewLabels(preset) {
  if (!preset) return [];
  return preset.targetSetLabels ?? preset.targetSets.map((targets) =>
    targets.map(formatPotentialTargetSummary).join(" + "));
}

// 옵션을 바꾸는 동안에는 미리보기만 갱신하고 적용할 때 한 번에 저장한다.
export function openPotentialPresetDialog(opener, { initial, prepare, apply, replacesTargets }) {
  const dialog = element("dialog", "potential-preset-dialog");
  const panel = element("div", "potential-preset-panel");
  const header = element("div", "potential-preset-head");
  const title = element("h2", "", opener.textContent);
  title.id = "potential-preset-title";
  dialog.setAttribute("aria-labelledby", title.id);
  const close = element("button", "icon-button", "×");
  close.type = "button";
  close.setAttribute("aria-label", "닫기");
  close.addEventListener("click", () => dialog.close());
  header.append(title, close);

  const choices = element("div", "potential-preset-choices");
  const list = element("ol", "potential-preset-preview");
  list.dataset.kind = initial.preset.kind;
  list.setAttribute("aria-label", "적용할 옵션 세트");
  const footer = element("div", "potential-preset-footer");
  const cancel = element("button", "button button--quiet button--compact", "취소");
  cancel.type = "button";
  cancel.addEventListener("click", () => dialog.close());
  const submit = element("button", "button option-preset-apply");
  submit.type = "button";
  submit.setAttribute("aria-live", "polite");
  footer.append(cancel, submit);

  const draft = {};
  let preview = initial;
  const refresh = () => {
    const { preset, valid, isApplied } = preview;
    const labels = potentialPresetPreviewLabels(preset);
    list.replaceChildren(...labels.map((label) => element("li", "", label)));
    list.scrollTop = 0;
    submit.disabled = !valid || isApplied;
    submit.textContent = valid
      ? `${preset.includesNearOptimal ? "정옵션 -3%" : "정옵션"} ${preset.targetSets.length}세트 ${isApplied ? "적용됨" : "적용"}`
      : "적용할 수 없습니다";
  };
  const option = (label, key, field, checked, help, { disabled = false, revealType } = {}) => {
    draft[field] = checked;
    const toggle = toggleChip(label, checked, () => {
      draft[field] = !draft[field];
      toggle.setAttribute("aria-pressed", String(draft[field]));
      preview = prepare(draft);
      refresh();
      if (revealType && draft[field]) {
        const first = preview.preset?.targetSets.findIndex((targets) =>
          targets.some(({ type }) => type === revealType));
        list.scrollTop = list.children[first]?.offsetTop ?? 0;
      }
    }, disabled, { key });
    toggle.title = help;
    choices.append(toggle);
  };
  const { preset } = initial;
  if (preset.kind === "accessory") {
    option("-3% 포함", "preset-include-near-optimal", "presetIncludeNearOptimal",
      preset.includesNearOptimal, "장신구 STR·DEX·INT·LUK 목표에 정옵션 -3%까지 포함합니다. Lv.250은 30%, Lv.200은 27% 이상입니다.");
    // 숨긴 옵션은 초안에서도 제외해 기존 장신구의 드메 선택을 보존한다.
    if (preset.canIncludeDropMeso) {
      option("드메 포함", "preset-include-drop-meso", "presetIncludeDropMeso",
        preset.includesDropMeso, "아이템 드롭률, 메소 획득량, 드롭·메획 혼합 목표를 정옵션 세트에 포함합니다.",
        { revealType: "drop" });
    }
  } else {
    if (preset.canIncludePpyogong) {
      option("뾰공 포함", "preset-include-ppyogong", "presetIncludePpyogong", preset.includesPpyogong,
        "첫 줄의 낮은 보공 수치가 들어간 세트를 포함합니다.");
    }
    option("방무 1줄 포함", "preset-include-ignore-defense", "presetIncludeIgnoreDefense",
      preset.includesIgnoreDefense, preset.canIncludeIgnoreDefense
        ? "방무는 최대 한 줄만 정옵션에 포함합니다."
        : "선택한 공식 확률표에서는 방무 옵션을 사용할 수 없습니다.",
      { disabled: !preset.canIncludeIgnoreDefense, revealType: "ignore-defense" });
  }
  submit.addEventListener("click", () => {
    if (!preview.valid || preview.isApplied) return;
    dialog.close();
    apply(preview.targetSets, draft);
  });
  panel.append(header, choices, list);
  if (replacesTargets) {
    panel.append(element("p", "potential-preset-notice", "적용하면 현재 목표 옵션을 모두 교체합니다."));
  }
  panel.append(footer);
  dialog.append(panel);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  refresh();
  opener.after(dialog);
  dialog.showModal();
  choices.querySelector("button:enabled")?.focus({ preventScroll: true });
}

export function potentialOptionSet({ label, targets, onRemove }) {
  const set = element("section", "option-set");
  const head = element("div", "option-set__head");
  const title = element("div", "option-set__title-row");
  title.append(
    element("h3", "option-set__title", label),
    element("span", "option-set__badge", "모두 만족"),
  );
  head.append(title);
  if (onRemove) {
    const remove = element("button", "icon-button option-set__remove", "×");
    remove.type = "button";
    remove.title = `${label} 삭제`;
    remove.setAttribute("aria-label", `${label} 삭제`);
    remove.addEventListener("click", onRemove);
    head.append(remove);
  }
  const list = element("div", "target-list");
  list.append(...targets);
  set.append(head, list);
  return set;
}

export function potentialSuccessCombinationList({
  title,
  setNumber,
  result,
  fixedFirstOption,
  combinationProbabilities = [],
  formatTotal,
  emptyMessage = "현재 확률표에는 모든 목표를 만족하는 옵션 조합이 없습니다.",
}) {
  const { combinations, conditions, totalCount, hiddenCount, truncated } = result;
  const content = element("div", "stat-combinations");
  const head = element("header", "stat-combinations__head");
  head.append(
    element("span", "success-condition__label", `세트 ${setNumber}`),
    element("h4", "stat-combinations__title", title),
  );
  content.append(head);
  if (fixedFirstOption) {
    const fixed = element("p", "stat-combinations__fixed-option");
    fixed.append(element("span", "", "고정 첫 줄"), element("strong", "", fixedFirstOption));
    content.append(fixed);
  }

  if (combinations.length === 0) {
    content.append(element("p", "stat-combinations__empty", emptyMessage));
    return content;
  }

  const list = element("ol", "stat-combinations__list");
  list.tabIndex = 0;
  list.setAttribute("role", "region");
  list.setAttribute("aria-label", title);
  for (const [index, combination] of combinations.entries()) {
    const item = element("li", "stat-combination");
    const options = element("ul", "stat-combination__options");
    for (const { name } of combination.options) {
      options.append(element("li", "stat-combination__option", name));
    }
    const total = formatTotal
      ? formatTotal(combination)
      : conditions.map(({ targetType }, index) =>
          formatPotentialTargetSummary({
            type: targetType,
            value: combination.scores[index].toLocaleString("ko-KR", { maximumFractionDigits: 4 }),
          }),
        ).join(" · ");
    const totalText = element("span", "stat-combination__total", `합계 ${total}`);
    item.append(options, totalText);
    const probability = combinationProbabilities[index];
    if (Number.isFinite(probability)) {
      const denominator = 1 / probability;
      const formatted = denominator.toLocaleString("ko-KR", {
        maximumFractionDigits: denominator < 100 ? 2 : 0,
      });
      const odds = element("span", "stat-combination__odds", probability > 0 ? `1/${formatted}` : "도달 불가");
      odds.title = "표시된 옵션이 줄 순서에 관계없이 나올 기본 확률입니다. 동일 결과 제외 적용 전 기준입니다.";
      odds.setAttribute("aria-label", probability > 0 ? `조합 확률 ${formatted}분의 1` : "조합 확률 도달 불가");
      const summary = element("div", "stat-combination__summary");
      summary.append(totalText, odds);
      item.append(summary);
    }
    list.append(item);
  }
  const countText = truncated
    ? `전체 ${totalCount.toLocaleString("ko-KR")}개 중 ${combinations.length}개 표시 · ${hiddenCount.toLocaleString("ko-KR")}개 더 있음`
    : `전체 ${totalCount.toLocaleString("ko-KR")}개 조합`;
  content.append(list, element("p", "stat-combinations__count", countText));
  return content;
}

export function potentialCalculatorLayout({ equipment, targets, extraControls = [], results }) {
  const grid = element("div", "calculator-grid calculator-grid--potential");
  const controls = element("div", "calculator-column");
  equipment.classList.add("calculator-equipment");
  targets.classList.add("calculator-targets");
  const setup = element("div", "potential-setup-grid");
  setup.append(equipment, targets);
  controls.append(setup, ...extraControls);
  const result = element("aside", "calculator-result");
  result.append(...[results].flat());
  grid.append(controls, result);
  return grid;
}
