import { ABILITY_GRADES, getAbilityOption, getAbilityTargetValues, strategyTargetName } from "maple-core/ability";
import { abilityEstimates, abilityLockPlan, formatCirculatorCount, orderDetails, remainingCirculators, strategyOrder } from "./ability-lock-board.js";
import { abilityPracticalGuide } from "./ability-practical-guide.js";
import { element, renderWithFocus } from "./calculator-ui.js";
import { chip } from "./ui.js";

const slots = [0, 1, 2];
const slotName = i => (i + 1) + "줄";
const formatSlots = mask => slots.filter(i => mask & (1 << i)).map(i => i + 1).join("·") + "번째 줄";
const action = (label, key, fn, disabled = false) => chip(label, false, fn, disabled, { key: "current-" + key });

function initialPlan(state, result) {
  if (result.currentPlan) return result.currentPlan;
  const guide = result.steps?.[0]?.economicGuide;
  let stage;
  if (guide?.reference || guide?.practical) abilityPracticalGuide(guide, {}, s => { stage = s; });
  const initial = stage ?? abilityLockPlan(state, result);
  const preferred = initial.rows.filter(row => row.priority || row.interim || row.recommended);
  const types = preferred.map(row => row.type ?? state.targets[row.line].type);
  // Economic guides start in the lower slots, even when the first target is a candidate.
  const next = guide ? 0b110 : preferred.reduce((mask, row) => mask | (1 << row.line), 0);
  return { action: result.complete ? "done" : "start", cost: result.complete ? 0 : result.expectedTotalMeso,
    count: remainingCirculators(state, result, stage, false), hint: initial.hint, types, next,
    order: initial.order ?? strategyOrder(state, result, initial.rows, initial.acquiring, false),
    acquisitionCosts: stage?.acquisitionCosts, acquisitionLines: stage?.acquisitionLines };
}

export function lowerLinesFirst(plan) {
  return plan.action !== "done" && Boolean(plan.next & 0b110) && !(plan.next & 1);
}

export function priorityHint(plan, targets, showSlots) {
  if (!plan.priorityType || plan.action !== "reset" || plan.types.length !== 2) return "";
  const describe = type => {
    const index = targets.findIndex(t => t.type === type);
    const target = targets[index];
    const maximum = getAbilityTargetValues(type, index, "advanced", target.grade).at(-1);
    const unit = getAbilityOption(type).unit ?? "";
    const atLeast = target.minimum < maximum ? " 이상" : "";
    const where = showSlots ? formatSlots(plan.positions[type]) + " " : "";
    return where + strategyTargetName(target) + " " + target.minimum + unit + atLeast;
  };
  const other = plan.types.find(type => type !== plan.priorityType);
  const alternative = describe(other);
  const particle = alternative.endsWith("%") ? "가" : alternative.endsWith("이상") ? "이" : "";
  return describe(plan.priorityType) + " 우선 확보 · " + alternative + particle + " 먼저 떠도 잠금";
}

