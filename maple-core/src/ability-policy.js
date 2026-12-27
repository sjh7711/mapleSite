// Each state records only the relevant lines. Integrate over all other options,
// their exclusion weights and their second moments instead of asking for junk rolls.
const slots = [0, 1, 2];
const grades = ["legendary", "unique", "epic"];
const bits = mask => slots.filter(i => mask & (1 << i));
const size = mask => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
const mass = xs => xs.reduce((a, b) => a + b, 0);
const close = (a, b) => Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b));

// Group non-target types with the same weights. The individual probability,
// not the class probability, enters the collision term for identical rolls.
function poolFor(api, targets) {
  const groups = new Map();
  for (const { id } of api.options) {
    const goal = targets.findIndex(t => t.type === id);
    const byGrade = grades.map(grade => {
      const values = api.values(id, grade);
      return { w: api.weight(id, grade), moment: mass(values.map(([, p]) => p * p)) };
    });
    const key = goal < 0 ? JSON.stringify(byGrade) : id;
    if (!groups.has(key)) groups.set(key, { goal, byGrade, left: 0 });
    groups.get(key).left++;
  }
  return [...groups.values()];
}

function valuesByStatus(raw, minimum, aggregate) {
  if (!aggregate) return raw;
  const grouped = new Map();
  for (const [v, p] of raw) {
    const met = v >= minimum;
    if (!grouped.has(met)) grouped.set(met, [v, 0, 0]);
    const entry = grouped.get(met);
    entry[1] += p;
    entry[2] += p * p;
  }
  return [...grouped.values()];
}

