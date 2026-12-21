import { names, products, intermediates, shop } from "./craft-catalog.js";

export const bookTypes = { none: "불필요", once: "1회용", day: "24시간" };
const compact = text => text.normalize("NFC").replace(/\s/g, "").toLowerCase();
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

export function recipeCopy(id) {
  const p = products[id];
  return {
    name: p.name, group: p.group, skill: p.skill, yield: p.yield, fatigue: p.fatigue,
    success: p.success ?? 100, scissors: !!p.scissors,
    book: p.duration ? "day" : p.recipe ? "once" : "none", bookName: names[p.recipe] ?? "",
    materials: Object.entries(p.materials).map(([key, amount]) =>
      ({ name: names[key], amount, price: shop[key] ?? null })),
  };
}

// 공유되는 재료는 품목마다 다른 가격으로 중복 등록하지 않는다.
export function buildCatalog(recipes) {
  const catalog = { products: { ...products }, names: { ...names }, shop: { ...shop } };
  const byName = new Map();
  const entries = Object.entries(recipes);
  if (entries.length > 200) throw new RangeError("추가 레시피는 200개까지 등록할 수 있습니다.");
  for (const [id, item] of entries) {
    if (!isRecipeId(id)) throw new RangeError("품목 번호를 확인해 주세요.");
    const name = label(item?.name, "품목명");
    const key = compact(name);
    if (known.has(key) || byName.has(key)) throw new RangeError("이미 등록된 품목명입니다.");
    byName.set(key, id);
    catalog.names[id] = name;
  }
  for (const [id, item] of entries) {
    const product = {
      name: catalog.names[id], group: label(item.group, "분류"), skill: label(item.skill, "제작 기술"),
      yield: integer(item.yield, 9999, "생산 수량"), fatigue: integer(item.fatigue, 500, "피로도"),
      success: integer(item.success, 100, "성공률", 10), scissors: item.scissors, materials: {},
    };
    if (typeof item.scissors !== "boolean" || typeof item.book !== "string" || !Object.hasOwn(bookTypes, item.book))
      throw new RangeError("레시피와 가위 설정을 확인해 주세요.");
    if (item.book !== "none") {
      const name = label(item.bookName, "레시피명");
      const key = bookKey(name);
      if ((known.has(compact(name)) && !books.has(key)) || byName.has(compact(name)))
        throw new RangeError("레시피명과 품목명은 달라야 합니다.");
      product.recipe = key;
      catalog.names[key] ??= name;
      if (item.book === "day") product.duration = 24;
    }
    if (!Array.isArray(item.materials) || !item.materials.length || item.materials.length > 24)
      throw new RangeError("재료를 1~24개 등록해 주세요.");
    for (const row of item.materials) {
      const name = label(row?.name, "재료명");
      const key = byName.get(compact(name)) ?? materialKey(name);
      if (key === id || key === "scissors" || books.has(key) || key === product.recipe ||
          (product.recipe && compact(name) === compact(catalog.names[product.recipe])))
        throw new RangeError("완제품 자체나 레시피, 가위는 재료로 등록할 수 없습니다.");
      if (Object.hasOwn(product.materials, key)) throw new RangeError("중복된 재료가 있습니다. 수량을 합쳐 주세요.");
      product.materials[key] = integer(row.amount, 99999, "재료 수량");
      if (Object.hasOwn(intermediates, key)) {
        if (product.intermediate) throw new RangeError("직접 가공할 수 있는 중간재는 한 종류만 선택해 주세요.");
        product.intermediate = key;
      }
      const price = row.price == null ? null : integer(row.price, 999999999999, "상점가", 0);
      if (Object.hasOwn(catalog.names, key) && (catalog.shop[key] ?? null) !== price)
        throw new RangeError(name + "의 상점가가 기존 설정과 다릅니다.");
      catalog.names[key] ??= name;
      if (price !== null) catalog.shop[key] = price;
    }
    catalog.products[id] = product;
  }
  return catalog;
}