function instructions(plan, lines, targets, advanced, confirmed, swapLower) {
  const reset = (plan.method ? plan.method === "advanced" : advanced) ? "고급 재설정" : "명성치 재설정";
  const item = advanced ? "심서큘" : "서큘레이터";
  const names = (plan.types ?? []).map(type => strategyTargetName({ type })).join(" · ");
  if (plan.action === "start") {
    const again = lines.some((line, i) => line && !targets[i].locked);
    const hint = (again ? "추가 잠금 없이 진행하세요. " : "") + plan.hint;
    return { hint, order: plan.order };
  }
  if (plan.action === "done") return { hint: plan.hint ?? "모든 목표를 달성했습니다.", order: plan.order ?? ["목표 달성"] };
  const order = [];
  // Interchangeable normal rolls are recorded by goal, not by observed game slot.
  const showSlots = advanced || !swapLower;
  const optionNames = mask => slots.filter(i => mask & (1 << i)).map(i => strategyTargetName(lines[i])).join(" · ");
  const release = plan.action === "tune" ? 0 : confirmed & ~plan.keep;
  if (release) order.push((showSlots ? formatSlots : optionNames)(release) + " 잠금 해제");
  if (plan.keep) {
    const pending = plan.keep & ~confirmed;
    const describe = showSlots ? formatSlots : optionNames;
    order.push(pending ? describe(pending) + " 잠금" : describe(plan.keep) + " 잠금 유지");
  }
  if (plan.action === "release") {
    order.push(reset + "으로 " + optionNames(plan.next) + " 교체 후 해당 입력 지우기");
  } else if (plan.action === "tune") {
    const focus = (showSlots ? formatSlots(plan.next) + " " : "") + optionNames(plan.next);
    order.push(focus + " 목표 수치까지 " + item + " 사용");
    if (plan.route === "two") order.push("아랫줄을 잠그고 첫 줄 " + names + " 맞추기");
    else if (plan.finish) order.push(reset + "으로 " + formatSlots(plan.finish) + " 마무리");
  } else {
    const goal = plan.action === "acquire" ? " 띄우기" : " 맞추기";
    const choice = plan.types.length > 1 ? " 중 하나" : "";
    const where = showSlots && plan.next ? formatSlots(plan.next) + "에 " : "";
    const separate = showSlots && plan.positions && plan.types.some(type => plan.positions[type] !== plan.next);
    const options = separate
      ? plan.types.map(type => formatSlots(plan.positions[type]) + " " + strategyTargetName({ type })).join(" 또는 ")
      : where + (names || "남은 목표");
    const priority = priorityHint(plan, targets, showSlots);
    order.push(priority ? reset + " · " + priority : reset + "으로 " + options + (separate ? "" : choice) + goal);
    if (plan.route === "three" && !(plan.next & 1)) order.push("아랫줄 두 개를 잠그고 첫 줄 유효옵 띄우기");
    if (plan.count > 0) order.push("필요하면 " + item + " 사용");
  }
  const hint = order.slice(0, release ? 3 : 2).join(" → ");
  const remaining = targets.filter(t => t.type && !plan.types.includes(t.type) &&
    !lines.some((l, i) => l?.type === t.type && ((plan.keep | plan.next) & (1 << i))));
  if (remaining.length) order.push("남은 " + remaining.map(t => strategyTargetName(t)).join(" · ") +
    "은 새로 뜬 수치를 입력한 뒤 다음 추천에 따라 맞추기");
  return { hint, order };
}

// Keep picks in target order. Only the array sent to the planner is in game order.
export function positionChoices(options, index) {
  const { targets, swapLower, comparePlacements } = options;
  const target = targets[index];
  if (!target?.type) return [];
  if (!options.useAdvanced || target.locked || !swapLower) return [index];
  if (targets.slice(1).some(t => t.locked)) {
    const free = slots.filter(i => !targets[i].locked);
    return comparePlacements && free.includes(0) && free.every(i => targets[i].type && targets[i].grade === "legendary")
      ? free : [index];
  }
  if (!comparePlacements || targets[0].locked || !targets.every(t => t.type)
      || !targets.slice(1).some(t => t.grade === "legendary")) return index === 0 ? [0] : [1, 2];
  return target.grade === "legendary" ? slots : [1, 2];
}

// Before a position is chosen, one useful free slot is enough. Once a slot
// is selected, judge only the hit at that position. Always allow undo and
// recording actual values on existing lines while using a circulator.
export function valueIsDiscarded(useful, available, pick, value, recording) {
  if (!useful || pick?.value === value || (recording && pick?.value != null)) return false;
  const slots = pick?.slot == null ? available : 1 << pick.slot;
  return !(useful[value] & slots);
}

// Suggested positions are display defaults, never rolls reported to the planner.
export function startingOrder(options, baseline) {
  if (!options.useAdvanced) return slots;
  if (baseline.initial ? !lowerLinesFirst(baseline) : baseline.action !== "start") return slots;
  const { targets } = options;
  const priority = slots.filter(i => targets[i].type && !targets[i].locked && baseline.types.includes(targets[i].type));
  if (priority.length !== 2) return slots;
  const first = slots.find(i => !priority.includes(i));
  const order = [first, ...priority];
  return order.every((goal, slot) => !targets[goal].type || positionChoices(options, goal).includes(slot))
    ? order : slots;
}

