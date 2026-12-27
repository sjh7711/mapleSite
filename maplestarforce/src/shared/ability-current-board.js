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
  const guide = result.steps?.[0]?.economicGuide;
  let stage;
  if (guide?.reference || guide?.practical) abilityPracticalGuide(guide, {}, s => { stage = s; });
  const initial = stage ?? abilityLockPlan(state, result);
  const types = initial.rows.filter(row => row.priority || row.interim || row.recommended)
    .map(row => row.type ?? state.targets[row.line].type);
  return { action: result.complete ? "done" : "start", cost: result.complete ? 0 : result.expectedTotalMeso,
    count: remainingCirculators(state, result, stage, false), hint: initial.hint, types,
    order: initial.order ?? strategyOrder(state, result, initial.rows, initial.acquiring, false),
    acquisitionCosts: stage?.acquisitionCosts, acquisitionLines: stage?.acquisitionLines };
}

function instructions(plan, lines, targets, advanced) {
  const reset = advanced ? "고급 재설정" : "명성치 재설정";
  const item = advanced ? "심서큘" : "서큘레이터";
  const names = (plan.types ?? []).map(type => strategyTargetName({ type })).join(" · ");
  if (plan.action === "start") {
    const again = lines.some((line, i) => line && !targets[i].locked);
    const hint = (again ? "추가 잠금 없이 진행하세요. " : "") + plan.hint;
    return { hint, order: plan.order };
  }
  if (plan.action === "done") return { hint: plan.hint ?? "모든 목표를 달성했습니다.", order: plan.order ?? ["목표 달성"] };
  const order = [];
  if (plan.keep) order.push(formatSlots(plan.keep) + " 잠금");
  if (plan.action === "tune") {
    const focus = slots.filter(i => plan.next & (1 << i)).map(i => strategyTargetName(lines[i])).join(" · ");
    order.push(item + "로 " + formatSlots(plan.next) + " " + focus + " 수치작");
    if (plan.route === "two") order.push("아랫줄을 잠그고 첫 줄 " + names + " 맞추기");
    else if (plan.finish) order.push(reset + "으로 " + formatSlots(plan.finish) + " 마무리");
  } else {
    const goal = plan.action === "acquire" ? " 띄우기" : " 맞추기";
    const choice = plan.types.length > 1 ? " 중 하나" : "";
    const where = plan.next ? formatSlots(plan.next) + "에 " : "";
    order.push(reset + "으로 " + where + (names || "남은 목표") + choice + goal);
    if (plan.route === "three" && !(plan.next & 1)) order.push("아랫줄 두 개를 잠그고 첫 줄 유효옵 띄우기");
    if (plan.count > 0) order.push("필요하면 " + item + "로 수치작");
  }
  return { hint: order.slice(0, 2).join(" → "), order };
}

// Keep picks in target order. Only the array sent to the planner is in game order.
export function positionChoices(options, index) {
  const { targets, swapLower, comparePlacements } = options;
  const target = targets[index];
  if (!target?.type) return [];
  if (target.locked || !swapLower || targets.slice(1).some(t => t.locked)) return [index];
  if (!comparePlacements || targets[0].locked || !targets.every(t => t.type)
      || !targets.slice(1).some(t => t.grade === "legendary")) return index === 0 ? [0] : [1, 2];
  return target.grade === "legendary" ? slots : [1, 2];
}

