import { ABILITY_GRADES, abilityVectorCirculators, abilityVectorScore, calculateAbilityChaosChanceWithin, getAbilityOption, getAbilityTargetValues, honorTargetGrade, strategyTargetName } from "maple-core/ability";
import { element, formatMeso } from "./calculator-ui.js";

function goalText(target) {
  const value = target.type === "passive-level" ? "+" + target.minimum
    : `${target.minimum}${getAbilityOption(target.type)?.unit ?? ""}`;
  return `${strategyTargetName(target)} ${value}`;
}

// Normal resets share one lower-line value selector. Its stored grade can
// predate the selected value, so use the same per-grade lists as that selector.
function displayGrade(target, line, advanced) {
  if (!line) return "legendary";
  if (advanced) return target.grade;
  return honorTargetGrade(target.type, line, target.minimum, target.grade);
}

// Keep the desired minimum in the editor. Only the actual, explicitly
// accepted value is used for a satisfied lock in the remaining-cost solver.
export function lowerAbilityValues(target, line, advanced) {
  if (!target?.type) return [];
  const grade = displayGrade(target, line, advanced);
  return getAbilityTargetValues(target.type, line, grade === "legendary" ? "advanced" : "black", grade)
    .filter(value => value < target.minimum).reverse();
}

export function remainingAbilityTargets(state, accepted) {
  const targets = state.targets.map(t => t.locked && t.acceptedValue != null
    ? { ...t, minimum: t.acceptedValue } : t);
  // The advanced route can put the first editor goal in a lower slot.
  const first = targets.findIndex(t => t.type === state.acceptedFirstType && t.grade === "legendary");
  if (first > 0) [targets[0], targets[first]] = [targets[first], targets[0]];
  // Normal circulators can finish with either lower option in the other
  // position. Preserve the observed lock without reordering the saved goals.
  if (!state.useAdvanced && (accepted?.[1]?.slot === 2 || accepted?.[2]?.slot === 1)) {
    [targets[1], targets[2]] = [targets[2], targets[1]];
  }
  return targets;
}

function optionText(target) {
  const name = strategyTargetName(target);
  const grade = ABILITY_GRADES[target.grade]?.label;
  return grade ? `${name}(${grade})` : name;
}

// Only a result worth keeping on its own gets a recommendation. A simultaneous
// roll containing several goals does not make all of them good first locks.
function startingChoices(step, locked) {
  const guide = step.economicGuide;
  if (guide) {
    const choices = [];
    for (const [i, target] of guide.targets.entries()) {
      const bit = 1 << i;
      const accepted = guide.start.decisions.filter(d => d.found === bit && (d.keep & bit));
      const values = [...new Set(accepted.map(d => d.values[i]))].sort((a, b) => a - b);
      if (values.length) choices.push({ type: target.type, values });
    }
    return choices;
  }
  if (Number.isInteger(step.firstTargetLine)) return [{ line: step.firstTargetLine }];
  const rule = step.lockRules?.find(r => r.lockedMask === locked);
  return (rule?.outcomes ?? []).flatMap(({ completedMask, keepMask }) => {
    const found = completedMask & ~locked;
    return found && !(found & (found - 1)) && (keepMask & found)
      ? [{ line: Math.log2(found) }] : [];
  });
}

