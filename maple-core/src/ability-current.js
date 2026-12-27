import {
  abilityAcquisitionRoutes, abilityPairContinuation, abilityValueTuples,
  calculateAbilityStationaryPolicy, chooseAbilityEconomicAction, expand, solveAbilityAcquisition,
} from "./ability-economy.js";

const slots = [0, 1, 2];
const bits = mask => slots.filter(i => mask & (1 << i));
function subsets(mask, visit) {
  for (let part = mask; part; part = (part - 1) & mask) visit(part);
}

// Each layout is in game order. A target's index in the editor is never used
// as proof that the player actually rolled it in that slot.
export function currentLinePlanner(options, api, baseline) {
  const { targets, locked } = options;
  const advanced = api.method === "advanced";
  const flexible = options.swapLower !== false && !(locked & 6);
  const abyss = advanced && !locked && options.allowAbyss;
  const stock = !advanced && !locked && options.allowChaos ? options.chaosCount : 0;
  const full = targets.every(t => t.type);
  const layouts = [targets];
  if (flexible) {
    if (advanced && !locked && full && options.comparePlacements) {
      for (const i of [1, 2]) if (targets[i].grade === "legendary") {
        layouts.push([targets[i], ...targets.filter((_, k) => k !== i)]);
      }
    }
    for (const [a, b, c] of [...layouts]) layouts.push([a, c, b]);
  }
  const prefer = (a, b) => (!b || (a && api.compare(a.vector, b.vector) <= 0)) ? a : b;
  const direct = (plan, keep) => ({
    vector: api.vector(plan, keep), keep, action: plan.goalMask === keep ? "done" : "reset",
    next: [...plan.decisionsByMask[keep]].reduce((m, [found, held]) =>
      bits(found & ~keep).length === 1 ? m | (held & ~keep) : m, 0),
  });
  let routes;
  // A single lower lock still allows either of the other legendary goals
  // to be the first line. Price both acquisition policies at the observed value.
  function flexibleLower(held, lines) {
    if (!abyss || !flexible || !full || !options.comparePlacements || (held & 1)) return null;
    routes ??= abilityAcquisitionRoutes({ ...options, compareAcquisition: true }, api);
    const indexes = bits(held).map(i => targets.findIndex(t => t.type === lines[i].type));
    const byGoal = i => lines.find(t => t?.type === targets[i].type).value;
    let best = null;
    for (const [route, candidate] of Object.entries(routes)) {
      if (!candidate) continue;
      const { guide } = candidate;
      if (indexes.length === 1) {
        const i = indexes[0], value = byGoal(i);
        const vector = guide.oneVectors[i + "/" + value];
        if (!vector) continue;
        const rule = guide.one.find(r => r.targetIndex === i && r.value === value);
        const wanted = rule.decisions.reduce((m, d) => m | d.keep, 0) & ~(1 << i);
        best = prefer(best, { vector, action: "acquire", keep: held, next: 6 & ~held,
          types: bits(wanted).map(k => targets[k].type), route });
      } else {
        const mask = indexes.reduce((m, i) => m | (1 << i), 0);
        const pair = guide.pairs.find(p => p.pairMask === mask);
        if (!pair) continue;
        const values = [null, ...bits(mask).map(byGoal)];
        const vector = abilityPairContinuation(pair, values);
        if (route === "two" && chooseAbilityEconomicAction(pair, null, values).action !== "roll") continue;
        best = prefer(best, { vector, action: route === "two" ? "tune" : "acquire",
          keep: route === "two" ? 0 : held, route,
          next: route === "two" ? bits(held).reduce((m, i) =>
            lines[i].value < targets.find(t => t.type === lines[i].type).minimum ? m | (1 << i) : m, 0) : 1,
          types: [pair.targets[0].type] });
      }
    }
    return best;
  }

  // Fixing a useful first line leaves one or two lower slots to roll. Use
  // the actual grades and exclusions, then condition on the new values.
  function forLayout(ordered) {
    const cache = new Map(), models = new Map();
    const plan = api.plan(ordered);
    const distributions = ordered.map(t => t.type ? api.values(t.type, t.grade) : [[null, 1]]);
    const anyValue = ordered.map((t, i) => ({ ...t, minimum: Math.min(...distributions[i].map(([v]) => v)) }));
    function finish(mask) {
      let best = direct(plan, locked);
      subsets(mask, keep => {
        if ((keep & locked) === locked) best = prefer(best, direct(plan, keep));
      });
      return best;
    }

    function tune(mask, values) {
      if (!models.has(mask)) {
        const states = abilityValueTuples(distributions.map((d, i) => mask & (1 << i) ? d : [[null, 1]]),
          (i, v) => v != null && v >= ordered[i].minimum);
        if (abyss) {
          if (!full) {
            const repeat = api.otherRepeat(ordered);
            for (const s of states) s.repeatProbability = repeat * s.probability;
          }
          const model = calculateAbilityStationaryPolicy(states, { ...api, preferImprovedResults: true },
            s => finish(s.mask), s => s.mask === mask);
          const actions = model.actionBands[0].actions;
          // A cheaper stop can leave one line to finish with resets. Do not
          // ask the player to roll every minimum simultaneously in this case.
          const focus = states.reduce((required, s, i) => actions[i] === "roll" ? required : required & s.mask, mask);
          models.set(mask, values => {
            const k = states.findIndex(s => bits(mask).every(i => s.values[i] === values[i]));
            if (k < 0 || actions[k] !== "roll") return null;
            const missing = mask & ~states[k].mask;
            const next = (focus & missing) || missing;
            return { action: "tune", keep: 0, next, finish: missing & ~next, vector: model.stateValues[k] };
          });
        } else {
          // Ordinary circulators replace all values. After exhaustion, finish
          // by rolling honor with the actual subset of achieved goals locked.
          const stops = states.map(s => finish(s.mask));
          let best = null;
          subsets(mask, focus => {
            const p = states.reduce((sum, s) => sum + ((s.mask & focus) === focus ? s.probability : 0), 0);
            if (!p || p >= 1 - 1e-12) return;
            const failure = (1 - p) ** stock;
            const vector = Array(9).fill(0);
            states.forEach((s, i) => {
              const scale = s.probability * ((s.mask & focus) === focus ? (1 - failure) / p : failure / (1 - p));
              stops[i].vector.forEach((v, k) => { vector[k] += v * scale; });
            });
            vector[6] = (1 - failure) / p;
            // Preserve unlimited need across future acquisition branches.
            // Only the capped consumption at index 6 affects route selection.
            vector[9] = 1 / p;
            // A mixture of stages is not a geometric trial at the mean rate.
            // Weight each stage's stock success by the chance of reaching it.
            vector[10] = 1;
            vector[11] = 1 - failure;
            best = prefer(best, { action: "tune", keep: 0, next: focus, vector });
          });
          models.set(mask, () => best);
        }
      }
      return models.get(mask)(values);
    }

    function evaluate(held, values) {
      const key = held + ":" + bits(held).map(i => values[i]).join(",");
      if (cache.has(key)) return cache.get(key);
      const met = bits(held).reduce((m, i) => values[i] >= ordered[i].minimum ? m | (1 << i) : m, 0);
      let best = finish(met);
      if ((abyss || stock) && held && best.action !== "done") {
        if (met !== held && (held === plan.goalMask || !advanced)) best = prefer(best, tune(held, values));
        if (held !== plan.goalMask) {
          const { distribution, collisions } = api.transitions(anyValue, held);
          const events = [];
          distribution.forEach((probability, mask) => {
            if (!probability) return;
            for (const e of expand({ mask, probability, collision: collisions[mask] }, held, ordered, api)) {
              const next = slots.map(i => e.values[i] ?? values[i]);
              let choice = null;
              subsets(mask & ~held, added => {
                const v = evaluate(held | added, next);
                choice = prefer(choice, { vector: v.vector, keep: held | added });
              });
              events.push({ ...e, choice });
            }
          });
          const acquired = solveAbilityAcquisition(events, api.resetCost(bits(held).length), held, api);
          if (acquired) {
            const next = acquired.decisions.reduce((m, d) => m | d.keep, 0) & ~held;
            best = prefer(best, { action: "acquire", keep: held, next, vector: acquired.vector });
          }
        }
      }
      cache.set(key, best);
      return best;
    }
    return evaluate;
  }

  const evaluations = new Map();
  return lines => {
    if (!Array.isArray(lines) || lines.length !== 3) throw new Error("어빌리티 세 줄을 확인해 주세요.");
    const used = new Set();
    const held = lines.reduce((mask, t, i) => {
      if (!t?.type) return mask;
      const goal = targets.find(g => g.type === t.type);
      if (!goal || used.has(t.type) || !layouts.some(layout => layout[i].type === t.type) ||
          !api.values(t.type, goal.grade).some(([v]) => v === t.value)) throw new Error("줄별 옵션과 수치를 확인해 주세요.");
      used.add(t.type);
      return mask | (1 << i);
    }, 0);
    if (bits(locked).some(i => lines[i]?.type !== targets[i].type || lines[i].value < targets[i].minimum)) {
      throw new Error("잠근 목표를 확인해 주세요.");
    }
    const values = lines.map(t => t?.value ?? null);
    let best = null;
    subsets(held, mask => {
      if ((mask & locked) !== locked) return;
      best = prefer(best, flexibleLower(mask, lines));
      for (const layout of layouts) {
        if (bits(mask).some(i => layout[i].type !== lines[i].type)) continue;
        if (!evaluations.has(layout)) evaluations.set(layout, forLayout(layout));
        const choice = evaluations.get(layout)(mask, values);
        best = prefer(best, { ...choice, types: bits(choice.next).map(i => layout[i].type) });
      }
    });
    if (!best || (best.action !== "done" && (baseline.cost < api.cost(best.vector) - 1 ||
        (best.action === "reset" && best.keep === locked && baseline.cost <= api.cost(best.vector) + 1)))) return baseline;
    return { action: best.action, keep: best.keep, next: best.next, finish: best.finish, types: best.types, route: best.route,
      cost: api.cost(best.vector), count: best.vector[advanced ? 7 : 9] ?? 0,
      stockChance: !advanced && best.vector[10] > 0 ? best.vector[11] / best.vector[10] : undefined };
  };
}
