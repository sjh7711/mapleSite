import { EQUIPMENT_PRESETS } from "./starforce-equipment-presets.js";
import { names, products, shop } from "./craft-catalog.js";

export const worlds = ["미지정", "스카니아", "루나", "엘리시움", "크로아", "베라", "오로라",
  "레드", "유니온", "제니스", "이노시스", "아케인", "노바", "에오스", "핼리오스",
  "챌린저스1", "챌린저스2", "챌린저스3", "챌린저스4"];
const recipes = new Set(Object.values(products).map(p => p.recipe).filter(Boolean));
export const priceItems = {
  // 자석펫은 경매장 가격(억 메소)만 집계한다. 원더베리는 11개 묶음 기준이다.
  pet: new Map([
    ["wonderBerryAuctionBundleEokPrice", { name: "원더베리 11개", kind: "묶음" }],
    ["wonderBlackEokPrice", { name: "원더 블랙", kind: "재료" }],
    ["lunaSweetEokPrice", { name: "루나 스윗", kind: "재료" }],
    ["lunaDreamEokPrice", { name: "루나 드림", kind: "부산물" }],
    ["lunaKeyEokPrice", { name: "루나 크리스탈 키 (루크키)", kind: "부산물" }],
  ]),
  starforce: new Map(EQUIPMENT_PRESETS.filter(p => !p.npcSpare && !p.folded).map(p => {
    const group = EQUIPMENT_PRESETS.find(item => item.id === p.groupId);
    return [p.id, { name: group ? group.name + " · " + p.name : p.name, kind: "스페어" }];
  })),
  craft: new Map(Object.entries(names).filter(([key]) => !Object.hasOwn(shop,key) && key !== "scissors")
    .map(([key, name]) => [key, { name, kind: Object.hasOwn(products,key) && !products[key].intermediateOnly ? "완제품" : recipes.has(key) ? "레시피" : "재료" }])),
};
export function validPrice(tool, item, amount) {
  return Object.hasOwn(priceItems,tool) && priceItems[tool].has(item) &&
    Number.isSafeInteger(amount) && amount > 0 && amount <= (tool === "craft" ? 999999999999 : 1e14);
}

export function toMeso(tool, value) {
  if (tool === "craft") return /^\d{1,12}$/.test(value.replaceAll(",", "")) ? Number(value.replaceAll(",", "")) : null;
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(value)) return null;
  return Math.round(Number(value) * 1e8);
}