// Keep tied first choices together. Their order in the target editor is not
// a ranking, and the final percentages are not the conditions for this step.
function acquisitionHint(rows, step, item, count) {
  const first = rows.filter(row => row.interim);
  if (!first.length) return "목표 옵션의 종류와 등급을 먼저 확보하세요.";
  const start = first.length === 1
    ? `${first[0].goal} 옵션을 먼저 확보하세요.`
    : `${first.map(row => row.goal).join(", ")} 중 먼저 나온 옵션 하나를 확보하세요.`;
  if (step.economicGuide) {
    for (const row of first) row.afterAcquire = "확보한 옵션의 실제 수치를 확인한 뒤 목표에 도달하면 잠그세요.";
    return start;
  }
  const tool = item?.method === "abyss" ? "심서큘" : "서큘레이터";
  const limit = Number.isFinite(count) ? ` 최대 ${count.toLocaleString("ko-KR")}개` : "";
  const single = Number.isInteger(step.firstTargetLine);
  const use = `수치가 부족하면 ${tool}${limit} 사용`;
  for (const row of first) {
    row.afterAcquire = single
      ? `${use}. ${step.circulatorRefinement ? "소진 후에도 미달이면 ‘서큘레이터 모두 사용’을 누르세요." : "목표 수치에 도달한 뒤 잠그세요."}`
      : `목표 종류와 등급을 모두 확보한 뒤 ${use}.`;
  }
  return single ? `${start} ${use}.` : `${start} 모든 종류와 등급을 갖춘 뒤 ${tool}로 수치를 맞추세요.`;
}

export function abilityLockPlan(state, result) {
  if (state.acceptedFirstType) {
    const ordered = remainingAbilityTargets(state).map(t => state.targets.find(orig => orig.type === t.type));
    const plan = abilityLockPlan({ ...state, targets: ordered, acceptedFirstType: null }, result);
    for (const row of plan.rows) row.line = state.targets.indexOf(ordered[row.line]);
    plan.rows.sort((a, b) => a.line - b.line);
    return plan;
  }
  const locked = state.targets.reduce((mask, t, i) => t.type && t.locked ? mask | (1 << i) : mask, 0);
  const step = result?.steps?.[0];
  const item = result?.steps?.find(s => ["black", "chaos", "abyss"].includes(s.method));
  const acquiring = result
    ? Boolean(step?.circulatorRefinement || item || result.expectedCirculators?.chaos > 0 || result.expectedCirculators?.abyss > 0)
    : state.useCirculator && !locked && (state.useAdvanced || state.normalCirculatorCount > 0);
  const describe = acquiring ? optionText : goalText;
  const rows = state.targets.flatMap((target, line) => {
    if (!target.type) return [];
    const grade = displayGrade(target, line, state.useAdvanced);
    return [{
      line, grade,
      name: strategyTargetName(target), goal: describe({ ...target, grade }),
      accepted: target.locked && target.acceptedValue != null ? goalText({ ...target, minimum: target.acceptedValue })
        : target.locked && target.keepCurrent ? strategyTargetName(target) : "",
      locked: target.locked, recommended: false, interim: false,
    }];
  });
  const plan = (hint) => ({ rows, hint, acquiring });
  if (!result) return plan("남은 목표를 계산하고 있습니다.");
  if (result.complete) return plan(rows.some(r => r.accepted) ? "현재 수치를 유지하고 진행을 마쳤습니다." : "모든 목표를 달성했습니다.");
  if (result.placementRecommendation) {
    const order = result.placementRecommendation.recommendedTargets.filter(t => t.type).map(describe);
    return plan(`추천 배치로 변경한 뒤 진행하세요. ${order.join(" → ")}`);
  }

  if (!step) return plan("목표에 도달한 옵션을 잠그세요.");
  const choices = startingChoices(step, locked);
  const method = step.method === "advanced" ? "고급 재설정" : "명성치 재설정";
  const names = [];
  for (const row of rows) {
    if (row.locked) continue;
    const target = state.targets[row.line];
    const choice = choices.find(c => c.line === row.line || c.type === target.type);
    if (!choice) continue;
    // Economic guides may start with a future first-line option on a lower line.
    row.lowerFirst = Boolean(choice.values && row.line === 0);
    row.interim = Boolean(acquiring || choice.values?.[0] < target.minimum || row.lowerFirst);
    row.recommended = !row.interim;
    names.push(row.name);
  }
  if (acquiring) {
    const count = step.circulatorRefinement ? state.normalCirculatorCount : item?.maximumUses;
    return plan(acquisitionHint(rows, step, item, count));
  }
  if (rows.some(r => r.interim)) {
    for (const row of rows.filter(r => r.interim)) {
      row.afterAcquire = "목표 수치에 도달하면 잠그세요.";
    }
    const options = choices.map(({ type, values }) => {
      const continuous = values.length > 2 && values.every((v, i) => !i || v === values[i - 1] + 1);
      const minimum = continuous ? `${values[0]}~${values.at(-1)}` : values.join("·");
      return goalText({ type, minimum });
    });
    return plan(`${method} · ${options.join(", ")} 중 하나를 확보하세요.`);
  }
  const next = rows.filter(row => row.recommended);
  if (!next.length) return plan(`${method} · 목표에 도달한 옵션을 잠그세요.`);
  const action = next.length > 1
    ? `${names.join(", ")} 중 먼저 나온 옵션을 잠그세요.`
    : `${next[0].goal} 이상${rows.filter(row => !row.locked).length === 1
      ? "이면 완료입니다." : "이 나오면 잠그세요."}`;
  return plan(`${method} · ${action}`);
}