// Display in game order, while keeping the preset, input keys and solver indices stable.
export function boardOrder(picks, goalIndices, defaults = slots) {
  const order = [null, null, null];
  picks.forEach((pick, i) => {
    if (pick?.slot != null) order[pick.slot] = goalIndices[i];
  });
  const remaining = defaults.filter(goal => !order.includes(goal));
  for (const slot of slots) if (order[slot] == null && remaining.includes(defaults[slot])) order[slot] = defaults[slot];
  for (const goal of remaining) if (!order.includes(goal)) order[order.indexOf(null)] = goal;
  return order;
}

// A move into an occupied position is a swap only if both moves are legal.
// Never discard the displaced roll, or move a manually locked option.
export function changePosition(picks, choices, index, slot, onlyValue, confirmed = 0) {
  if (!choices[index].includes(slot)) return null;
  const next = picks.slice(), current = picks[index];
  if ((confirmed & (1 << slot)) || (current?.slot != null && (confirmed & (1 << current.slot)))) return null;
  if (current?.slot === slot) {
    next[index] = null;
  } else {
    const other = picks.findIndex(p => p?.slot === slot);
    if (other !== -1) {
      if (current?.slot == null || !choices[other].includes(current.slot)) return null;
      next[other] = { ...picks[other], slot: current.slot };
    }
    next[index] = { slot, value: current?.value ?? onlyValue ?? null };
  }
  return next;
}

// The two lock controls share one state transition. Persist the physical
// position and observed value without changing the requested threshold.
export function applyAbilityLock(goals, observations, index) {
  const targets = goals.map(t => ({ ...t }));
  const picks = targets.map((t, i) => observations?.[i] ?? (t.locked
    ? { slot: i, value: t.lockedValue ?? t.acceptedValue ?? t.minimum } : null));
  const target = targets[index];
  target.locked = !target.locked;
  if (target.locked) {
    const slot = picks[index]?.slot ?? index;
    const value = picks[index]?.value ?? target.minimum;
    if (picks.some((pick, i) => i !== index && pick?.slot === slot)) {
      const free = slots.find(i => !picks.some(p => p?.slot === i) &&
        (i !== 0 || target.grade === "legendary"));
      if (free == null) return { targets: goals, picks: observations };
      picks[index] = { slot: free, value };
    } else picks[index] = { slot, value };
  } else {
    delete target.lockedValue;
    delete target.acceptedValue;
    delete target.keepCurrent;
    picks[index] = null;
  }
  const order = boardOrder(picks, slots);
  // If the first goal was rolled below, a remaining legendary must take
  // the first slot. Never exchange an epic/unique goal into that slot.
  if (targets[order[0]].grade !== "legendary") {
    const first = order.findIndex(i => targets[i].grade === "legendary" && picks[i]?.slot == null);
    if (first < 0) return { targets: goals, picks: observations };
    [order[0], order[first]] = [order[first], order[0]];
  }
  for (const i of slots) if (targets[i].locked) targets[i].lockedValue = picks[i].value;
  return { targets: order.map(i => targets[i]), picks: order.map(i => picks[i]) };
}

