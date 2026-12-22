import { names, products, intermediates, bossPotionBase, shop } from "./craft-catalog.js";

export const bookTypes = { none: "불필요", once: "1회용", day: "24시간", permanent: "영구 습득" };
export const compact = text => text.normalize("NFC").replace(/\s/g, "").toLowerCase();
const known = new Map(Object.entries(names).map(([id, name]) => [compact(name), id]));
const books = new Set(Object.values(products).map(p => p.recipe).filter(Boolean));
export const materialNames = Object.entries(names).filter(([id]) => !books.has(id) && id !== "scissors")
  .map(([, name]) => name);
export const bookNames = [...books].map(id => names[id]);
const materialKey = name => known.get(compact(name)) ?? "mat_" + encodeURIComponent(compact(name));
const bookKey = name => known.get(compact(name)) ?? "book_" + encodeURIComponent(compact(name));
export const isRecipeId = id => typeof id === "string" && /^custom_[a-f0-9]{32}$/.test(id);

function label(value, field) {
  const name = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60 || /[<>"'&\p{C}]/u.test(name))
    throw new RangeError(field + "을(를) 60자 이내의 올바른 이름으로 입력해 주세요.");
  return name;
}
function integer(value, max, field, min = 1) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new RangeError(field + " 입력 범위는 " + min + " ~ " + max + "입니다.");
  return value;
}

// 기본 품목은 고정된 시세 키를 사용하고 관리자가 저장한 변경분만 덮어쓴다.
export const baseRecipes = {
  ...products,
  ...Object.fromEntries(Object.entries(intermediates).map(([id, materials]) => [id, {
    name: names[id], group: "중간재", skill: materials.mold ? "채광" : "약초채집",
    yield: 1, fatigue: 1, success: 90, materials, intermediateOnly: true,
    byproduct: { name: names.purple, amount: 1, chance: 10 },
  }])),
  ...Object.fromEntries(["greatHero", "bossKiller"].map(id => [id, {
    ...bossPotionBase, name: names[id], group: "중간재", skill: "연금술 장인", intermediateOnly: true,
  }])),
};

export function recipeCopy(id) {
  const p = baseRecipes[id];
  return {
    name: p.name, group: p.group, skill: p.skill, yield: p.yield, fatigue: p.fatigue,
    success: p.success ?? 100, scissors: !!p.scissors, intermediateOnly: !!p.intermediateOnly,
    byproduct: p.byproduct ? { ...p.byproduct } : null,
    book: p.permanent ? "permanent" : p.duration ? "day" : p.recipe ? "once" : "none", bookName: names[p.recipe] ?? "",
    materials: Object.entries(p.materials).map(([key, amount]) =>
      ({ name: names[key], amount, price: shop[key] ?? null, source: "auto" })),
  };
}

const defaults = Object.fromEntries(Object.keys(baseRecipes).map(id => [id, recipeCopy(id)]));

