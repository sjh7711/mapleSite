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
  const button = switchButton("방무 포함", checked, onClick, { key: "include-ignore-defense" });
  button.title = "모든 옵션 세트에 적용됩니다.";
  return button;
}

export function potentialPresetPreviewLabels(preset) {
  if (!preset) return [];
  return preset.targetSetLabels ?? preset.targetSets.map((targets) =>
    targets.map(formatPotentialTargetSummary).join(" + "));
}

// 옵션을 바꾸는 동안에는 미리보기만 갱신하고 적용할 때 한 번에 저장한다.
export function openPotentialPresetDialog(opener, { initial, prepare, apply }) {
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

  const { preset: start, extraField } = initial;
  const accessory = start.kind === "accessory";
  const draft = { [extraField]: start.minExtra };
  if (accessory) {
    draft.presetAccessoryStat = start.accessoryStat;
    draft.presetIncludeAllStat = start.includesAllStat;
    draft.presetIncludeNearOptimal = start.includesNearOptimal;
    if (start.canIncludeDropMeso) draft.presetIncludeDropMeso = start.includesDropMeso;
  } else {
    if (start.canIncludePpyogong) draft.presetIncludePpyogong = start.includesPpyogong;
    if (start.canIncludeIgnoreDefense) draft.presetIncludeIgnoreDefense = start.includesIgnoreDefense;
  }
  const group = label => {
    const row = element("div", "potential-preset-segments");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", label);
    return row;
  };
  const stats = group("목표 스탯");
  const levels = group("최소 이탈");
  const status = element("strong");
  status.setAttribute("aria-live", "polite");
  const heading = element("div", "potential-preset-level");
  heading.append(element("span", "", accessory ? "최소 이탈 · 주스탯 합 기준" : "최소 이탈"), status);
  let preview = initial;
  let choseDropMeso = false;
  function change(field, value) {
    if (field === "presetIncludeDropMeso") choseDropMeso = true;
    draft[field] = value;
    if (field === extraField && value > 0) {
      if (accessory) draft.presetIncludeNearOptimal = false;
      if (start.canIncludePpyogong) draft.presetIncludePpyogong = false;
    }
    // 개별 스탯의 목표를 고르면 드메는 별도 선택할 때만 포함한다.
    const narrowed = (field === "presetAccessoryStat" && value !== "all") || (field === extraField && value > 0);
    if (narrowed && !choseDropMeso && draft.presetIncludeDropMeso) {
      draft.presetIncludeDropMeso = false;
    }
    preview = prepare(draft);
    draft[extraField] = preview.preset.minExtra;
    refresh();
  }
  const switches = [];
  function option(label, key, field, tooltip, onlyBase = false) {
    const button = toggleChip(label, draft[field], () => {
      change(field, !draft[field]);
      const reveal = field === "presetIncludeDropMeso" ? "drop"
        : field === "presetIncludeIgnoreDefense" ? "ignore-defense" : null;
      if (reveal && draft[field]) {
        const i = preview.preset.targetSets.findIndex(set => set.some(t => t.type === reveal));
        list.scrollTop = list.children[i]?.offsetTop ?? 0;
      }
    }, false, { key });
    switches.push({ button, field, onlyBase, tooltip });
    choices.append(button);
  }
  if (accessory) {
    option("올스탯 포함", "preset-include-all-stat", "presetIncludeAllStat", "올스탯 옵션도 조합에 포함합니다.");
    option("-3% 포함", "preset-include-near-optimal", "presetIncludeNearOptimal", "장신구 STR·DEX·INT·LUK 목표에 정옵션 -3%까지 포함합니다. Lv.250은 30%, Lv.200은 27% 이상입니다.", true);
    if (start.canIncludeDropMeso) {
      option("드메 포함", "preset-include-drop-meso", "presetIncludeDropMeso", "스탯 목표와 별도로 드랍·메획 두 줄도 포함합니다.");
    }
    for (const stat of ["all", "STR", "DEX", "INT", "LUK"]) {
      const button = toggleChip(stat === "all" ? "전체" : stat, false, () => change("presetAccessoryStat", stat));
      button.dataset.stat = stat;
      stats.append(button);
    }
  } else {
    if (start.canIncludePpyogong) {
      option("뾰공 포함", "preset-include-ppyogong", "presetIncludePpyogong", "첫 줄의 낮은 보공 수치가 들어간 정옵 세트를 포함합니다.", true);
    }
    if (start.canIncludeIgnoreDefense) {
      option("방무 1줄 포함", "preset-include-ignore-defense", "presetIncludeIgnoreDefense", "방무 한 줄을 포함한 조합도 추가합니다.");
    }
  }
  function refresh() {
    const { preset, valid, isApplied } = preview;
    const { minExtra, extraSteps, thresholds } = preset;
    for (const { button, field, onlyBase, tooltip } of switches) {
      button.setAttribute("aria-pressed", String(draft[field]));
      button.disabled = onlyBase && minExtra > 0;
      button.title = button.disabled ? "정옵에서만 선택할 수 있습니다." : tooltip;
    }
    for (const button of stats.children) {
      button.setAttribute("aria-pressed", String(button.dataset.stat === preset.accessoryStat));
    }
    if (levels.childElementCount !== extraSteps.length) {
      levels.replaceChildren(...extraSteps.map(value => {
        const label = value === 0 ? "정옵" : `${value}줄`;
        const button = toggleChip(accessory ? label + "급" : label, false, () => change(extraField, value));
        button.dataset.extra = String(value);
        if (accessory) button.append(element("small", "", `${thresholds[value]}%`));
        return button;
      }));
    }
    for (const button of levels.children) {
      button.setAttribute("aria-pressed", String(Number(button.dataset.extra) === minExtra));
    }
    status.textContent = accessory ? `${preset.values.stat}% 이상`
      : minExtra === 0 ? "정옵 이상" : minExtra === 2 ? "2줄 이탈 · 올이탈" : `${minExtra}줄 이탈 이상`;
    list.replaceChildren(...potentialPresetPreviewLabels(preset).map((label, i) => {
      const row = preset.previewRows[i];
      const item = element("li");
      const summary = element(row?.lines ? "summary" : "div", "potential-preset-row");
      summary.append(element("span", "", row?.group ?? "드메"), element("b", "", label.replaceAll("순수 ", "")));
      if (row?.lines) {
        const details = element("details");
        const example = element("div", "potential-preset-example");
        example.setAttribute("aria-label", "세 줄 예시");
        for (const line of row.lines) example.append(element("span", line.extra ? "is-extra" : "", line.label));
        details.append(summary, example);
        if (accessory && row.group === "혼합") {
          const n = row.lines.filter(line => line.extra).length;
          details.append(element("p", "potential-preset-sum", `주스탯 합 ${row.sum}% · 실제 ${n}줄 이탈`));
        }
        details.addEventListener("toggle", () => {
          if (details.open) list.scrollTop += Math.max(0, item.offsetTop + item.offsetHeight - list.scrollTop - list.clientHeight);
        });
        item.append(details);
      } else item.append(summary);
      return item;
    }));
    list.scrollTop = 0;
    submit.disabled = !valid || isApplied;
    submit.textContent = valid ? `${preset.targetSets.length}세트 ${isApplied ? "적용됨" : "적용"}` : "적용할 수 없습니다";
  }
  submit.addEventListener("click", () => {
    if (!preview.valid || preview.isApplied) return;
    dialog.close();
    apply(preview.targetSets, draft);
  });
  panel.append(header);
  if (choices.childElementCount) panel.append(choices);
  if (accessory) panel.append(stats);
  panel.append(heading, levels, list, footer);
  dialog.append(panel);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  refresh();
  opener.after(dialog);
  dialog.showModal();
  (choices.querySelector("button:enabled") ?? levels.querySelector("button"))?.focus({ preventScroll: true });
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