function stageAction(label, onClick, key) {
  const button = element("button", "chip", label);
  button.type = "button";
  button.dataset.key = `ability-board-${key}`;
  button.addEventListener("click", onClick);
  return button;
}

function appendStageRow(board, grade, row, stage) {
  const { editable, locked, priority, value, line, unit, name } = row;
  const done = stage.kind === "done";
  const tuning = ["chaos", "roll"].includes(stage.kind);
  const selected = stage.goalOnly && value !== null;
  const quick = editable && row.quickLock && (value === null || selected);
  const header = element(quick ? "button" : "div", "ability-lock-board__row");
  header.dataset.key = `ability-board-lock-${line}`;
  if (grade) header.dataset.grade = grade.id;
  const status = done ? "달성" : locked ? "잠금 중" : !editable ? "대기"
    : quick && selected ? "선택 취소" : row.simultaneous ? "동시 잠금"
    : quick ? "추천 잠금" : tuning ? "수치 변경" : value !== null ? "수치 수정"
    : row.optional ? "있으면 입력" : priority ? "우선 확보" : "수치 입력";
  const action = element("span", "ability-option__action", status);
  const text = element("strong", "ability-option", name);
  if (value !== null) {
    const target = !locked && value < row.minimum && (stage.finishing || tuning)
      ? ` → ${row.minimum}${unit}` : "";
    text.append(element("small", "", `${value}${unit}${target}`));
  } else if (!stage.acquiring && !done) {
    text.textContent = row.goal;
  }
  header.dataset.priority = String(Boolean(priority));
  if (locked) header.dataset.locked = "true";
  if (quick || locked) {
    const icon = element("span", "ability-option__lock");
    icon.setAttribute("aria-hidden", "true");
    action.append(icon);
  }
  header.append(element("span", "ability-option__grade", grade?.label ?? ""), text, action);
  board.append(header);
  if (!editable) return;
  if (quick) {
    header.type = "button";
    header.setAttribute("aria-pressed", String(Boolean(selected)));
    header.addEventListener("click", () => row.select(selected ? null : row.minimum));
    return;
  }
  appendValueChoices(board, row, !tuning && (stage.kind !== "reference" || row.canClear));
}

function appendValueChoices(board, row, canClear) {
  const { name, line, value, unit } = row;
  const panel = element("div", "ability-board-values");
  const options = element("div", "ability-board-values__options");
  options.setAttribute("role", "group");
  options.setAttribute("aria-label", `${name} 실제 수치`);
  panel.append(options);
  for (const v of [...row.values].sort((a, b) => b - a)) {
    const choice = stageAction(`${v}${unit}`, () => row.select(v), `value-${line}-${v}`);
    choice.setAttribute("aria-pressed", String(value === v));
    options.append(choice);
  }
  if (value !== null && canClear) {
    options.append(stageAction("입력 취소", () => row.select(null), `clear-${line}`));
  }
  board.append(panel);
}

