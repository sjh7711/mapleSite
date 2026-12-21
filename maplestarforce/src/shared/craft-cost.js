import { greatHeroBase, intermediates, products } from "./craft-catalog.js";

const DAY = 86400;
const LIMIT = 500;
const ceil = value => Math.ceil(value - 1e-8);
export const methods = { buy: "구매", main: "직접 제작", alt: "다른 캐릭터" };

const SECONDS = 4.5;
export const MAX_ALTS = 999;

// 가공과 제작은 같은 계정에서 순서대로 진행한다. 날짜는 한국 시각 자정 기준이다.
function schedule({ turns, processed, baseTurns, fatigue, mode, start, main, altCount, timed, active }) {
  const days = [];
  let time = start;
  const today = () => {
    const index = Math.floor(time / DAY);
    while (days.length <= index) {
      days.push({ main: 0, alt: 0, turns: 0, processing: 0, recipes: 0, craftAt: null, recipeAt: null });
    }
    return days[index];
  };
  const midnight = () => (Math.floor(time / DAY) + 1) * DAY;
  const slots = end => Math.max(0, Math.floor((end - time) / SECONDS));
  const available = key => {
    const day = today();
    const budget = key === "main" ? (time < DAY ? main : LIMIT) : LIMIT * altCount;
    return budget - day[key];
  };

  // 중간재는 누적 기댓값을 한 번만 올림하고 전량 준비한다.
  const worker = mode === "alt" ? "alt" : "main";
  let prepDays = 0;
  for (let left = processed; left > 0;) {
    const end = midnight();
    const n = Math.min(left, available(worker), slots(end));
    if (n) {
      const day = today();
      day.processing = n;
      day[worker] += n;
      prepDays++;
      left -= n;
    }
    time = left ? end : time + n * SECONDS;
  }

  // 일반 대영웅의 비약은 2개씩 만들며 남은 한 병도 제작 비용에 포함한다.
  for (let left = baseTurns; left > 0;) {
    const end = midnight();
    const n = Math.min(left, Math.floor(available("main") / greatHeroBase.fatigue), slots(end));
    if (n) {
      const day = today();
      if (!day.processing) prepDays++;
      day.baseTurns = n;
      day.main += n * greatHeroBase.fatigue;
      left -= n;
    }
    time = left ? end : time + n * SECONDS;
  }

  let remaining = turns;
  let craftDays = 0;
  let recipes = 0;
  const daily = Math.floor(LIMIT / fatigue);
  const capacity = () => Math.min(Math.floor(available("main") / fatigue), slots(midnight()));
  function craft(n) {
    const day = today();
    if (!day.turns) {
      day.craftAt = time % DAY;
      craftDays++;
    }
    day.main += n * fatigue;
    day.turns += n;
    remaining -= n;
    time += n * SECONDS;
  }

  // 이미 배운 레시피의 유효 시간은 가공을 시작한 시각부터 차감한다.
  const expiry = start + active * 3600;
  while (remaining && (!timed || time < expiry)) {
    const end = midnight();
    const n = Math.min(remaining, capacity(), timed ? slots(expiry) : Infinity);
    if (n) craft(n);
    if (remaining) time = timed ? Math.min(end, expiry) : end;
  }

  // 새 24시간 레시피는 자정 한 번을 넘길 수 있다. 최소 장수로 가능한 첫날을 고른다.
  while (remaining) {
    const end = midnight();
    const first = Math.min(remaining, capacity());
    const minRecipes = Math.ceil(remaining / (2 * daily));
    if (!first || remaining - first > (2 * minRecipes - 1) * daily) {
      time = end;
      continue;
    }
    const second = Math.min(remaining - first, daily);
    // 자정 직후 바로 배우면 다음 날 작업 시간이 부족하다. 다음 날 분량보다 늦게 배운다.
    if (second) time = Math.max(time, end - DAY + (Math.floor(second * SECONDS / 60) + 1) * 60);
    const day = today();
    day.recipeAt = time % DAY;
    day.recipes++;
    recipes++;
    craft(first);
    if (second) {
      time = end;
      craft(second);
    }
    if (remaining) time = end + DAY;
  }
  return { days, recipes, prepDays, craftDays, processed,
    main: turns * fatigue + baseTurns * greatHeroBase.fatigue + (worker === "main" ? processed : 0),
    alt: worker === "alt" ? processed : 0 };
}