function buildModel(settings, api) {
  const { targets, useAdvanced } = settings;
  const pool = poolFor(api, targets);
  const selected = slots.filter(i => targets[i].type);
  const movable = useAdvanced && selected.length === 3 &&
    targets.slice(1).some(t => t.grade === "legendary");
  const allowed = slots.map(i => targets.map((t, j) => {
    if (!t.type) return [];
    if (i === 0 ? j !== 0 && !(movable && t.grade === "legendary") : j === 0 && !movable) return [];
    const limit = grades.indexOf(t.grade);
    return grades.flatMap((grade, k) => {
      if (i === 0 ? k !== 0 : (k === 0 && !useAdvanced) || (useAdvanced && k > limit)) return [];
      if (!api.weight(t.type, grade) || !api.values(t.type, grade).some(([v]) => v >= t.minimum)) return [];
      return [3 * k + j];
    });
  }));
  const groups = new Map(), states = [], resets = [];
  const codes = [-1, -1, -1];
  const aggregate = !useAdvanced || !settings.allowAbyss;
  function enumerate(slot, mask, used) {
    if (slot < 3) {
      codes[slot] = -1;
      enumerate(slot + 1, mask, used);
      for (const j of selected) {
        if (used & (1 << j)) continue;
        for (const code of allowed[slot][j]) {
          codes[slot] = code;
          enumerate(slot + 1, mask | (1 << slot), used | (1 << j));
        }
      }
      codes[slot] = -1;
      return;
    }
    const group = { mask, codes: [...codes], states: [], hidden: 1 };
    groups.set(codes.join(), group);
    const ds = codes.map(c => c < 0 ? [[null, 1]] : valuesByStatus(
      api.values(targets[c % 3].type, grades[Math.floor(c / 3)]), targets[c % 3].minimum, aggregate));
    const values = [];
    function tuples(i, p, moment, met) {
      if (i === 3) {
        const s = { id: states.length, group, values: [...values], p, moment, met,
          done: size(met) === selected.length, edges: [] };
        group.states.push(s);
        states.push(s);
        return;
      }
      for (const [v, chance, square = chance * chance] of ds[i]) {
        values[i] = v;
        const ok = v != null && v >= targets[codes[i] % 3].minimum;
        tuples(i + 1, p * chance, moment * square, ok ? met | (1 << i) : met);
      }
    }
    tuples(0, 1, 1, 0);
  }
  enumerate(0, 0, 0);
  const gradeChances = { honor: [0, .15, .85], advanced: [.02, .15, .83] };
  function outcomes(g, method) {
    const events = new Map();
    const fixed = bits(g.mask).map(i => pool.find(t => t.goal === g.codes[i] % 3));
    for (const item of fixed) item.left--;
    function draw(slot, p, square, hidden) {
      if (slot === 3) {
        const to = groups.get(codes.join());
        if (!events.has(to)) events.set(to, { to, p: 0, square: 0, hidden: 0 });
        const event = events.get(to);
        event.p += p;
        event.square += square;
        event.hidden += p * hidden;
        return;
      }
      if (g.mask & (1 << slot)) {
        codes[slot] = g.codes[slot];
        draw(slot + 1, p, square, hidden);
        return;
      }
      for (let k = 0; k < 3; k++) {
        const chance = !slot ? Number(!k) : gradeChances[method][k];
        if (!chance) continue;
        let total = 0;
        for (const item of pool) total += item.byGrade[k].w * item.left;
        for (const item of pool) {
          const { w, moment } = item.byGrade[k];
          if (!item.left || !w) continue;
          const q = chance * w / total, weight = q * item.left;
          const hit = item.goal >= 0 && allowed[slot][item.goal].includes(3 * k + item.goal);
          codes[slot] = hit ? 3 * k + item.goal : -1;
          item.left--;
          draw(slot + 1, p * weight, square * weight * q * (hit ? 1 : moment), hidden * (hit ? 1 : moment));
          item.left++;
        }
      }
    }
    draw(0, 1, 1, 1);
    for (const item of fixed) item.left++;
    const miss = events.get(g);
    if (method === "advanced" && miss?.p) g.hidden = miss.hidden / miss.p;
    return [...events.values()];
  }
  for (const group of groups.values()) {
    if (group.mask === 7) continue;
    for (const method of useAdvanced ? ["honor", "advanced"] : ["honor"]) {
      if (method === "honor" && group.codes.slice(1).some(c => c >= 0 && c < 3)) continue;
      const rolls = outcomes(group, method);
      const held = bits(group.mask);
      for (const from of group.states) {
        const r = { from, method, keep: group.mask, edges: [], collision: 0 };
        for (const e of rolls) for (const to of e.to.states) {
          if (held.some(i => to.values[i] !== from.values[i])) continue;
          const p = e.p * to.p / from.p, c = e.square * to.moment / from.moment;
          const edge = { r, to, p, c };
          r.edges.push(edge);
          to.edges.push(edge);
          r.collision += c;
        }
        resets.push(r);
      }
    }
  }
  function find(lines) {
    const keys = lines.map((line, i) => {
      if (!line) return -1;
      const j = targets.findIndex(t => t.type === line.type);
      const options = allowed[i][j] ?? [];
      const candidates = options.filter(c => api.values(line.type, grades[Math.floor(c / 3)]).some(([v]) => v === line.value));
      const grade = line.grade || targets[j]?.grade;
      return candidates.find(c => grades[Math.floor(c / 3)] === grade) ?? candidates[0];
    });
    if (keys.some(k => k == null)) throw new Error("선택한 줄과 옵션 등급을 확인해 주세요.");
    const g = groups.get(keys.join());
    const s = g?.states.find(row => slots.every(i => !lines[i] || (aggregate
      ? (row.values[i] >= targets[keys[i] % 3].minimum) === (lines[i].value >= targets[keys[i] % 3].minimum)
      : row.values[i] === lines[i].value)));
    if (!s) throw new Error("선택한 줄과 옵션 수치를 확인해 주세요.");
    return s;
  }
  return { states, groups: [...groups.values()], resets, find, allowed };
}

// A reset can be retried with the same held lines. Finalize lower-cost
// continuations first, then the cheapest reachable action (stochastic shortest
// path). Chaos consumes one unit and refers to the previous inventory layer.
function prepare(model, settings, api) {
  const pinned = settings.targets.reduce((mask, t, i) => t.locked ? mask | (1 << i) : mask, 0);
  for (const s of model.states) {
    s.required = bits(s.met & pinned).reduce((mask, i) =>
      s.group.codes[i] % 3 === i ? mask | (1 << i) : mask, 0);
    s.tuneStep = settings.allowAbyss ? Math.max(1e-8, settings.abyssPrice) *
      (1 - s.p * s.group.hidden) : Infinity;
  }
  for (const r of model.resets) {
    [r.honor, r.meso] = api[r.method].resetCost(size(r.keep));
    r.step = r.meso + r.honor * Math.max(1e-8, settings.honorPricePer5000) / 5000;
    // An advanced roll can be released for an ordinary reset, even though
    // an ordinary reset could not have produced that legendary lower line.
    const held = bits(r.keep);
    r.eligible = model.states.filter(s => !(s.required & ~r.keep) &&
      held.every(i => s.group.codes[i] === r.from.group.codes[i] && s.values[i] === r.from.values[i]));
  }
}

