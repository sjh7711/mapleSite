import { ABILITY_GRADES, getAbilityOption, getAbilityTargetValues, strategyTargetName } from "maple-core/ability";
import { abilityEstimates, abilityLockPlan, formatCirculatorCount, orderDetails, remainingCirculators } from "./ability-lock-board.js";
import { abilityPracticalGuide } from "./ability-practical-guide.js";
import { element, renderWithFocus } from "./calculator-ui.js";
import { chip } from "./ui.js";

const slots = [0, 1, 2];
const slotName = i => (i + 1) + "줄";
const formatSlots = mask => slots.filter(i => mask & (1 << i)).map(i => i + 1).join("·") + "번째 줄";
const action = (label, key, fn, disabled = false) => chip(label, false, fn, disabled, { key: "current-" + key });

function initialPlan(state, result) {
  const guide = result.steps[0]?.economicGuide;
  let stage;
  if (guide?.reference || guide?.practical) abilityPracticalGuide(guide, {}, s => { stage = s; });
  const hint = stage?.hint ?? abilityLockPlan(state, result).hint;
  return { action: "start", cost: result.expectedTotalMeso,
    count: remainingCirculators(state, result, stage, false), hint, order: stage?.order ?? [hint] };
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
  if (plan.action === "done") return { hint: "모든 목표를 달성했습니다.", order: ["목표 달성"] };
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

// This state belongs only to the open calculator, never to a job preset,
// the user's goal locks or the shared starting configuration.
export function actualLineBoard(state, options, result, session, close, onCount) {
  const board = element("section", "ability-lock-board ability-current");
  board.setAttribute("aria-label", "추천 진행 순서 · 실제 줄 입력");
  const { targets } = options;
  const baseline = initialPlan(state, result);
  const fixed = targets.slice(1).some(t => t.locked) || !options.swapLower;
  const empty = () => targets.map(t => t.locked ? { type: t.type, value: t.minimum } : null);
  session.lines ??= empty();
  const values = (t, i) => getAbilityTargetValues(t.type, i, state.useAdvanced ? "advanced" : "black", t.grade).reverse();
  function eligible(t, i) {
    if (!t.type) return false;
    if (fixed) return t === targets[i];
    if (!options.comparePlacements || targets[0].locked || !targets.every(g => g.type)) return i ? t !== targets[0] : t === targets[0];
    return i ? t !== targets[0] || targets.slice(1).some(g => g.grade === "legendary") : t.grade === "legendary";
  }
  let requestId = 0, plan, message;
  function calculate() {
    const id = ++requestId;
    plan = null;
    const missing = session.lines.findIndex(t => t && t.value == null);
    message = missing >= 0 ? slotName(missing) + " 수치를 선택하세요." : "";
    if (!message) {
      if (!session.lines.some((t, i) => t && !targets[i].locked)) plan = baseline;
      else {
        try {
          if (!session.worker) {
            session.worker = new Worker(new URL("../workers/ability-optimal.worker.js", import.meta.url),
              { type: "module", name: "ability-current-lines" });
            session.worker.onmessage = ({ data }) => {
              if (data.requestId !== requestId || !board.isConnected) return;
              plan = data.result;
              message = data.error;
              paint();
            };
            session.worker.onerror = () => {
              if (!board.isConnected) return;
              message = "계산을 불러오지 못했습니다. 다시 시도해 주세요.";
              session.worker.terminate();
              session.worker = null;
              paint();
            };
          }
          session.worker.postMessage({ requestId: id, lines: session.lines, options, baseline });
        } catch {
          message = "실제 줄 계산을 시작하지 못했습니다.";
        }
      }
    }
    paint();
  }
  function change(lines) {
    if (session.history.length >= 30) session.history.shift();
    session.history.push(session.lines);
    session.lines = lines;
    calculate();
  }
  function editor(i) {
    const lines = session.lines, line = lines[i], locked = targets[i].locked;
    const target = targets.find(t => t.type === line?.type);
    const row = element("div", "ability-lock-board__row ability-current__line");
    const next = !!(plan?.next & (1 << i)), keep = !!(plan?.keep & (1 << i));
    const status = locked ? "잠금 중" : plan?.action === "done" && line ? "달성" :
      keep ? "잠금 추천" : line && line.value == null ? "수치 선택" :
      next ? plan.action === "tune" ? "수치작" : "우선 확보" : line && plan && plan.action !== "tune" ? "재설정" : "";
    row.dataset.priority = String(keep || next);
    if (target) row.dataset.grade = target.grade;
    const select = element("select", "ability-current__select");
    select.dataset.key = "current-type-" + i;
    select.setAttribute("aria-label", slotName(i) + " 실제 유효옵");
    select.add(new Option("유효옵 없음", ""));
    for (const t of targets.filter(t => eligible(t, i))) {
      const other = lines.findIndex(l => l?.type === t.type);
      const move = other >= 0 && other !== i;
      const label = ABILITY_GRADES[t.grade].label + " · " + strategyTargetName(t);
      const option = new Option(label + (move ? " (" + slotName(other) + "에서 이동)" : ""), t.type);
      option.disabled = move && (targets[other].locked || (target && !eligible(target, other)));
      select.add(option);
    }
    select.disabled = locked || select.length === 1;
    select.value = line?.type ?? "";
    select.addEventListener("change", () => {
      const updated = lines.slice();
      const chosen = targets.find(t => t.type && t.type === select.value);
      const other = lines.findIndex(l => l?.type === select.value);
      if (other >= 0) {
        updated[other] = line;
        updated[i] = lines[other];
      } else {
        const choices = chosen && values(chosen, i);
        updated[i] = chosen ? { type: chosen.type, value: choices.length === 1 ? choices[0] : null } : null;
      }
      change(updated);
    });
    row.append(element("strong", "ability-option__grade", slotName(i)), select, element("span", "ability-option__action", status));
    if (target) {
      const group = element("div", "ability-board-values__options");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", slotName(i) + " " + strategyTargetName(target) + " 실제 수치");
      for (const value of locked ? [line.value] : values(target, i)) {
        const label = String(value) + (getAbilityOption(line.type).unit ?? "");
        group.append(chip(label, value === line.value, () => {
          if (value !== line.value) change(lines.map((t, k) => k === i ? { ...line, value } : t));
        }, locked, { key: "current-value-" + i + "-" + value }));
      }
      row.append(group);
    }
    return row;
  }
  function paint() {
    const head = element("div", "ability-lock-board__head");
    head.append(element("h3", "ability-strategy-title", "추천 진행 순서"), action("기본 안내", "guide", close));
    const tools = element("div", "ability-lock-board__stage");
    const undo = action("되돌리기", "undo", () => { session.lines = session.history.pop(); calculate(); }, !session.history.length);
    tools.append(element("strong", "", "실제 줄 입력"), undo, action("초기화", "clear", () => change(empty())));
    const guidance = element("div", "ability-lock-board__hint");
    guidance.setAttribute("role", "status");
    const advice = plan && instructions(plan, session.lines, targets, state.useAdvanced);
    guidance.append(element("strong", "", plan?.action === "done" ? "완료" : "다음"),
      element("span", "", message || advice?.hint || "남은 기댓값 계산 중…"));
    const estimates = message ? null : abilityEstimates(state, plan?.cost, plan?.count, null, plan?.stockChance);
    board.dataset.step = plan?.action ?? (message ? "input" : "loading");
    const note = element("span", "ability-current__help", "게임에 뜬 줄에 맞춰 유효옵과 수치만 선택하세요. 잡옵은 비워 두세요.");
    renderWithFocus(board, [head, estimates, tools, note, ...slots.map(editor), guidance, advice && orderDetails(advice.order)]);
  }
  session.worker = null;
  onCount(formatCirculatorCount(baseline.count));
  calculate();
  return board;
}