function stagePlan(state, stage) {
  const rows = state.targets.map((target, line) => {
    const row = stage.rows.find(r => r.type === target.type);
    return { ...row, line, grade: displayGrade(target, line, state.useAdvanced), goal: goalText(target) };
  });
  return { rows, hint: stage.hint, acquiring: stage.acquiring };
}

export function strategyOrder(state, result, rows, acquiring, exhausted) {
  if (!result) return ["진행 순서를 계산하고 있습니다."];
  const order = [];
  if (exhausted) order.push(`${exhausted.name} 확보 후 서큘레이터 소진`);
  const locked = rows.filter(r => r.locked).map(r => r.accepted || r.goal);
  if (locked.length) order.push(`${locked.join(" · ")} 유지`);
  if (result.complete) return [...order, rows.some(r => r.accepted) ? "진행 완료" : "목표 달성"];
  const targets = result.placementRecommendation?.recommendedTargets ?? remainingAbilityTargets(state);
  if (result.placementRecommendation) {
    order.push(`추천 배치 적용 · ${targets.filter(t => t.type).map(strategyTargetName).join(" → ")}`);
  }
  const steps = result.steps ?? [];
  const item = steps.find(s => ["abyss", "chaos", "black"].includes(s.method));
  const single = steps[0]?.firstTargetLine;
  const tool = item?.method === "abyss" ? "심서큘" : "서큘레이터";
  const count = item ? item.maximumUses : state.normalCirculatorCount;
  const limit = Number.isFinite(count) ? ` 최대 ${count.toLocaleString("ko-KR")}개` : "";
  const tune = `필요 시 ${tool}${limit}로 수치 조정`;
  for (const step of steps) {
    if (!["honor", "advanced"].includes(step.method)) continue;
    const method = step.method === "advanced" ? "고급 재설정으로" : "명성치로";
    const groups = step.targetGroups ?? (Number.isInteger(step.firstTargetLine) ? [[step.firstTargetLine]] : []);
    for (const group of groups) {
      const acquire = acquiring && (single === undefined || single === group[0]);
      const names = group.map(i => acquire ? strategyTargetName(targets[i]) : goalText(targets[i]));
      const action = acquire ? "확보" : "맞추기";
      order.push(`${method} ${names.join(" · ")} ${action}${group.length > 1 ? " (순서 무관)" : ""}`);
      if (acquire && single !== undefined) order.push(tune, `${names[0]} 목표 달성 후 잠금`);
    }
    if (!groups.length) {
      const pending = rows.filter(r => !r.locked);
      const first = step === steps[0] ? pending.filter(r => r.recommended || r.interim) : [];
      if (first.length) {
        const choices = first.map(r => r.name).join(" · ");
        order.push(`${method} ${choices}${first.length > 1 ? " 중 하나" : ""} 우선 확보`);
      }
      const rest = pending.filter(r => first.length !== 1 || r !== first[0]);
      if (rest.length) {
        const goals = first.length === 1 ? rest.map(r => r.name).join(" · ") : "남은 목표";
        order.push(`${method} ${goals} ${acquiring && single === undefined ? "확보" : "맞추기"}`);
      }
    }
  }
  if (acquiring && single === undefined) order.push(tune);
  return order;
}

export function orderDetails(lines, stage) {
  const details = element("details", "compact-details ability-order-summary");
  details.dataset.detailsKey = "ability-order";
  const summary = element("summary", "", "전체 순서 요약");
  summary.dataset.key = "ability-order-summary";
  const list = element("ol");
  for (const line of lines) list.append(element("li", "", line));
  details.append(summary);
  if (stage?.acquisitionCosts) {
    const costs = element("div", "ability-order-costs");
    costs.setAttribute("aria-label", "두 줄 및 세 줄 확보 전략의 총비용 비교");
    for (const [n, amount] of [[2, stage.acquisitionCosts.two], [3, stage.acquisitionCosts.three]]) {
      const route = element("span", "", `${n}줄 확보`);
      route.dataset.recommended = String(n === stage.acquisitionLines);
      route.append(element("strong", "", formatMeso(amount)));
      costs.append(route);
    }
    details.append(costs);
  }
  details.append(list);
  return details;
}