export function actualLineBoard({ title, state, options, result, session, job,
  onToggleLock, onCirculatorEstimate, onAccept, onUndoAccept, onExhaust }) {
  const board = element("section", "ability-lock-board ability-current");
  board.setAttribute("aria-label", title);
  const { targets } = options;
  const baseline = initialPlan(session.accepted ? { ...state, targets } : state, result);
  const defaults = startingOrder({ ...options, targets: state.targets }, baseline);
  const goalIndices = targets.map((t, i) => t.type ? state.targets.findIndex(goal => goal.type === t.type) : i);
  const choices = targets.map((_, i) => positionChoices(options, i));
  const values = targets.map((t, i) => {
    if (!t.type) return [];
    const grades = i === 0 ? ["legendary"] : ["legendary", "unique", "epic"]
      .filter(g => g !== "legendary" || state.useAdvanced);
    if (state.useAdvanced) grades.splice(grades.indexOf(t.grade) + 1);
    return [...new Set(grades.flatMap(g => {
      const choices = getAbilityTargetValues(t.type, i, "advanced", g);
      return choices.some(v => v >= t.minimum) ? choices : [];
    }))].sort((a, b) => b - a);
  });
  const empty = () => targets.map((t, slot) => t.locked
    ? { slot, value: session.accepted?.[goalIndices[slot]]?.value ?? t.lockedValue ?? t.minimum } : null);
  session.picks ??= empty();
  session.lowerFirst ??= lowerLinesFirst(baseline);
  const hasNewRoll = (completeOnly = false) => session.picks.some((pick, i) =>
    pick && (!completeOnly || (pick.slot != null && pick.value != null)) && (!targets[i].locked ||
    pick.value !== (session.accepted?.[goalIndices[i]]?.value ?? targets[i].lockedValue ?? targets[i].minimum)));
  const fixed = targets.reduce((mask, t, i) => t.locked ? mask | (1 << i) : mask, 0);
  let requestId = 0, plan, message, lines, valueSlots, pending;
  function receive(result) {
    pending = false;
    valueSlots = result?.valueSlots;
    // A partial input needs choices for the known lines, but no estimate yet.
    plan = message ? null : result;
  }
  function calculate() {
    const id = ++requestId;
    plan = null;
    valueSlots = null;
    message = "";
    lines = [null, null, null];
    for (const [index, pick] of session.picks.entries()) {
      if (!pick) continue;
      if (pick.slot == null || pick.value == null) {
        message ||= strategyTargetName(targets[index]) + (pick.slot == null ? " 옵션이 뜬 줄을 선택하세요." : " 수치를 선택하세요.");
        continue;
      }
      lines[pick.slot] = { type: targets[index].type, value: pick.value };
    }
    pending = hasNewRoll(true);
    if (!pending) receive(baseline);
    else {
      try {
        if (!session.worker) {
          const worker = new Worker(new URL("../workers/ability-optimal.worker.js", import.meta.url),
            { type: "module", name: "ability-current-lines" });
          session.worker = worker;
          worker.onmessage = ({ data }) => {
            if (data.requestId !== requestId || !board.isConnected) return;
            if (data.error) message = data.error;
            receive(data.result);
            paint();
          };
          worker.onerror = () => {
            if (!board.isConnected) return;
            pending = false;
            message = "계산을 불러오지 못했습니다. 다시 시도해 주세요.";
            worker.terminate();
            session.worker = null;
            paint();
          };
        }
        session.worker.postMessage({ requestId: id, lines,
          options: { ...options, trackCirculatorValues: true }, baseline });
      } catch {
        pending = false;
        message = "현재 줄 계산을 시작하지 못했습니다.";
      }
    }
    paint();
  }
  function remember() {
    if (session.history.length >= 30) session.history.shift();
    session.history.push({ picks: session.picks, lowerFirst: session.lowerFirst, rolling: session.rolling });
  }
  function change(picks, rolling = session.rolling) {
    if (!picks) return;
    remember();
    session.rolling = rolling;
    session.picks = picks;
    calculate();
  }
  function editor(t, goal, waitForLower) {
    if (!t.type) return null;
    const i = goalIndices.indexOf(goal);
    t = targets[i];
    const pick = session.picks[i], name = strategyTargetName(t), unit = getAbilityOption(t.type).unit ?? "";
    const bit = pick?.slot != null ? 1 << pick.slot : 0;
    const confirmed = t.locked;
    const prelocked = t.locked && pick.value >= t.minimum;
    const canReroll = t.locked && (plan?.action === "tune" || session.rolling);
    const keep = !confirmed && plan?.action !== "done" && !!(plan?.keep & bit);
    const tune = plan?.action === "tune" && !!(plan.next & bit);
    const candidate = !pick && plan?.action !== "tune" && plan?.types?.includes(t.type);
    const priority = candidate && (!plan.priorityType || plan.priorityType === t.type);
    const grade = !i || pick?.value == null ? t.grade : [t.grade, "legendary", "unique", "epic"].find(g =>
      getAbilityTargetValues(t.type, i, "advanced", g).includes(pick.value)) ?? t.grade;
    const status = prelocked ? (t.acceptedValue != null || t.keepCurrent ? "수치 유지" : "")
      : plan?.action === "done" ? "달성" : keep ? "" : tune ? "서큘"
      : confirmed ? "" : priority ? "우선 확보" : candidate ? "뜨면 잠금" : pick?.slot == null && pick ? "줄 선택" : pick && pick.value == null ? "수치 선택"
      : pick && plan && plan.action !== "tune" ? "재설정" : "";
    const row = element("div", "ability-lock-board__row ability-current__line");
    row.dataset.priority = String(Boolean(!prelocked && plan?.action !== "done" && (tune || priority)));
    if (keep || confirmed) row.dataset.lock = confirmed ? "confirmed" : "recommended";
    row.dataset.grade = grade;
    const label = element("div", "ability-current__label");
    const single = values[i].length === 1 && (state.useAdvanced || t.locked);
    const suffix = single ? " +" + values[i][0] + unit : t.locked ? " " + pick.value + unit : "";
    label.append(element("strong", "ability-option", name + suffix));
    if (status) label.append(element("span", "ability-option__action", status));
    row.append(element("span", "ability-option__grade", ABILITY_GRADES[grade].label), label);
    let available = i === 0 && waitForLower ? 0 : 1 << i;
    if (state.useAdvanced) {
      const buttons = element("div", "ability-current__slots");
      buttons.setAttribute("role", "group");
      buttons.setAttribute("aria-label", name + " 옵션이 뜬 줄");
      available = 0;
      for (const slot of slots) {
        const pressed = pick?.slot === slot;
        const deferred = slot === 0 && waitForLower && choices[i].includes(slot);
        const updated = deferred ? null : changePosition(session.picks, choices, i, slot, single ? values[i][0] : null, fixed);
        if (updated) available |= 1 << slot;
        // A value can be entered before its slot. Check that combination
        // again, without blocking edits or swaps of already placed lines.
        const value = pick?.value ?? (single ? values[i][0] : null);
        const placing = updated && pick?.slot == null && value != null;
        const discard = placing && valueIsDiscarded(valueSlots?.[i], 1 << slot, null, value);
        const button = chip(slotName(slot), pressed, () => change(updated), t.locked || !updated || discard || (placing && pending),
          { key: "current-slot-" + goal + "-" + slot });
        button.setAttribute("aria-label", name + " " + (slot + 1) + "번째 줄");
        if (deferred) button.title = "2·3번째 줄을 먼저 확보하세요.";
        if (discard) button.title = "이 줄에서 해당 수치가 뜨면 다시 뽑으세요.";
        if (pressed && !button.disabled) button.title = "다시 누르면 이 옵션의 입력을 지웁니다.";
        if (updated && !pressed && lines[slot]) button.title = strategyTargetName(lines[slot]) + " 옵션과 줄을 바꿉니다.";
        buttons.append(button);
      }
      row.append(buttons);
    }
    const bottom = element("div", "ability-current__bottom");
    if (!single && (!t.locked || canReroll)) {
      const group = element("div", "ability-board-values__options");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", name + " 실제 수치");
      const recording = plan?.action === "tune" || session.rolling || session.exhausted;
      for (const value of values[i]) {
        const pressed = value === pick?.value;
        const discard = valueIsDiscarded(valueSlots?.[i], available, pick, value, recording);
        const button = chip(String(value) + unit, pressed, () => {
          if ((t.locked || state.useAdvanced) && pressed && pick.slot != null) return;
          const slot = pick?.slot ?? (choices[i].length === 1 ? choices[i][0] : null);
          const next = session.picks.slice();
          next[i] = pressed ? null : { slot, value };
          change(next, session.rolling || plan?.action === "tune");
        }, (!pick && !available) || discard || (pending && !pressed), { key: "current-value-" + goal + "-" + value });
        if (discard && available) button.title = "지금은 이 수치가 뜨면 다시 뽑으세요.";
        button.setAttribute("aria-label", name + " " + value + unit);
        if (!state.useAdvanced && !t.locked && pressed && !button.disabled) button.title = "다시 누르면 이 옵션의 입력을 지웁니다.";
        group.append(button);
      }
      bottom.append(group);
    }
    if (keep || confirmed) {
      const lock = chip(confirmed ? "잠금" : "잠금 추천", confirmed, () => {
        onToggleLock(goal);
      }, false, { key: "current-lock-" + goal });
      lock.classList.add("ability-current__lock");
      const position = state.useAdvanced ? (pick.slot + 1) + "번째 줄 " : "";
      lock.setAttribute("aria-label", name + " " + position + (confirmed ? "잠금 해제" : "잠금 추천"));
      lock.title = confirmed ? "이 줄의 입력 잠금을 해제합니다." : "게임에서 잠근 뒤 누르면 이 줄과 수치를 고정합니다.";
      const icon = element("span", "ability-option__lock");
      icon.setAttribute("aria-hidden", "true");
      lock.prepend(icon);
      bottom.append(lock);
    }
    if (bottom.children.length) row.append(bottom);
    return row;
  }
  function actions() {
    const bar = element("div", "ability-lock-board__actions");
    if (onUndoAccept) bar.append(action("유지 취소", "unskip", onUndoAccept));
    if (session.exhausted) {
      bar.append(action("소진 취소", "restore", () => onExhaust(false)));
      const kept = new Map();
      const names = [];
      for (const [i, pick] of session.picks.entries()) {
        if (!pick || (targets[i].locked && pick.value >= targets[i].minimum) || !plan) continue;
        kept.set(i, pick.value);
        if (pick.value < targets[i].minimum) names.push(strategyTargetName(targets[i]) + " " + pick.value + (getAbilityOption(targets[i].type).unit ?? ""));
      }
      if (names.length) {
        bar.classList.add("ability-lock-board__skip");
        bar.append(element("span", "", names.join(" · ") + " 유지"),
          action("그대로 넘어가기", "skip", () => onAccept(kept)));
      }
    } else if (!state.useAdvanced && plan?.action === "tune" && options.chaosCount > 0) {
      bar.append(action("서큘레이터 모두 사용", "exhausted", () => onExhaust(true)));
    }
    return bar.children.length ? bar : null;
  }
  function paint() {
    if (plan) {
      session.lowerFirst = lowerLinesFirst(plan);
    }
    // Keep the last recommendation through partial inputs. Existing rolls stay editable.
    const waitForLower = (session.lowerFirst || (!plan && !message)) && !session.picks.some(p => p?.slot === 0);
    const head = element("div", "ability-lock-board__head");
    const context = state.presetMode && job ? job + (state.presetMode === "hunt" ? " · 사냥용" : " · 보스용") : "";
    head.append(element("h3", "ability-strategy-title", title), element("span", "", context));
    const tools = element("div", "ability-lock-board__stage");
    const undo = action("되돌리기", "undo", () => {
      Object.assign(session, session.history.pop());
      calculate();
    }, !session.history.length);
    const clear = action("초기화", "clear", () => {
      change(empty(), false);
      if (session.exhausted) onExhaust(false);
    }, !session.exhausted && !hasNewRoll());
    tools.append(element("span", "ability-current__help", state.useAdvanced ? "뜬 줄과 수치를 선택하세요." : "뜬 옵션의 수치를 선택하세요."), undo, clear);
    const guidance = element("div", "ability-lock-board__hint");
    guidance.setAttribute("role", "status");
    const advice = plan && instructions(plan, lines, targets, state.useAdvanced, fixed, options.swapLower);
    guidance.append(element("strong", "", plan?.action === "done" ? "완료" : "다음"),
      element("span", "", message || advice?.hint || "남은 기댓값 계산 중…"));
    const estimates = abilityEstimates(state, plan?.cost, plan?.count, null, plan?.stockChance, message ? "—" : undefined);
    board.dataset.step = plan?.action ?? (message ? "input" : "loading");
    const lastSlot = Math.max(...session.picks.map(pick => pick?.slot ?? -1));
    const showLowerPair = baseline.types.length === 2 && !state.targets[defaults[0]].type;
    const rows = boardOrder(session.picks, goalIndices, defaults).map((goal, slot) => {
      const row = editor(state.targets[goal], goal, waitForLower);
      if (row || !state.useAdvanced || (slot >= lastSlot && !showLowerPair)) return row;
      // A partial target list still needs a space before an observed 2nd or 3rd line.
      return element("div", "ability-current__help", slotName(slot) + " · 미입력");
    });
    renderWithFocus(board, [head, estimates, !result.complete && tools, ...rows, guidance,
      actions(), advice && orderDetails(advice.order, plan)]);
  }
  session.worker = null;
  onCirculatorEstimate?.(formatCirculatorCount(baseline.count));
  calculate();
  return board;
}
