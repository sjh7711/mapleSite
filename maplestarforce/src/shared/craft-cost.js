import { buildCatalog } from "./extra-recipes.js";

const defaults = buildCatalog({}).products;
const DAY = 86400;
const LIMIT = 500;
const ceil = value => Math.ceil(value - 1e-8);
export const methods = { buy: "구매", main: "직접 제작", alt: "다른 캐릭터" };

const SECONDS = 4.5;
export const MAX_ALTS = 999;

// 가공과 제작은 같은 계정에서 순서대로 진행한다. 날짜는 한국 시각 자정 기준이다.
function schedule(stages, { start, main, altCount, active, learned }) {
  const learnedBy = new Map();
  const days = [];
  let time = start;
  let used = [];
  const today = () => {
    const index = Math.floor(time / DAY);
    if (index >= 10000) throw new RangeError("제작 기간이 1만 일을 초과합니다. 수량을 줄여 주세요.");
    while (days.length <= index) {
      used = [];
      days.push({ main: 0, alt: 0, turns: 0, processing: 0, recipes: 0, craftAt: null, recipeAt: null });
    }
    return days[index];
  };
  const midnight = () => (Math.floor(time / DAY) + 1) * DAY;
  const slots = end => Math.max(0, Math.floor((end - time) / SECONDS));

  for (const stage of stages) {
    const { final, mode, fatigue, turns, product } = stage;
    const workers = mode === "alt" ? altCount : 1;
    const daily = Math.floor(LIMIT / fatigue);
    let remaining = turns;
    stage.recipes = product.recipe && !product.duration && !product.permanent ? stage.attempts : 0;
    // 영구 제작법은 실제로 작업한 캐릭터마다 처음에만 한 장 쓴다.
    if (product.permanent && !learnedBy.has(product.recipe)) {
      learnedBy.set(product.recipe, new Set(learned.has(product.recipe) ? ["main0"] : []));
    }
    const capacity = i => {
      const day = today();
      const free = mode === "alt" ? LIMIT - (used[i] ?? 0) : (time < DAY ? main : LIMIT) - day.main;
      return Math.floor(free / fatigue);
    };
    function craft(i, n) {
      const day = today();
      if (product.permanent) {
        const known = learnedBy.get(product.recipe);
        const worker = mode + i;
        if (!known.has(worker)) {
          known.add(worker);
          stage.recipes++;
          if (final) day.recipes++;
        }
      }
      if (final) {
        day.craftAt ??= time % DAY;
        day.turns += n;
      } else {
        day.processing += n;
      }
      day[mode] += n * fatigue;
      if (mode === "alt") used[i] = (used[i] ?? 0) + n * fatigue;
      remaining -= n;
      time += n * SECONDS;
    }

    // 이미 배운 완제품 레시피의 유효 시간은 재료 준비 중에도 차감된다.
    const expiry = product.duration ? start + (final ? active * 3600 : 0) : Infinity;
    while (remaining && time < expiry) {
      const end = Math.min(midnight(), expiry);
      for (let i = 0; i < workers && remaining && slots(end); i++) {
        const n = Math.min(remaining, capacity(i), slots(end));
        if (n) craft(i, n);
      }
      if (remaining) time = end;
    }

    // 24시간 레시피는 캐릭터별로 적용한다. 자정 양쪽에 같은 캐릭터의 작업을 배정한다.
    while (remaining) {
      const end = midnight();
      const tomorrow = [];
      let waiting = remaining, nextWork = 0;
      for (let i = 0; i < workers && waiting && slots(end); i++) {
        const first = Math.min(waiting, capacity(i), slots(end));
        const minRecipes = Math.ceil(waiting / (2 * daily));
        if (!first || waiting - first > (2 * minRecipes - 1) * daily) continue;
        const second = Math.min(waiting - first, daily);
        // 자정 직후 배울 때도 다음 날의 해당 캐릭터 작업이 만료 전에 끝나도록 한다.
        if (second) {
          nextWork += second;
          const learn = end - DAY + (Math.floor(nextWork * SECONDS / 60) + 1) * 60;
          if (learn + first * SECONDS > end) break;
          time = Math.max(time, learn);
          tomorrow.push([i, second]);
        }
        if (final) {
          const day = today();
          day.recipeAt = time % DAY;
          day.recipes++;
        }
        stage.recipes++;
        craft(i, first);
        waiting -= first + second;
      }
      if (remaining) time = end;
      for (const [i, n] of tomorrow) craft(i, n);
    }
  }
  return {
    days, recipes: stages.at(-1).recipes, prepDays: days.filter(d => d.processing).length,
    craftDays: days.filter(d => d.turns).length, processed: days.reduce((n, d) => n + d.processing, 0),
    main: days.reduce((n, d) => n + d.main, 0), alt: days.reduce((n, d) => n + d.alt, 0),
  };
}

// 의존하는 모든 품목의 수요를 합친 뒤 중간재별로 한 번만 묶음 수를 올림한다.
function production(id, catalog, modes, count, success, fatigue) {
  const order = [], seen = new Set(), needs = {}, stages = {};
  const make = key => (modes[key] ?? "buy") !== "buy";
  function visit(key) {
    if (seen.has(key)) return;
    seen.add(key);
    for (const child of catalog[key].links) if (make(child)) visit(child);
    order.push(key);
  }
  visit(id);
  for (let index = order.length - 1; index >= 0; index--) {
    const key = order[index], product = catalog[key], final = key === id;
    const mode = final ? "main" : modes[key];
    if (!Object.hasOwn(methods, mode)) throw new RangeError("조달 방식을 확인해 주세요.");
    const need = final ? count : needs[key];
    // 낱개 가공은 상위 품목의 실패 확률에서 생긴 소수 기댓값을 그대로 전파한다.
    const batches = product.yield === 1 ? need : ceil(need / product.yield);
    const attempts = batches / ((final ? success : product.success) / 100);
    const turns = ceil(attempts);
    if (turns > 5000000) throw new RangeError("가공량이 너무 큽니다. 제작 수량을 줄여 주세요.");
    const purchase = {}, linked = {};
    for (const [child, amount] of Object.entries(product.materials)) {
      const required = amount * attempts;
      if (product.links.includes(child)) {
        needs[child] = (needs[child] ?? 0) + required;
        if (make(child)) {
          linked[child] = required;
          continue;
        }
      }
      purchase[child] = required;
    }
    stages[key] = { key, product, mode, final, need, batches, attempts, turns, purchase, linked,
      quantity: batches * product.yield, fatigue: final ? fatigue : product.fatigue };
  }
  return { needs, stages: order.map(key => stages[key]) };
}