export function remainingAbilityCost(state, result, stage, acquiredLine, acquiredValue = null) {
  if (stage?.kind === "done" || result?.complete) return 0;
  const honorPricePer5000 = result?.honorPricePer5000 ?? state.honorPriceMan * 10000;
  if (stage?.remainingVector) {
    return abilityVectorScore({
      honorPricePer5000,
      abyssPrice: result?.abyssPrice ?? state.abyssPriceEok * 100000000,
    }, stage.remainingVector);
  }
  if (!result) return null;
  if (Number.isInteger(acquiredLine)) {
    const step = result.steps[0];
    const refinement = step.circulatorRefinement;
    if (refinement && acquiredValue != null && step.firstTargetLine === acquiredLine) {
      const reached = acquiredValue >= state.targets[acquiredLine].minimum;
      return (refinement.remainingHonor + (reached ? 0 : refinement.fallbackHonor)) * honorPricePer5000 / 5000;
    }
    const saved = step.acquisitionSavings?.[acquiredLine];
    const honor = saved?.honor ?? step.circulatorRefinement?.acquisitionHonor;
    if (Number.isFinite(honor)) {
      return Math.max(0, result.expectedTotalMeso - honor * honorPricePer5000 / 5000 - (saved?.meso ?? 0));
    }
  }
  return result.expectedTotalMeso;
}

export function formatCirculatorCount(value) {
  if (!Number.isFinite(value)) return "도달 불가";
  return `${value.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}개`;
}

function formatStockChance(average, stock, chance = calculateAbilityChaosChanceWithin(average, stock)) {
  const percent = (chance * 100).toFixed(2);
  if (percent === "100.00" && average > 1) return "99.99% 초과";
  if (percent === "0.00" && chance > 0) return "0.01% 미만";
  return percent + "%";
}

export function remainingCirculators(state, result, stage, singleExhausted) {
  if (singleExhausted || result?.complete || stage?.kind === "done" || stage?.kind === "honor") return 0;
  if (!state.useAdvanced) {
    if (stage?.chaosAverage != null) return stage.chaosAverage;
    if (!result) return null;
    return result.steps?.[0]?.circulatorRefinement?.unlimitedAverage
      ?? result.steps?.find(step => step.method === "chaos")?.unlimitedAverage ?? 0;
  }
  const usage = stage?.remainingVector ? abilityVectorCirculators(stage.remainingVector) : result?.expectedCirculators;
  return usage ? usage.abyss ?? 0 : null;
}

