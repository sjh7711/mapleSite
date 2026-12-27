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
  nodes.layer = (previous?.layer ?? -1) + 1;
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
    if (r) nodes[s.id].layer = nodes.layer;
  }
  return nodes;
}
// Collapse equally distributed continuations before propagating cost CDFs.
// A geometric step has F(t) = p G(t-c) + (1-p) F(t-c), where G is the
// mixture after an improvement. Integer price lattices are exact. For finer
// prices interpolate adjacent bins while preserving the analytic mean.
function distribution(root) {
  const cache = new Map([[done, null]]), folded = new Map(), stack = new Set([root]);
  for (const node of stack) {
    for (const e of node.arrivals) if (e.node !== done) stack.add(e.node);
  }
  // Process in inventory order so the CDF buffer of an expired stock
  // layer can be reused immediately, even for the maximum item count.
  for (const entry of [...stack].sort((a,b) => a.layer - b.layer)) {
    if (cache.has(entry)) continue;
    const path = [entry];
    while (path.length) {
      const node = path.at(-1);
      const missing = node.arrivals.find(e => !cache.has(e.node));
      if (missing) { path.push(missing.node); continue; }
      path.pop();
      const exits = new Map();
      for (const { node: child, p } of node.arrivals) {
        const to = cache.get(child);
        exits.set(to, (exits.get(to) ?? 0) + p / node.mass);
      }
      const edges = Array.from(exits, ([to, p]) => ({ to, p }));
      const key = [node.unit, node.tries.toPrecision(13),
        ...edges.map(e => [e.to?.id ?? 0, e.p.toPrecision(13)].join("/")).sort()].join();
      if (!folded.has(key)) {
        for (const { to } of edges) if (to) to.users++;
        folded.set(key, { edges, id: folded.size+1, unit: node.unit, tries: node.tries, users: 0 });
      }
      cache.set(node, folded.get(key));
    }
  }
  return { start: cache.get(root), nodes: [...folded.values()] };
}

function costCdf(nodes, step, length) {
  const pool = [], mix = new Float64Array(length);
  for (const n of nodes) {
    n.left = n.users;
    mix.fill(0);
    for (const { to, p } of n.edges) {
      if (to) {
        const f = to.cdf;
        for (let i=0; i<length; i++) mix[i] += p * f[i];
        if (--to.left === 0) {
          pool.push(f);
          to.cdf = null;
        }
      } else {
        for (let i=0; i<length; i++) mix[i] += p;
      }
    }
    const f = n.cdf = pool.pop() ?? new Float64Array(length);
    const u = n.unit / step;
    if (!u) {
      f.set(mix);
    } else if (u < 1 - 1e-9) {
      // Sub-bin waits match the first two geometric moments, subject to
      // non-negative probability at the origin.
      const mean = n.tries * u;
      const p = Math.min(1, 1 / (mean + (1-u) / 2));
      const b = 1 - mean * p;
      f[0] = b * mix[0];
      for (let i=1; i<length; i++) f[i] = (1-p)*f[i-1] + b*mix[i] + (p-b)*mix[i-1];
    } else {
      const lag = Math.floor(u + 1e-9), part = Math.max(0, u - lag), p = 1 / n.tries;
      f.fill(0, 0, lag);
      let prev = 0;
      for (let j=lag; j<length; j++) {
        const value = p*mix[j-lag] + (1-p)*f[j-lag];
        f[j] = part ? value + part * (prev - value) : value;
        prev = value;
      }
    }
  }
}