export function calculate(input, prices, catalog = products) {
  const { id, count, fee = 5, main = LIMIT, altCount = 1, start = 0,
    active = 0, scissors = true, recover = false } = input;
  const p = catalog[id];
  const success = input.success ?? p?.success ?? 100;
  if (!p) throw new RangeError("품목을 선택해 주세요.");
  const mode = p.intermediate ? input.mode ?? "buy" : "buy";
  const fatigue = input.fatigue ?? p.fatigue;
  const within = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
  if (!Number.isInteger(count) || !within(count, 1, 99999) || !Object.hasOwn(methods, mode)
    || !Number.isInteger(main) || !within(main, 0, LIMIT)
    || !Number.isInteger(altCount) || !within(altCount, 1, MAX_ALTS)
    || !within(start, 0, DAY - 1) || !within(active, 0, 24)
    || !Number.isInteger(fatigue) || !within(fatigue, 1, LIMIT) || !within(success, 10, 100)
    || ![3, 5].includes(fee)) throw new RangeError("입력 범위를 확인해 주세요.");
  const batches = Math.ceil(count / p.yield);
  const quantity = batches * p.yield;
  const attempts = batches * 100 / success;
  const turns = ceil(attempts);
  if (turns * fatigue > 5000000) throw new RangeError("제작 기간이 1만 일을 초과합니다. 수량을 줄여 주세요.");
  const mid = p.intermediate;
  const amounts = Object.fromEntries(Object.entries(p.materials).map(([key, n]) => [key, n * attempts]));
  const baseTurns = id === "advancedHero" && input.makeBase ? ceil(amounts.greatHero / greatHeroBase.yield) : 0;
  if (baseTurns) {
    delete amounts.greatHero;
    for (const [key, n] of Object.entries(greatHeroBase.materials)) amounts[key] = (amounts[key] ?? 0) + n * baseTurns;
  }
  const need = mid ? amounts[mid] : 0;
  const processing = mode === "buy" ? 0 : need / 0.9;
  if (ceil(processing) > 5000000 || turns * fatigue + baseTurns * greatHeroBase.fatigue > 5000000)
    throw new RangeError("가공량이 너무 큽니다. 제작 수량을 줄여 주세요.");
  const plan = schedule({ turns, processed: ceil(processing), baseTurns, fatigue, mode, start,
    main, altCount, timed: !!p.duration, active });
  const recipeCapacity = p.duration ? 2 * Math.floor(LIMIT / fatigue) * p.yield : p.recipe ? p.yield : 0;
  const recipes = !p.recipe ? 0 : p.duration ? plan.recipes : attempts;
  const rows = [];
  function add(key, amount, kind = "material") {
    const unit = prices[key];
    rows.push({ key, amount, kind, total: unit == null ? null : unit * amount });
  }
  for (const [key, required] of Object.entries(amounts)) {
    if (key === mid && processing) {
      for (const [raw, amount] of Object.entries(intermediates[mid])) add(raw, processing * amount, "raw");
    } else add(key, required);
  }
  if (recipes) add(p.recipe, recipes, "recipe");
  if (p.scissors && scissors) add("scissors", quantity, "scissors");
  const powder = processing * 0.1;
  const sellPowder = recover && powder > 0;
  const missing = rows.filter(row => row.total === null).map(row => row.key);
  if (sellPowder && prices.purple == null) missing.push("purple");
  const ratio = (100 - fee) / 100;
  const credit = !sellPowder ? 0 : prices.purple == null ? null : powder * prices.purple * ratio;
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
  return { mode, batches, quantity, attempts, need, baseTurns, processing, powder, plan, recipes, recipeCapacity, rows, missing,
    expense, credit, cost, revenue, net, profit, breakEven,
    roi: profit === null || !expense ? null : profit * 100 / expense };
}