function retryFactor(p, collision) {
  return p >= 1 - 1e-12 ? 1 : 1 - Math.max(0, collision) / (1 - p);
}

function solve(model, settings, previous) {
  const { states, groups, resets } = model;
  for (const r of resets) {
    r.v = Infinity;
    r.p = r.m = 0;
    r.c = r.collision;
    r.closed = false;
    r.node = null;
  }
  for (const g of groups) {
    g.p = g.m = 0;
    g.roll = previous && g.mask && g.states.length > 1
      ? mass(g.states.map(t => t.p * previous[t.id].v)) : Infinity;
    g.node = null;
  }
  for (const s of states) {
    s.closed = false;
    s.v = s.done ? 0 : s.met === s.group.mask ? Infinity : s.group.roll;
    s.best = s.done ? null : "chaos";
  }
  const order = [];
  while (order.length < states.length) {
    let x, reset, value = Infinity;
    for (const s of states) if (!s.closed && s.v < value) { x = s; value = s.v; }
    for (const r of resets) if (!r.closed && r.v < value) { reset = r; value = r.v; }
    if (reset) {
      reset.closed = true;
      reset.limit = order.length;
      for (const s of reset.eligible) if (!s.closed && value < s.v) {
        s.v = value;
        s.best = reset;
      }
      continue;
    }
    if (!x) throw new Error("달성할 수 없는 조합입니다. 잠금과 목표 등급을 확인해 주세요.");
    x.closed = true;
    x.rank = order.length;
    order.push(x);
    for (const { r, p, c } of x.edges) if (!r.closed) {
      r.p += p;
      r.c -= c;
      r.m += p * value;
      r.v = (r.m + r.step * retryFactor(r.p, r.c)) / r.p;
    }
    const g = x.group;
    if (!settings.allowAbyss || !g.mask) continue;
    g.p += x.p;
    g.m += value * x.p;
    for (const t of g.states) if (!t.closed && t.met !== g.mask) {
      const cost = (g.m + t.tuneStep) / g.p;
      if (cost < t.v) {
        t.v = cost;
        t.best = "abyss";
        t.limit = order.length;
      }
    }
  }
  return evaluate(order, settings, previous);
}

// Collapse attempts with no improvement into one geometric waiting time.
// The same accepted outcomes drive costs, material counts and percentiles.
function action(method, tries, honor, meso, arrivals, settings) {
  const p = mass(arrivals.map(e => e.p));
  if (!p) throw new Error("유효한 다음 단계를 찾지 못했습니다.");
  const avg = field => mass(arrivals.map(e => e.p * e.node[field])) / p;
  const unit = honor * settings.honorPricePer5000 / 5000 + meso +
    (method === "abyss" ? settings.abyssPrice : 0);
  const item = method === "chaos";
  const out = {
    method, tries, unit, arrivals: settings.includeReachModel ? arrivals : null, mass: p,
    honor: honor * tries + avg("honor"), meso: meso * tries + avg("meso"),
    abyss: (method === "abyss" ? tries : 0) + avg("abyss"),
    chaos: Number(item) + avg("chaos"),
    // Only report the item's conditional need when a roll is called for.
    use: item ? 1 : avg("use"), need: avg("need"), success: avg("success"),
  };
  out.v = out.honor * Math.max(1e-8, settings.honorPricePer5000) / 5000 +
    out.meso + out.abyss * Math.max(1e-8, settings.abyssPrice);
  return out;
}

const done = Object.freeze({ method: "done", v: 0, honor: 0, meso: 0, chaos: 0,
  abyss: 0, use: 0, need: 0, success: 0 });