export function abilityLockBoard({ title, job, state, result, onToggle, acquiredLine, acquiredValue = null, onAcquire, stage, onAccept, onUndoAccept, singleExhausted, onCirculatorEstimate }) {
  const { rows, hint, acquiring } = stage ? stagePlan(state, stage) : abilityLockPlan(state, result);
  const acquired = rows.find(row => row.interim && row.line === acquiredLine);
  const firstStep = result?.steps?.[0];
  const refinementLine = !stage && !state.useAdvanced && firstStep?.circulatorRefinement ? firstStep.firstTargetLine : null;
  const reached = acquired && acquired.line === refinementLine && acquiredValue != null && acquiredValue >= state.targets[acquired.line].minimum;
  const exhausted = singleExhausted && rows.find(row => row.line === acquiredLine);
  const rolled = exhausted ? new Map([[state.targets[exhausted.line].type, acquiredValue]]) : stage?.rolled;
  const board = element("section", "ability-lock-board");
  board.setAttribute("aria-label", title);
  const head = element("div", "ability-lock-board__head");
  const context = state.presetMode && job ? `${job} · ${state.presetMode === "hunt" ? "사냥용" : "보스용"}`
    : `${rows.filter(row => row.locked).length} / ${rows.length}줄 잠금`;
  head.append(element("h3", "ability-strategy-title", title), element("span", "", context));
  const remaining = remainingAbilityCost(state, result, stage, acquired?.line, acquiredValue);
  const count = reached ? 0 : remainingCirculators(state, result, stage, singleExhausted);
  board.append(head, abilityEstimates(state, remaining, count, onCirculatorEstimate));
  if (onUndoAccept || exhausted) {
    const nav = element("div", "ability-lock-board__stage");
    nav.append(element("strong", "", exhausted ? "남은 목표 달성" : "기존 수치 유지"),
      stageAction("이전 단계", onUndoAccept ?? (() => onAcquire(acquiredLine, false, acquiredValue)), "previous"));
    board.append(nav);
  }
  if (stage) {
    board.dataset.step = stage.kind;
    board.dataset.stepIndex = String(stage.index);
    const nav = element("div", "ability-lock-board__stage");
    nav.append(element("strong", "", `${stage.index + 1}단계 · ${stage.title}`));
    if (stage.previous) nav.append(stageAction("이전 단계", stage.previous, "previous"));
    board.append(nav);
  }
  for (const row of rows) {
    const { line, goal, locked, recommended, interim } = row;
    const grade = ABILITY_GRADES[row.grade];
    if (stage) {
      appendStageRow(board, grade, row, stage);
      continue;
    }
    const button = element("button", "ability-lock-board__row");
    button.type = "button";
    button.dataset.key = `ability-board-lock-${line}`;
    button.dataset.priority = String(recommended || interim);
    if (grade) button.dataset.grade = grade.id;
    // Acquiring the option type is not a guarantee that its value is complete.
    const pending = acquired?.line === line;
    const single = interim && line === refinementLine;
    if (interim) button.setAttribute("aria-expanded", String(pending));
    else button.setAttribute("aria-pressed", String(locked));
    button.disabled = !result && !locked;
    const status = row.accepted ? "수치 유지" : locked ? "잠금 중" : recommended ? "추천 잠금"
      : pending && reached ? "목표 달성" : pending ? "종류 확보" : interim ? "우선 확보" : "잠금";
    button.title = interim ? pending ? "확보 취소" : "목표 수치를 잠그지 않고 다음 단계 확인"
      : locked ? "잠금 해제" : "목표 수치를 달성한 줄만 잠그세요.";
    if (row.accepted) button.title = `원래 목표 ${goal} · 클릭하면 잠금을 해제합니다.`;
    const name = row.accepted || (acquiring ? row.name : pending ? `목표 ${goal}` : goal);
    const action = element("span", "ability-option__action", status);
    const icon = element("span", interim ? "ability-option__arrow" : "ability-option__lock");
    icon.setAttribute("aria-hidden", "true");
    action.append(icon);
    const gradeLabel = !state.useAdvanced && row.grade === "epic" && !interim && !row.accepted
      ? "에픽 이상" : grade?.label ?? "";
    const text = element("strong", "ability-option", name);
    const target = state.targets[line];
    const unit = single ? getAbilityOption(target.type)?.unit ?? "" : "";
    if (single && pending && acquiredValue != null) {
      const goalValue = reached ? "" : ` → ${target.minimum}${unit}`;
      text.append(element("small", "", `${acquiredValue}${unit}${goalValue}`));
    }
    button.append(element("span", "ability-option__grade", gradeLabel), text, action);
    button.addEventListener("click", () => interim ? onAcquire(pending ? null : line) : onToggle(line));
    board.append(button);
    if (single) {
      appendValueChoices(board, {
        line, name: row.name, unit, value: pending ? acquiredValue : null,
        values: getAbilityTargetValues(target.type, line, "black", row.grade),
        select: value => onAcquire(line, false, value),
      }, false);
    }
    if (pending) {
      const actions = element("div", "ability-lock-board__actions");
      if (firstStep?.circulatorRefinement) {
        if (!reached) actions.append(stageAction("서큘레이터 모두 사용", () => onAcquire(line, true, acquiredValue), "exhausted"));
      } else {
        actions.append(stageAction("확보 취소", () => onAcquire(null), "cancel"));
      }
      if (!single || acquiredValue == null || reached) {
        const finish = stageAction(`${acquiring ? "목표" : goal} 달성 · 잠금`, () => onToggle(line), `complete-${line}`);
        finish.title = "이 줄의 수치를 유지하고 남은 목표를 다시 계산합니다.";
        actions.append(finish);
      }
      board.append(actions);
    }
  }
  const next = element("div", "ability-lock-board__hint");
  next.setAttribute("role", "status");
  const guidance = reached ? `${acquired.name} 목표 수치에 도달했습니다. 이 줄을 잠그세요.` : acquired?.afterAcquire ?? hint;
  next.append(element("strong", "", result?.complete ? "완료" : "다음"), element("span", "", guidance));
  board.append(next);
  if (stage?.next || stage?.exhaust) {
    const actions = element("div", "ability-lock-board__actions");
    if (stage.exhaust) actions.append(stageAction("서큘레이터 모두 사용", stage.exhaust, "exhausted"));
    if (stage.next) actions.append(stageAction(stage.nextLabel ?? "다음 단계", stage.next, "next"));
    board.append(actions);
  }
  if (rolled && onAccept) {
    const kept = new Map();
    const names = [];
    for (const { line, name } of rows) {
      const t = state.targets[line];
      if (!rolled.has(t.type)) continue;
      const value = rolled.get(t.type);
      kept.set(line, value);
      if (value == null || value < t.minimum) {
        names.push(value == null ? name : goalText({ ...t, minimum: value }));
      }
    }
    const actions = element("div", "ability-lock-board__actions ability-lock-board__skip");
    actions.append(element("span", "", names.join(" · ") + " 유지"),
      stageAction("그대로 넘어가기", () => onAccept(kept, stage?.firstType), "skip"));
    board.append(actions);
  }
  board.append(orderDetails(stage?.order ?? strategyOrder(state, result, rows, acquiring, exhausted), stage));
  return board;
}