export function buildCatalog(recipes) {
  const catalog = { products: {}, names: { ...names }, shop: { ...shop }, aliases: {} };
  const byName = new Map();
  const entries = Object.entries({ ...defaults, ...recipes });
  if (entries.length - Object.keys(defaults).length > 200)
    throw new RangeError("추가 레시피는 200개까지 등록할 수 있습니다.");
  for (const [id, item] of entries) {
    const original = Object.hasOwn(defaults, id);
    if (!original && !isRecipeId(id)) throw new RangeError("품목 번호를 확인해 주세요.");
    const name = label(item?.name, "품목명");
    const key = compact(name);
    if (original && (name !== defaults[id].name || !!item.intermediateOnly !== defaults[id].intermediateOnly))
      throw new RangeError("기본 품목의 이름과 종류는 변경할 수 없습니다.");
    const existing = known.get(key);
    if (byName.has(key) || (!original && (books.has(existing) || existing === "scissors" || Object.hasOwn(shop, existing))))
      throw new RangeError("이미 등록된 품목명입니다.");
    // 기존 일반 재료에 제작법을 추가해도 저장된 시세 키를 재사용한다.
    const priceId = existing ?? id;
    byName.set(key, priceId);
    catalog.names[priceId] = name;
    if (!existing) catalog.aliases[priceId] = materialKey(name);
  }
  const itemKey = name => byName.get(compact(name)) ?? materialKey(name);
  const recipeNames = new Set(bookNames.map(compact));
  for (const [, item] of entries) {
    if (item.book !== "none") recipeNames.add(compact(label(item.bookName, "레시피명")));
  }
  for (const [, item] of entries) {
    const id = itemKey(item.name);
    const product = {
      name: catalog.names[id], group: label(item.group, "분류"), skill: label(item.skill, "제작 기술"),
      yield: integer(item.yield, 9999, "생산 수량"), fatigue: integer(item.fatigue, 500, "피로도"),
      success: integer(item.success, 100, "성공률", 10), scissors: item.scissors, materials: {},
      intermediateOnly: item.intermediateOnly ?? false, links: [],
    };
    if (typeof product.intermediateOnly !== "boolean" || typeof item.scissors !== "boolean" ||
        typeof item.book !== "string" || !Object.hasOwn(bookTypes, item.book))
      throw new RangeError("품목 종류와 레시피, 가위 설정을 확인해 주세요.");
    if (item.book !== "none") {
      const name = label(item.bookName, "레시피명");
      const key = bookKey(name);
      if ((known.has(compact(name)) && !books.has(key)) || byName.has(compact(name)))
        throw new RangeError("레시피명과 품목명은 달라야 합니다.");
      product.recipe = key;
      catalog.names[key] ??= name;
      if (item.book === "day") product.duration = 24;
      if (item.book === "permanent") product.permanent = true;
    }
    if (!Array.isArray(item.materials) || !item.materials.length || item.materials.length > 24)
      throw new RangeError("재료를 1~24개 등록해 주세요.");
    for (const row of item.materials) {
      const name = label(row?.name, "재료명");
      const key = itemKey(name);
      if (key === id || key === "scissors" || recipeNames.has(compact(name)))
        throw new RangeError("완제품 자체나 레시피, 가위는 재료로 등록할 수 없습니다.");
      if (Object.hasOwn(product.materials, key)) throw new RangeError("중복된 재료가 있습니다. 수량을 합쳐 주세요.");
      product.materials[key] = integer(row.amount, 99999, "재료 수량");
      if (!["auto", "buy"].includes(row.source ?? "auto")) throw new RangeError("재료 조달 방식을 확인해 주세요.");
      if (row.source !== "buy" && byName.has(compact(name))) product.links.push(key);
      const price = row.price == null ? null : integer(row.price, 999999999999, "상점가", 0);
      if (Object.hasOwn(catalog.names, key) && (catalog.shop[key] ?? null) !== price)
        throw new RangeError(name + "의 상점가가 기존 설정과 다릅니다.");
      catalog.names[key] ??= name;
      if (price !== null) catalog.shop[key] = price;
    }
    product.intermediate = product.links.find(key => Object.hasOwn(intermediates, key)) ?? product.links[0];
    catalog.products[id] = product;
  }
  for (const [, item] of entries) {
    if (item.byproduct == null) continue;
    const name = label(item.byproduct.name, "부산물명");
    const key = itemKey(name);
    const chance = item.byproduct.chance;
    if (key === itemKey(item.name) || key === "scissors" || recipeNames.has(compact(name)))
      throw new RangeError("부산물 이름을 확인해 주세요.");
    if (!Number.isFinite(chance) || chance <= 0 || chance > 100) throw new RangeError("부산물 확률은 0% 초과 100% 이하입니다.");
    catalog.names[key] ??= name;
    catalog.products[itemKey(item.name)].byproduct = { key, amount: integer(item.byproduct.amount, 99999, "부산물 수량"), chance };
  }
  const visiting = new Set(), complete = new Set();
  function visit(id) {
    if (complete.has(id)) return;
    if (visiting.has(id)) throw new RangeError(catalog.names[id] + "의 제작법이 순환합니다. 연결된 재료를 구매 전용으로 바꿔 주세요.");
    visiting.add(id);
    catalog.products[id].links.forEach(visit);
    visiting.delete(id);
    complete.add(id);
  }
  Object.keys(catalog.products).forEach(visit);
  return catalog;
}