function evaluate(order, settings, previous) {
  const nodes = [];
  for (const s of order) {
    const g = s.group, r = s.best;
    if (!r) nodes[s.id] = done;
    else if (r === "chaos") {
      if (!g.node) {
        const edges = g.states.map(to => ({ node: previous[to.id], p: to.p }));
        g.node = action("chaos", 1, 0, 0, edges, settings);
        const chance = mass(g.states.filter(t => t.met === g.mask).map(t => t.p));
        g.node.need = 1 / chance;
        g.node.success = -Math.expm1(settings.chaosCount * Math.log1p(-chance));
      }
      nodes[s.id] = g.node;
    } else if (r === "abyss") {
      const edges = g.states.filter(t => t.rank < s.limit).map(t => ({ node: nodes[t.id], p: t.p }));
      const tries = (1 - s.p * g.hidden) / mass(edges.map(e => e.p));
      nodes[s.id] = action("abyss", tries, 0, 0, edges, settings);
    } else {
      if (!r.node) {
        const edges = r.edges.filter(e => e.to.rank < r.limit).map(e => ({ node: nodes[e.to.id], p: e.p }));
        r.node = action(r.method, retryFactor(r.p, r.c) / r.p, r.honor, r.meso, edges, settings);
      }
      nodes[s.id] = r.node;
    }
  }
  return nodes;
}

// Cost percentiles only. Use the same policy graph as the analytic mean.
// A zero-price sequence of Chaos rolls is marginalized before sampling.
function reach(root, average) {
  const cache = new Map([[done, null]]);
  // Visit children first without recursing through up to 9,999 inventory layers.
  const stack = [root];
  while (stack.length) {
    const node = stack.at(-1);
    const missing = node.arrivals.find(e => !cache.has(e.node));
    if (missing) stack.push(missing.node);
    else {
      branch(node);
      stack.pop();
    }
  }
  function branch(node) {
    if (cache.has(node)) return cache.get(node);
    const exits = new Map();
    for (const { node: child, p } of node.arrivals) {
      const q = p / node.mass;
      const dest = branch(child);
      exits.set(dest, (exits.get(dest) || 0) + q);
    }
    const edges = Array.from(exits, ([to, p]) => ({ to, p })).sort((a,b) => b.p - a.p);
    const result = { edges, unit: node.unit, log: Math.log1p(-1 / Math.max(1, node.tries)) };
    if (node.method === "chaos") {
      // Consecutive rolls in one group all point to a single Chaos action
      // one layer down. Binary jumps keep 9,999 items bounded in memory.
      result.skip = [];
      let next = edges.find(e => e.to?.skip);
      if (next) {
        edges.splice(edges.indexOf(next), 1);
        result.skip.push(next);
        for (let j = 0; next.to.skip[j]; j++) {
          const jump = next.to.skip[j];
          next = { to: jump.to, p: next.p * jump.p };
          result.skip.push(next);
        }
      }
    }
    cache.set(node, result);
    return result;
  }
  const start = branch(root);
  cache.clear();
  if (!start.skip && start.edges.length === 1 && !start.edges[0].to) {
    const quantiles = Float64Array.from({ length: 10001 }, (_, i) =>
      start.unit * Math.max(1, Math.ceil(Math.log1p(-Math.min(.999999999, i / 10000)) / start.log)));
    const averageChance = start.unit ? -Math.expm1(Math.floor(average / start.unit + 1e-10) * start.log) : 1;
    return { quantiles, averageChance };
  }
  const trials = 262144;
  const costs = new Float64Array(trials);
  const bases = [2,3,5,7,11,13,17,19,23,29,31,37,41,43,47,53,59,61,67,71,73,79,83,89,97];
  function sample(n, base) {
    let weight = 1, out = 0;
    while (n) {
      weight /= base;
      out += weight * (n % base);
      n = Math.floor(n / base);
    }
    return out;
  }
  let within = 0;
  for (let i = 1; i <= trials; i++) {
    let node = start, cost = 0, d = 0;
    while (node) {
      let q = sample(i, bases[d++ % bases.length]);
      if (node.skip) {
        for (let j = node.skip.length - 1; j >= 0; j--) {
          const jump = node.skip[j];
          if (jump && q < jump.p) {
            q /= jump.p;
            node = jump.to;
          }
        }
        q -= node.skip[0]?.p ?? 0;
      } else {
        cost += node.unit * (1 + Math.floor(Math.log(q) / node.log));
        q = node.edges.length > 1 ? sample(i, bases[d++ % bases.length]) : 0;
      }
      const edges = node.edges;
      let k = 0;
      while (k + 1 < edges.length && (q -= edges[k].p) > 0) k++;
      node = edges[k].to;
    }
    costs[i - 1] = cost;
    if (cost <= average) within++;
  }
  costs.sort();
  const quantiles = Float64Array.from({ length: 10001 }, (_, i) => costs[Math.max(0, Math.ceil(i * trials / 10000) - 1)]);
  return { trials, quantiles, averageChance: within / trials };
}