function reach(root, average) {
  if (!average) return { quantiles: new Float64Array(10001), averageChance: 1 };
  const { start, nodes } = distribution(root);
  if (start.edges.length === 1 && !start.edges[0].to) {
    const log = Math.log1p(-1 / Math.max(1, start.tries));
    const quantiles = Float64Array.from({ length: 10001 }, (_, i) =>
      start.unit * Math.max(1, Math.ceil(Math.log1p(-Math.min(.999999999, i / 10000)) / log)));
    return { quantiles, averageChance: -Math.expm1(Math.floor(average / start.unit + 1e-10) * log) };
  }
  const gcd = (a,b) => b ? gcd(b, a % b) : a;
  const tick = nodes.reduce((g,n) => gcd(g, Math.round(n.unit)), 0);
  const work = mass(nodes.map(n => n.edges.length + 2));
  const resolution = Math.min(16384, Math.max(1536, Math.floor(24000000 / work)));
  // A stocked free roll can make the unconditional average arbitrarily
  // small, even when the fallback still costs thousands of resets.
  for (const node of nodes) node.paid = node.unit ? 1 :
    mass(node.edges.map(e => e.p * (e.to?.paid ?? 0)));
  const scale = average / start.paid;
  const step = Math.max(tick, scale / resolution);
  const exact = step === tick;
  const length = Math.ceil(11 * scale / step) + 2;
  costCdf(nodes, step, length);
  const cdf = start.cdf;
  const quantiles = new Float64Array(10001);
  let j = 0, width = step;
  for (let i=1; i<10000; i++) {
    const q = i / 10000;
    while (start.cdf[length-1] < q) {
      width *= 2;
      costCdf(nodes, width, length);
      j = 0;
    }
    while (j < length-1 && start.cdf[j] < q) j++;
    quantiles[i] = Math.max(quantiles[i-1], width * j);
  }
  // Refine the lower tail: bins that are small relative to the mean can
  // otherwise be coarse for a 0.01% budget. Prefer the exact price lattice.
  if (!exact && work < 30000) {
    let width = step;
    for (let pass=0; pass<4 && width > tick && quantiles[1] < width * 1024; pass++) {
      const end = width * 1024;
      width = Math.max(tick, end / (2 * resolution));
      const limit = Math.ceil(end / width);
      costCdf(nodes, width, limit + 1);
      let k = 0;
      for (let i=1; i<10000 && quantiles[i] <= end; i++) {
        while (k < limit && start.cdf[k] < i/10000) k++;
        quantiles[i] = Math.min(end, k * width);
      }
    }
  }
  quantiles[10000] = quantiles[9999];
  const pos = average / step, k = Math.floor(pos + 1e-10);
  const averageChance = exact ? cdf[k] : cdf[k] + (pos-k)*(cdf[k+1]-cdf[k]);
  return { quantiles, averageChance };
}

// A hit is only a lock alternative when the next action keeps it along
// with the existing locks. Compare the remaining costs, not the roll odds.
function firstLockChoice(reset, settings, types) {
  if (types.size !== 2) return;
  const candidates = new Map([...types].map(type => [type, { type, low: Infinity, high: -Infinity }]));
  for (const { to } of reset.edges) {
    const added = to.group.mask & ~reset.keep;
    if (size(added) !== 1 || !(to.met & added)) continue;
    const goal = to.group.codes[bits(added)[0]] % 3;
    const candidate = candidates.get(settings.targets[goal].type);
    if (!candidate) continue;
    if (to.best?.keep !== (reset.keep | added) || to.v >= reset.v || close(to.v, reset.v)) return;
    candidate.low = Math.min(candidate.low, to.v);
    candidate.high = Math.max(candidate.high, to.v);
  }
  const [first, second] = [...candidates.values()].sort((a, b) => a.low - b.low);
  if (Number.isFinite(second.low) && first.high < second.low && !close(first.high, second.low)) return first.type;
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
  const priorityType = !acquire && firstLockChoice(r, settings, types);
  return { ...common, ...(priorityType ? { priorityType } : {}), keep: r.keep, next, positions, types: settings.targets.filter(t => types.has(t.type)).map(t => t.type), action: acquire ? "acquire" : "reset" };
}

// Look up each possible hit in the already solved inventory layer. The masks
// use physical slots, while the outer array follows the configured goals.
function usefulValueSlots(current, targets, model, api) {
  return targets.map(({ type }, goal) => {
    const useful = {};
    if (!type) return useful;
    const existing = current.findIndex(line => line?.type === type);
    for (const slot of slots) {
      if (existing >= 0 ? slot !== existing : current[slot]) continue;
      const values = new Set();
      for (const code of model.allowed[slot][goal]) {
        const grade = grades[Math.floor(code / 3)];
        for (const [value] of api.values(type, grade)) values.add(value);
      }
      const lines = current.slice();
      for (const value of values) {
        lines[slot] = { type, value };
        const hit = model.find(lines);
        // A circulator keeps the option type, including lines already at goal.
        if (hit.done || typeof hit.best === "string" || (hit.best.keep & (1 << slot))) {
          useful[value] = (useful[value] ?? 0) | (1 << slot);
        }
      }
    }
    return useful;
  });
}

export function automaticAbilityPolicy(settings, makeApi, inspect) {
  const targets = settings.targets;
  const selected = targets.filter(t => t.type);
  if (!selected.length) throw new Error("목표 옵션을 하나 이상 선택해 주세요.");
  if (new Set(selected.map(t => t.type)).size !== selected.length)
    throw new Error("어빌리티에는 같은 종류의 옵션이 중복해서 등장하지 않습니다.");
  const api = { honor: makeApi("honor", settings), advanced: makeApi("advanced", settings) };
  const rollApi = settings.useAdvanced ? api.advanced : api.honor;
  const model = buildModel(settings, rollApi);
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
    const result = describe(s, nodes[s.id], settings);
    if (settings.includeValueChoices) result.valueSlots = usefulValueSlots(current, targets, model, rollApi);
    return result;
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