export function calculate(input, prices, catalog = defaults) {
  const { id, count, fee = 5, main = LIMIT, altCount = 1, start = 0,
    active = 0, scissors = true, recover = false } = input;
  const p = catalog[id];
  const success = input.success ?? p?.success ?? 100;
  if (!p) throw new RangeError("품목을 선택해 주세요.");
  const modes = { ...input.modes };
  if (p.intermediate && input.mode) modes[p.intermediate] ??= input.mode;
  if (id === "advancedHero" && input.makeBase) modes.greatHero ??= "main";
  const mode = modes[p.intermediate] ?? "buy";
  const fatigue = input.fatigue ?? p.fatigue;
  const within = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  if (!Number.isInteger(count) || !within(count, 1, 99999) || !Object.hasOwn(methods, mode)
    || !Number.isInteger(main) || !within(main, 0, LIMIT)
    || !Number.isInteger(altCount) || !within(altCount, 1, MAX_ALTS)
    || !within(start, 0, DAY - 1) || !within(active, 0, 24)
    || !Number.isInteger(fatigue) || !within(fatigue, 1, LIMIT) || !within(success, 10, 100)
    || ![3, 5].includes(fee)) throw new RangeError("입력 범위를 확인해 주세요.");
  const { needs, stages } = production(id, catalog, modes, count, success, fatigue);
  const plan = schedule(stages, { start, main, altCount, active, learned: input.learned ?? new Set() });
  const { batches, quantity, attempts, recipes } = stages.at(-1);
  const recipeCapacity = p.duration ? 2 * Math.floor(LIMIT / fatigue) * p.yield : p.recipe && !p.permanent ? p.yield : 0;
  const purchases = new Map(), byproducts = {}, units = {};
  const ratio = (100 - fee) / 100;
  let credit = 0;
  for (const stage of stages) {
    const { key, product } = stage;
    let subtotal = 0;
    function charge(code, amount, kind) {
      if (!amount) return;
      const entry = purchases.get(code) ?? { key: code, amount: 0, kind, expected: false };
      entry.amount += amount;
      entry.expected ||= (stage.attempts !== stage.batches || !Number.isInteger(stage.need)) && kind !== "scissors" && !(kind === "recipe" && (product.duration || product.permanent));
      purchases.set(code, entry);
      subtotal += amount * (prices[code] ?? NaN);
    }
    for (const [child, amount] of Object.entries(stage.purchase)) charge(child, amount, stage.final ? "material" : "raw");
    for (const [child, amount] of Object.entries(stage.linked)) subtotal += amount * (units[child] ?? NaN);
    charge(product.recipe, stage.recipes, "recipe");
    if (stage.final && p.scissors && scissors) charge("scissors", quantity, "scissors");
    const side = product.byproduct;
    if (side) {
      const amount = stage.attempts * side.amount * side.chance / 100;
      byproducts[side.key] = (byproducts[side.key] ?? 0) + amount;
      if (recover) {
        const income = amount * (prices[side.key] ?? NaN) * ratio;
        credit += income;
        subtotal -= income;
      }
    }
    units[key] = Number.isFinite(subtotal) ? subtotal / stage.need : null;
  }
  if (!Number.isFinite(credit)) credit = null;
  const rows = [...purchases.values()].map(row => ({ ...row,
    total: prices[row.key] == null ? null : prices[row.key] * row.amount }));
  const missing = rows.filter(row => row.total === null).map(row => row.key);
  if (recover) for (const key of Object.keys(byproducts)) if (prices[key] == null && !missing.includes(key)) missing.push(key);
  const expense = missing.length ? null : rows.reduce((sum, row) => sum + row.total, 0);
  const cost = expense === null ? null : expense - credit;
  const revenue = prices[id] == null ? null : quantity * prices[id];
  const net = revenue === null ? null : Math.floor(revenue * (100 - fee) / 100);
  const profit = net === null || cost === null ? null : net - cost;
  // 정산 메소는 버림, 필요한 판매가는 올림. 수익률의 분모는 실제 투입 비용이다.
  const breakEven = cost === null ? null : Math.max(0, ceil(ceil(cost) * 100 / ((100 - fee) * quantity)));
  if ([expense, credit, revenue].some(n => n > Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("금액이 너무 큽니다. 수량 또는 시세를 확인해 주세요.");
  }
  const need = needs[p.intermediate] ?? 0;
  const processing = stages.find(s => s.key === p.intermediate)?.attempts ?? 0;
  const baseTurns = stages.find(s => s.key === "greatHero" && !s.final)?.turns ?? 0;
  return { stages, needs, units, byproducts, mode, batches, quantity, attempts, need, baseTurns, processing,
    powder: byproducts.purple ?? 0, plan, recipes, recipeCapacity, rows, missing,
    expense, credit, cost, revenue, net, profit, breakEven,
    roi: profit === null || !expense ? null : profit * 100 / expense };
}