// A move into an occupied position is a swap only if both moves are legal.
// Never discard the displaced roll, or move a manually locked option.
export function changePosition(picks, choices, index, slot, onlyValue) {
  if (!choices[index].includes(slot)) return null;
  const next = picks.slice(), current = picks[index];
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

export function actualLineBoard({ title, state, options, result, session, job,
  onCirculatorEstimate, onAccept, onUndoAccept, onExhaust }) {
  const board = element("section", "ability-lock-board ability-current");
  board.setAttribute("aria-label", title);
  const { targets } = options;
  const baseline = initialPlan(session.accepted ? { ...state, targets } : state, result);
  const goalIndices = targets.map(t => state.targets.findIndex(goal => goal.type === t.type));
  const choices = targets.map((_, i) => positionChoices(options, i));
  const values = targets.map((t, i) => t.type
    ? getAbilityTargetValues(t.type, i, state.useAdvanced ? "advanced" : "black", t.grade).reverse() : []);
  const empty = () => targets.map((t, slot) => t.locked
    ? { slot, value: session.accepted?.[goalIndices[slot]]?.value ?? t.minimum } : null);
  session.picks ??= empty();
  let requestId = 0, plan, message, lines;
  function calculate() {
    const id = ++requestId;
    plan = null;
    message = "";
    lines = [null, null, null];
    for (const [index, pick] of session.picks.entries()) {
      if (!pick) continue;
      if (pick.slot == null || pick.value == null) {
        message = strategyTargetName(targets[index]) + (pick.slot == null ? " 옵션이 뜬 줄을 선택하세요." : " 수치를 선택하세요.");
        break;
      }
      lines[pick.slot] = { type: targets[index].type, value: pick.value };
    }
    if (!message) {
      if (!session.picks.some((pick, i) => pick && !targets[i].locked)) plan = baseline;
      else {
        try {
          if (!session.worker) {
            const worker = new Worker(new URL("../workers/ability-optimal.worker.js", import.meta.url),
              { type: "module", name: "ability-current-lines" });
            session.worker = worker;
            worker.onmessage = ({ data }) => {
              if (data.requestId !== requestId || !board.isConnected) return;
              plan = data.result;
              message = data.error;
              paint();
            };
            worker.onerror = () => {
              if (!board.isConnected) return;
              message = "계산을 불러오지 못했습니다. 다시 시도해 주세요.";
              worker.terminate();
              session.worker = null;
              paint();
            };
          }
          session.worker.postMessage({ requestId: id, lines, options, baseline });
        } catch {
          message = "현재 줄 계산을 시작하지 못했습니다.";
        }
      }
    }
    paint();
  }
  function change(picks) {
    if (!picks) return;
    if (session.history.length >= 30) session.history.shift();
    session.history.push(session.picks);
    session.picks = picks;
    calculate();
  }
  function editor(t, goal) {
    if (!t.type) return null;
    const i = goalIndices.indexOf(goal);
    t = targets[i];
    const pick = session.picks[i], name = strategyTargetName(t), unit = getAbilityOption(t.type).unit ?? "";
    const bit = pick?.slot != null ? 1 << pick.slot : 0;
    const keep = !!(plan?.keep & bit);
    const tune = plan?.action === "tune" && !!(plan.next & bit);
    const priority = !pick && plan?.action !== "tune" && plan?.types?.includes(t.type);
    const status = t.locked ? (t.acceptedValue != null || t.keepCurrent ? "수치 유지" : "잠금 중")
      : plan?.action === "done" ? "달성" : keep ? "잠금 추천" : tune ? "수치작"
      : priority ? "우선 확보" : pick?.slot == null && pick ? "줄 선택" : pick && pick.value == null ? "수치 선택"
      : pick && plan && plan.action !== "tune" ? "재설정" : "";
    const row = element("div", "ability-lock-board__row ability-current__line");
    row.dataset.priority = String(Boolean(!t.locked && plan?.action !== "done" && (keep || tune || priority)));
    row.dataset.grade = t.grade;
    const label = element("div", "ability-current__label");
    const single = values[i].length === 1;
    const suffix = single ? " +" + values[i][0] + unit : t.locked ? " " + pick.value + unit : "";
    label.append(element("strong", "ability-option", name + suffix));
    if (status) label.append(element("span", "ability-option__action", status));
    const buttons = element("div", "ability-current__slots");
    buttons.setAttribute("role", "group");
    buttons.setAttribute("aria-label", name + " 옵션이 뜬 줄");
    for (const slot of slots) {
      const pressed = pick?.slot === slot;
      const updated = changePosition(session.picks, choices, i, slot, single ? values[i][0] : null);
      const button = chip(slotName(slot), pressed, () => change(updated), t.locked || !updated,
        { key: "current-slot-" + goal + "-" + slot });
      button.setAttribute("aria-label", name + " " + (slot + 1) + "번째 줄");
      if (pressed && !t.locked) button.title = "다시 누르면 이 옵션의 입력을 지웁니다.";
      if (updated && !pressed && lines[slot]) button.title = strategyTargetName(lines[slot]) + " 옵션과 줄을 바꿉니다.";
      buttons.append(button);
    }
    row.append(element("span", "ability-option__grade", ABILITY_GRADES[t.grade].label), label, buttons);
    if (!single && !t.locked) {
      const group = element("div", "ability-board-values__options");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", name + " 실제 수치");
      for (const value of values[i]) {
        const pressed = value === pick?.value;
        const button = chip(String(value) + unit, pressed, () => {
          if (pressed && pick.slot != null) return;
          const slot = pick?.slot ?? (choices[i].length === 1 ? choices[i][0] : null);
          const next = session.picks.slice();
          next[i] = pressed ? null : { slot, value };
          change(next);
        }, false, { key: "current-value-" + goal + "-" + value });
        button.setAttribute("aria-label", name + " " + value + unit);
        group.append(button);
      }
      row.append(group);
    }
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
        if (!pick || targets[i].locked || !plan) continue;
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
    const head = element("div", "ability-lock-board__head");
    const context = state.presetMode && job ? job + (state.presetMode === "hunt" ? " · 사냥용" : " · 보스용") : "";
    head.append(element("h3", "ability-strategy-title", title), element("span", "", context));
    const tools = element("div", "ability-lock-board__stage");
    const undo = action("되돌리기", "undo", () => { session.picks = session.history.pop(); calculate(); }, !session.history.length);
    const clear = action("초기화", "clear", () => {
      change(empty());
      if (session.exhausted) onExhaust(false);
    }, !session.exhausted && !session.picks.some((pick, i) => pick && !targets[i].locked));
    tools.append(element("span", "ability-current__help", "뜬 줄과 수치를 선택하세요."), undo, clear);
    const guidance = element("div", "ability-lock-board__hint");
    guidance.setAttribute("role", "status");
    const advice = plan && instructions(plan, lines, targets, state.useAdvanced);
    guidance.append(element("strong", "", plan?.action === "done" ? "완료" : "다음"),
      element("span", "", message || advice?.hint || "남은 기댓값 계산 중…"));
    const estimates = abilityEstimates(state, plan?.cost, plan?.count, null, plan?.stockChance, message ? "—" : undefined);
    board.dataset.step = plan?.action ?? (message ? "input" : "loading");
    renderWithFocus(board, [head, estimates, !result.complete && tools, ...state.targets.map(editor), guidance,
      actions(), advice && orderDetails(advice.order, plan)]);
  }
  session.worker = null;
  onCirculatorEstimate?.(formatCirculatorCount(baseline.count));
  calculate();
  return board;
}