function describe(s, node, settings) {
  const cost = node.honor * settings.honorPricePer5000 / 5000 + node.meso + node.abyss * settings.abyssPrice;
  const count = settings.useAdvanced ? node.abyss : node.use ? node.need / node.use : 0;
  const common = { cost, count, stockChance: node.use ? node.success / node.use : null,
    method: node.method, types: [], next: 0, keep: 0 };
  if (s.done) return { ...common, action: "done" };
  if (typeof s.best === "string") return { ...common, action: "tune", next: s.group.mask & ~s.met };
  const r = s.best;
  const types = new Set(), positions = {};
  let next = 0, acquire = false;
  // Advertise independently useful hits only. A lucky multi-hit outcome
  // does not imply that each of its lines is worth holding on its own.
  for (const { to } of r.edges) {
    const added = to.group.mask & ~r.keep;
    if (size(added) !== 1 || !(to.v < r.v) || close(to.v, r.v)) continue;
    const [slot] = bits(added);
    const goal = to.group.codes[slot] % 3;
    const type = settings.targets[goal].type;
    positions[type] = (positions[type] ?? 0) | added;
    types.add(type);
    next |= added;
    if (!(to.met & added)) acquire = true;
  }
  const discard = !next && (s.group.mask & ~r.keep);
  if (discard) return { ...common, keep: r.keep, next: discard, action: "release" };
  return { ...common, keep: r.keep, next, positions, types: settings.targets.filter(t => types.has(t.type)).map(t => t.type), action: acquire ? "acquire" : "reset" };
}

export function automaticAbilityPolicy(settings, makeApi, inspect) {
  const targets = settings.targets;
  const selected = targets.filter(t => t.type);
  if (!selected.length) throw new Error("목표 옵션을 하나 이상 선택해 주세요.");
  if (new Set(selected.map(t => t.type)).size !== selected.length)
    throw new Error("어빌리티에는 같은 종류의 옵션이 중복해서 등장하지 않습니다.");
  const api = { honor: makeApi("honor", settings), advanced: makeApi("advanced", settings) };
  const model = buildModel(settings, settings.useAdvanced ? api.advanced : api.honor);
  const lines = targets.map(t => t.locked && t.type ? { type: t.type, grade: t.grade, value: t.lockedValue ?? t.minimum } : null);
  const initial = model.find(lines);
  prepare(model, settings, api);
  const stock = settings.allowChaos && !settings.useAdvanced ? settings.chaosCount : 0;
  let nodes, previous;
  for (let i = 0; i <= stock; i++) {
    nodes = solve(model, settings, previous);
    inspect?.(model, nodes, previous, i);
    if (previous && nodes.every((n,j) => close(n.v, previous[j].v) && close(n.chaos, previous[j].chaos))) break;
    previous = nodes;
  }
  const plan = current => {
    const s = model.find(current);
    return describe(s, nodes[s.id], settings);
  };
  function result() {
    const n = nodes[initial.id];
    const currentPlan = { ...plan(lines), initial: true };
    return {
      currentPlan, complete: initial.done, objective: "meso",
      expectedHonor: n.honor, expectedMeso: n.meso,
      expectedHonorMeso: n.honor * settings.honorPricePer5000 / 5000,
      expectedAbyssMeso: n.abyss * settings.abyssPrice,
      expectedTotalMeso: currentPlan.cost,
      expectedCirculators: { chaos: n.chaos, abyss: n.abyss },
      advancedUnnecessary: settings.useAdvanced && !initial.done && !n.meso && !n.abyss,
      goalReach: settings.includeReachModel && !initial.done ? reach(n, currentPlan.cost) : null,
    };
  }
  return { plan, result };
}