export function abilityEstimates(state, remaining, count, onCirculatorEstimate, stockChance, pending = "계산 중…") {
  const estimates = element("div", "ability-lock-board__estimates");
  estimates.setAttribute("aria-live", "polite");
  const cost = element("div", "ability-lock-board__cost");
  cost.append(element("span", "", "목표 완성까지 남은 평균 비용"),
    element("strong", "", Number.isFinite(remaining) ? formatMeso(remaining) : pending));
  estimates.append(cost);
  if (state.useCirculator) {
    const estimate = count == null ? pending : formatCirculatorCount(count);
    onCirculatorEstimate?.(estimate);
    const usage = element("div", "ability-lock-board__circulators");
    if (!state.useAdvanced) usage.title = "보유량 제한 없이 추천 단계의 목표 수치를 모두 맞출 때까지 필요한 평균 개수입니다.";
    usage.append(element("span", "", state.useAdvanced ? "예상 심서큘 필요량" : "예상 서큘레이터 필요량"),
      element("strong", "", estimate));
    estimates.append(usage);
    if (!state.useAdvanced && count > 0) {
      const chance = element("div", "ability-lock-board__chance");
      chance.title = "목표 옵션을 확보한 뒤 입력한 서큘레이터 보유량 안에 이번 단계의 목표 수치를 모두 맞출 확률입니다.";
      chance.append(element("span", "", "보유량 내 성공 확률"),
        element("strong", "", formatStockChance(count, state.normalCirculatorCount, stockChance)));
      estimates.append(chance);
    }
  }
  return estimates;
}
