import { abilityPairContinuation, chooseAbilityEconomicAction, getAbilityChaosStageUnlimitedAverage } from "maple-core/ability";

// Slots follow the in-game placement. The board keeps the user's goal order.
export function abilityPracticalGuide(guide, progress, onStage) {
  const method = guide.method === "advanced" ? "고급 재설정" : "명성치 재설정";
  const item = guide.itemMethod === "abyss" ? "심서큘" : "서큘레이터";
  const legendary = guide.targets.every(t => t.grade === "legendary") ? "레전 " : "";
  const lowerFirst = guide.acquisitionLines === 2;
  // Normal resets have one placement. Each roll replaces all focused values,
  // including any that already met their minimum on the previous roll.
  const normalPair = guide.method === "honor" && guide.practical ? guide.pairs[0] : null;
  const focus = normalPair?.practical.focusMask;
  const chaosAverage = focus ? getAbilityChaosStageUnlimitedAverage(normalPair.full.states, focus) : null;
  const bits = (mask) => [0, 1, 2].filter((i) => mask & (1 << i));
  const goalIndex = (target) => guide.targets.findIndex((g) => g.type === target.type);
  const unit = (i) => guide.units[i];
  const histories = progress.histories ??= [{ kind: "lower", locked: 0, slots: Array.from({ length: 3 }, () => ({ goal: -1, value: null })) }];
  let index = progress.index ?? 0, nextState, stage;
  const frame = () => histories[index];
  function invalidate() { histories.splice(index + 1); paint(); }
  function move(state) { histories.splice(index + 1); histories.push(state); index++; paint(); }
  function back() { if (index) { index--; paint(); } }
  function advance() {
    if (index < histories.length - 1) { index++; paint(); }
    else if (nextState) move(nextState);
  }
  function slotFor(goal, state = frame()) { return state.slots.find((s) => s.goal === goal); }
  function pairFor(state = frame()) { return guide.pairs.find((p) => p.pairMask === state.pairMask); }
  function completed(pair, state = frame()) {
    return pair.targets.reduce((mask, t, i) => {
      const slot = state.slots.findIndex((s) => s.goal === goalIndex(t) && s.value !== null && s.value >= t.minimum);
      return slot >= 0 && (i === 0 ? slot === 0 : slot > 0) ? mask | (1 << i) : mask;
    }, 0);
  }
  function globalMask(pair, mask) { return bits(mask).reduce((m, i) => m | (1 << goalIndex(pair.targets[i])), 0); }
  function toFinish(state, pair) {
    const mask = completed(pair, state), keep = pair.keepMasks[mask];
    // Only offer to keep a real result at the handoff from circulators.
    const fromRoll = ["chaos", "roll", "reference"].includes(state.kind);
    const rolled = fromRoll ? state.slots.filter(s => s.goal >= 0 && s.value != null).map(s => ({ ...s })) : [];
    const canKeep = rolled.some(s => s.value < guide.targets[s.goal].minimum);
    if (state.slots[0].goal !== goalIndex(pair.targets[0])) {
      state.slots[0] = { goal: goalIndex(pair.targets[0]), value: null };
    }
    // A completed option the policy drops cannot trigger another lock later.
    pair.targets.forEach((target, i) => {
      if ((mask & ~keep) & (1 << i)) slotFor(goalIndex(target), state).value = null;
    });
    return { ...state, kind: mask === 7 ? "done" : "honor", initialMask: mask, kept: keep,
      locked: globalMask(pair, keep), rolled: canKeep ? rolled : null };
  }
  function afterPair(state, pair) {
    if (guide.reference) return { ...state, kind: "reference", remaining: pair.count };
    const both = pair.targets.slice(1).every((t) => slotFor(goalIndex(t), state)?.value >= t.minimum);
    if (!pair.count || completed(pair, state) === 7 || (pair.practical.mode === "lower" && both)) return toFinish(state, pair);
    const first = state.slots[0];
    const firstGoal = goalIndex(pair.targets[0]);
    const firstAvailable = first.goal === firstGoal && first.value !== null;
    state.slots[0] = { goal: firstGoal, value: firstAvailable ? first.value : null };
    return { ...state, firstAvailable, kind: pair.practical.mode === "all" && !firstAvailable ? "first" : pair.mixed ? "chaos" : "roll" };
  }
  function lowerResult(state, rule) {
    const found = state.slots.slice(1).reduce((m, s) => s.goal >= 0 && s.value !== null ? m | (1 << s.goal) : m, 0);
    const decision = rule.decisions.find((d) => d.found === found && Object.entries(d.values).every(([i, value]) => slotFor(Number(i), state)?.value === value));
    if (!decision || decision.keep === rule.mask) return null;
    const result = structuredClone(state);
    result.locked = decision.keep;
    if (bits(decision.keep).length !== 2) {
      result.slots = result.slots.map(s => decision.keep & (1 << s.goal) ? s : { goal: -1, value: null });
      return result;
    }
    result.pairMask = decision.keep;
    const pair = pairFor(result), firstGoal = goalIndex(pair.targets[0]);
    if (result.slots[0].goal !== firstGoal) result.slots[0] = { goal: firstGoal, value: null };
    return afterPair(result, pair);
  }
  // Values are keyed by goal, not by the order in which the two options appeared.
  function selectValue(i, value) {
    const f = frame();
    if (f.kind === "honor") f.rolled = null;
    let slot = slotFor(i);
    if (f.kind === "lower") {
      slot ??= f.slots.slice(1).find(s => s.goal < 0);
      if (!slot) return;
      slot.goal = value === null ? -1 : i;
    }
    if (f.kind === "reference" && slot.value != null && value != null && slot.value !== value) f.tuned = true;
    slot.value = value;
    invalidate();
  }
  function lowerStep() {
    const f = frame();
    const lockedGoal = bits(f.locked)[0];
    const rule = f.locked ? guide.one.find(s => s.targetIndex === lockedGoal && s.value === slotFor(lockedGoal)?.value) : guide.start;
    const selected = f.slots.slice(1).filter(s => s.goal >= 0 && !(f.locked & (1 << s.goal)));
    const selectedMask = selected.reduce((mask, slot) => mask | (1 << slot.goal), f.locked);
    // With no value rerolls, a click means the target was met. Only show
    // a second option when this exact pair can be kept on the same roll.
    const canLock = mask => rule.decisions.some(d => d.found === mask && d.keep === mask &&
      Object.entries(d.values).every(([i, value]) => value === guide.targets[i].minimum));
    for (const [i, row] of stage.rows.entries()) {
      if (row.locked) continue;
      const bit = 1 << i;
      if (stage.goalOnly) {
        row.editable = canLock(selectedMask | bit);
        row.quickLock = row.editable;
        row.simultaneous = row.editable && selected.length > 0 && row.value === null;
        row.priority = row.editable && !row.simultaneous;
        if (row.value !== null && selected.length > 1 && !canLock(selectedMask & ~bit)) {
          // Cancelling the prerequisite also clears its dependent selection.
          row.select = () => {
            for (const slot of selected) { slot.goal = -1; slot.value = null; }
            invalidate();
          };
        }
        continue;
      }
      const possible = rule.decisions.filter(d => d.keep & bit);
      row.editable = possible.length > 0 && (Boolean(slotFor(i)) || f.slots.slice(1).some(s => s.goal < 0));
      const accepted = possible.filter(d => (d.found & ~rule.mask) === bit);
      const values = [...new Set(accepted.map(d => d.values[i]))].sort((a, b) => a - b);
      if (!values.length) continue;
      row.priority = row.editable;
      row.quickLock = !stage.acquiring && values.length === 1 && values[0] === row.minimum && i !== 0;
    }
    nextState = lowerResult(f, rule);
    const goalName = row => `${row.name} ${row.minimum}${row.unit}`;
    const names = stage.rows.filter(r => r.priority).map(r => stage.goalOnly ? goalName(r) : r.name);
    const choices = names.join(", ");
    if (guide.reference) {
      stage.title = f.locked ? "유효옵 한 줄 더 띄우기" : guide.acquisitionLines
        ? `${lowerFirst ? "두" : "세"} 줄 확보 후 ${item} 사용` : "유효옵 한 줄 띄우기";
      const where = f.locked ? "잠그지 않은 아랫줄" : "2·3번째 줄";
      const options = names.length > 1 ? `${choices} 중 하나가` : `${choices} 옵션이`;
      stage.hint = `${where}에 ${legendary}${options} 뜨면 해당 수치를 선택하세요.`;
    } else {
      stage.title = f.locked ? "남은 옵션 확보" : "옵션 확보";
      stage.hint = stage.goalOnly
        ? `${method} · ${choices}${names.length > 1 ? " 중 먼저 뜬 옵션" : " 이상"}을 잠그세요.`
        : names.length === 1
        ? `${method} · ${choices} 옵션이 나오면 ${stage.rows.some(row => row.quickLock) ? "잠그세요." : "수치를 선택하세요."}`
        : `${method} · ${choices} 중 먼저 나온 옵션을 선택하세요.`;
    }
    if (nextState) {
      for (const [i, row] of stage.rows.entries()) row.priority = Boolean(nextState.locked & ~f.locked & (1 << i));
      const kept = bits(nextState.locked).map(i => guide.names[i]).join(" + ");
      const adjusting = ["roll", "chaos"].includes(nextState.kind) || (lowerFirst && nextState.kind === "reference");
      stage.hint = adjusting ? "옵션을 확보했습니다. 다음 단계에서 수치를 맞추세요."
        : kept ? `${kept} 잠금 후 다음 단계로 진행하세요.` : "다음 단계에서 목표 수치를 맞추세요.";
      const extra = stage.rows.find(row => row.simultaneous);
      if (extra) stage.hint = `${goalName(extra)}도 같이 떴다면 함께 선택하세요. 아니면 그대로 다음 단계로 진행하세요.`;
      stage.nextLabel = adjusting || !kept ? "다음 단계" : "잠금 후 다음";
    } else if (selected.length) {
      stage.hint = "이 수치는 잠금 조건에 맞지 않습니다. 다시 재설정하세요.";
    }
  }
  function firstStep(pair) {
    const f = frame(), i = goalIndex(pair.targets[0]);
    stage.title = "남은 종류 확보";
    stage.rows[i].priority = stage.rows[i].editable = true;
    stage.hint = `두 옵션을 잠그고 ${method}하세요. ${guide.names[i]} 옵션이 나오면 수치를 선택하세요.`;
    if (f.slots[0].value !== null) {
      const state = structuredClone(f);
      nextState = completed(pair, state) === 7 ? toFinish(state, pair) : { ...state, kind: pair.mixed ? "chaos" : "roll", firstAvailable: true };
      stage.hint = "세 옵션을 확보했습니다. 다음 단계로 진행하세요.";
    }
  }
  function tuneValues(pair, focus) {
    const f = frame();
    const needed = globalMask(pair, focus & ~completed(pair));
    for (const [i, row] of stage.rows.entries()) {
      row.locked = false;
      row.editable = Boolean(slotFor(i)) && (slotFor(i) !== f.slots[0] || f.firstAvailable);
      row.priority = row.editable && Boolean(needed & (1 << i));
    }
    stage.hint = nextState ? "중단 조건을 충족했습니다. 사용을 멈추고 다음 단계로 진행하세요."
      : `${item} 사용 후 바뀐 수치를 선택하세요. 모두 사용하면 남은 목표로 넘어갑니다.`;
  }
  function chaosStep(pair) {
    const f = frame(), focus = pair.practical.focusMask;
    const model = f.firstAvailable ? pair.full : Object.values(pair.models)[0];
    const remaining = pair.chaosCount;
    const bands = model.chaos.actionBands;
    const band = bands.findLast((b) => b.remaining <= remaining);
    const stopMasks = [...new Set(model.states.filter((s, i) => band.actions[i] === "black").map((s) => s.mask))];
    const mask = completed(pair);
    stage.title = "서큘레이터로 수치 맞추기";
    const finishChaos = () => {
      const state = structuredClone(f);
      return (mask & focus) === focus || !pair.blackCount ? toFinish(state, pair) : { ...state, kind: "roll" };
    };
    stage.exhaust = () => move(finishChaos());
    if (stopMasks.includes(mask)) nextState = finishChaos();
    tuneValues(pair, focus);
  }
  function rollStep(pair) {
    const f = frame();
    stage.title = `${item}로 수치 맞추기`;
    const focus = pair.practical.focusMask;
    stage.exhaust = () => move(toFinish(structuredClone(f), pair));
    if ((completed(pair) & focus) === focus) nextState = toFinish(structuredClone(f), pair);
    tuneValues(pair, focus);
  }
  function honorStep(pair) {
    const f = frame(), mask = completed(pair);
    const rule = pair.continuations[f.initialMask].lockRules.find(r => r.lockedMask === f.kept);
    stage.title = "남은 목표 달성";
    if (f.rolled) {
      stage.rolled = new Map(f.rolled.map(s => [guide.targets[s.goal].type, s.value]));
      stage.firstType = pair.targets[0].type;
    }
    const outcomes = rule?.outcomes ?? [];
    const accepted = outcomes.filter(r => r.keepMask !== f.kept);
    const minimums = accepted.filter(r => !accepted.some(other => other.completedMask !== r.completedMask &&
      (other.completedMask & r.completedMask) === other.completedMask));
    for (const r of minimums) {
      for (const i of bits(r.completedMask & ~f.kept)) {
        const row = stage.rows[goalIndex(pair.targets[i])];
        row.priority = true;
        row.quickLock = (r.completedMask & ~f.kept) === (1 << i);
      }
    }
    for (const row of stage.rows) row.editable = !row.locked;
    const names = stage.rows.filter(r => r.priority).map(r => r.name);
    stage.hint = names.length === 1 ? `${method} · ${names[0]} 목표에 도달하면 잠그세요.`
      : `${method} · ${names.join(", ")} 중 목표에 도달한 옵션을 선택하세요.`;
    const matched = outcomes.find(r => r.completedMask === (mask | f.kept));
    if (mask === 7) {
      stage.rows.forEach(row => { row.priority = false; });
      nextState = toFinish(structuredClone(f), pair);
      stage.hint = "세 목표가 완성되었습니다.";
      stage.nextLabel = "목표 달성";
    } else if (matched && matched.keepMask !== f.kept) {
      nextState = { ...structuredClone(f), kept: matched.keepMask, locked: globalMask(pair, matched.keepMask) };
      for (const [i, row] of stage.rows.entries()) row.priority = Boolean(nextState.locked & ~f.locked & (1 << i));
      for (const s of nextState.slots) if (!(nextState.locked & (1 << s.goal))) s.value = null;
      stage.hint = `${bits(matched.keepMask).map(i => pair.names[i]).join(" + ")} 잠금 후 다음 단계로 진행하세요.`;
      stage.nextLabel = "잠금 후 다음";
    }
  }

  function referenceStep(pair) {
    const f = frame(), first = stage.rows[goalIndex(pair.targets[0])];
    const values = pair.targets.map(t => slotFor(goalIndex(t)).value);
    const lowerOnly = lowerFirst && values[0] === null;
    if (!lowerFirst && values[0] === null) {
      first.priority = first.editable = true;
      stage.title = "첫 줄 유효옵 띄우기";
      stage.hint = `두 줄을 잠그고 ${method}을 돌리세요. 첫 줄에 ${first.name} 옵션이 뜨면 수치를 선택하세요.`;
      return;
    }
    // A naturally rolled first target can be entered, but no off-target
    // option (or placeholder) is ever saved to the player's progress.
    const choice = chooseAbilityEconomicAction(pair, lowerOnly ? null : first.type, values, f.remaining);
    if (lowerFirst) {
      first.optional = lowerOnly;
      first.canClear = !lowerOnly;
    }
    stage.firstAction = choice.action;
    for (const row of stage.rows) {
      row.editable = true;
      row.locked = false;
    }
    if (choice.action === "direct") {
      stage.title = choice.mask === 7 ? "목표 완성" : `${method}으로 마무리`;
      stage.hint = choice.mask === 7 ? "세 목표를 완성했습니다." : `남은 목표는 ${method}으로 맞추세요.`;
      nextState = toFinish(structuredClone(f), pair);
      if (lowerOnly && nextState.kept === 6) {
        stage.hint = `아랫줄 두 개를 잠그고 첫 줄 ${first.name} ${first.minimum}${first.unit}까지 고급 재설정을 돌리세요.`;
        stage.nextLabel = "잠금 후 다음";
      }
    } else {
      stage.title = lowerOnly ? `아랫줄 두 개를 맞추기 위해 ${item} 사용` : `${item} 사용`;
      const needed = globalMask(pair, (lowerOnly ? 6 : 7) & ~choice.mask);
      stage.rows.forEach((row, i) => { row.priority = Boolean(needed & (1 << i)); });
      stage.exhaust = () => move(toFinish(structuredClone(f), pair));
      stage.hint = lowerOnly
        ? `${item}로 아랫줄 두 개를 맞추세요. 첫 줄에 ${first.name} 옵션도 떴다면 수치를 선택하세요.`
        : `${item} 사용 후 바뀐 수치만 선택하세요.`;
    }
  }

  // Keep the chosen path when the cost worker switches to the remaining goals.
  // Before a pair is known, several options may be equally good first picks.
  function orderSummary() {
    const f = frame();
    const path = histories.slice(0, index + 1);
    const pair = pairFor() ?? (nextState && pairFor(nextState)) ?? (guide.pairs.length === 1 ? guide.pairs[0] : null);
    const first = path.find(s => s.kind === "lower" && s.locked)?.locked;
    const priority = stage.rows.flatMap((r, i) => r.priority ? [i] : []);
    const choices = first ? bits(first) : priority;
    const second = pair && choices.length === 1 ? bits(pair.pairMask & ~(1 << choices[0])) : first ? priority : [];
    const names = indices => indices.map(i => guide.names[i]).join(" · ");
    const reset = guide.method === "advanced" ? "고급 재설정으로" : "명성치로";
    const order = [];
    const together = !first && (f.pairMask || nextState?.pairMask);
    if (guide.reference) {
      if (together) {
        order.push(`2·3번째 줄에 ${legendary}${names(bits(pair.pairMask))} 동시 획득`);
      } else {
        const option = indices => indices.length > 1 ? `${names(indices)} 중 하나` : names(indices) || "유효옵";
        order.push(`${reset} 2·3번째 줄에 ${legendary}${option(choices)} 띄우기`);
        order.push(`뜬 줄 잠그고 다른 아랫줄에 ${legendary}${option(second)} 띄우기`);
      }
    } else if (together) {
      order.push(`${reset} ${names(bits(pair.pairMask))} 함께 확보`);
    } else {
      const start = choices.length > 1 ? `${names(choices)} 중 먼저 나온 옵션` : names(choices);
      order.push(`${reset} ${start || "추천 옵션"} 확보`);
      order.push(second.length === 1 ? `${names(second)} 추가 확보` : "남은 추천 옵션 중 하나 추가 확보");
    }
    const last = pair?.names[0];
    const done = f.kind === "done" || nextState?.kind === "done";
    const tuning = path.some(s => ["chaos", "roll", "reference"].includes(s.kind)) ||
      (stage.acquiring && !["honor", "done"].includes(nextState?.kind));
    const finish = path.find(s => s.kind === "honor") ?? (nextState?.kind === "honor" ? nextState : null);
    if (tuning) {
      if (lowerFirst) {
        const firstHit = path.some(s => s.kind === "reference" && s.slots[0].value !== null);
        if (firstHit) order.push(`첫 줄에 함께 뜬 ${last} 수치 반영`);
        if (path.some(s => s.tuned) || (!done && !finish && stage.firstAction !== "direct")) {
          order.push(firstHit ? `${item} 사용` : `아랫줄 두 개의 목표 수치까지 ${item} 사용`);
        }
        if (!firstHit && !done && !finish) {
          order.push(last ? `아랫줄 잠그고 ${reset} 첫 줄 ${last} 맞추기` : `아랫줄 잠그고 ${reset} 첫 줄 마무리`);
        }
      } else if (guide.reference) {
        order.push(`두 줄 잠그고 첫 줄에 ${last || "남은 유효옵"} 띄우기`);
        if (!done && stage.firstAction !== "direct") order.push(`필요하면 ${item} 사용`);
      } else {
        if (pair?.practical.mode === "all") order.push(`${last}까지 세 종류 확보`);
        const limit = guide.unlimited ? "" : ` 최대 ${guide.count.toLocaleString("ko-KR")}개`;
        order.push(`필요 시 ${item}${limit}로 수치 조정`);
      }
    }
    if (finish) {
      const groups = pair.continuations[finish.initialMask].targetGroups;
      if (groups) {
        for (const group of groups) {
          const goals = group.map(i => pair.names[i]).join(" · ");
          order.push(`${reset} ${goals} 맞추기${group.length > 1 ? " (순서 무관)" : ""}`);
        }
      } else {
        order.push(`추천 잠금에 따라 ${reset} 남은 목표 맞추기`);
      }
    } else if (last && !done && (!tuning || pair.practical?.mode === "lower")) {
      order.push(`${reset} ${last} 맞추기`);
    } else if (!done && !guide.reference) {
      order.push(`남은 목표는 ${reset} 마무리`);
    }
    if (done) order.push("세 목표 달성");
    return order;
  }

  // Price the selected outcome before the next click. Temporary acquisitions
  // must keep the circulator policy rather than becoming permanent locks.
  function remainingVector(state) {
    if (state.kind === "lower") {
      if (!state.locked) return guide.startVector;
      const goal = bits(state.locked)[0];
      return guide.oneVectors?.[`${goal}/${slotFor(goal, state).value}`];
    }
    const pair = pairFor(state);
    if (state.kind === "done") return pair.terminal?.[7];
    if (state.kind === "honor") return pair.terminal?.[state.kept];
    const values = pair.targets.map(t => slotFor(goalIndex(t), state).value);
    return abilityPairContinuation(pair, values);
  }

  function paint() {
    nextState = null;
    const f = frame(), pair = pairFor();
    const acquiring = (guide.count > 0 || guide.unlimited) && !["honor", "done"].includes(f.kind);
    stage = {
      goalOnly: guide.method === "honor" && !guide.count && !guide.unlimited,
      kind: f.kind, index, acquiring, previous: index ? back : null,
      acquisitionCosts: guide.acquisitionCosts, acquisitionLines: guide.acquisitionLines,
      rows: guide.targets.map((target, i) => ({
        type: target.type, name: guide.names[i], unit: unit(i), minimum: target.minimum,
        locked: Boolean(f.locked & (1 << i)), value: slotFor(i)?.value ?? null,
        values: guide.values[i], select: value => selectValue(i, value),
      })),
    };
    if (f.kind === "lower") lowerStep();
    else if (f.kind === "first") firstStep(pair);
    else if (f.kind === "roll") rollStep(pair);
    else if (f.kind === "chaos") chaosStep(pair);
    else if (f.kind === "honor") honorStep(pair);
    else if (f.kind === "reference") referenceStep(pair);
    else {
      stage.title = "목표 완성";
      stage.hint = "세 목표를 모두 완성했습니다.";
    }
    progress.index = index;
    stage.next = index < histories.length - 1 || nextState ? advance : null;
    if (nextState) stage.exhaust = null;
    stage.finishing = f.kind === "honor" ? { targets: pair.targets, kept: f.kept } : null;
    // Never feed temporary locks into the optimizer. Doing so would remove
    // the circulator phase. Alternative placements also stay local to this run.
    const placed = pair ? goalIndex(pair.targets[0]) === 0 : !(f.locked & 1);
    stage.savedLocks = f.kind === "done" ? 7 : acquiring || !placed ? 0 :
      stage.rows.reduce((mask, row, i) => row.locked && row.value >= row.minimum ? mask | (1 << i) : mask, 0);
    stage.remainingVector = remainingVector(nextState ?? f);
    if (focus) stage.chaosAverage = (completed(normalPair, f) & focus) === focus ? 0 : chaosAverage;
    stage.order = orderSummary();
    onStage(stage);
  }
  paint();
}
