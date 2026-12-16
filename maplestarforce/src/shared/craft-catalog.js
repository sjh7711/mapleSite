// 가격은 개당 메소. NPC 기본가 이외의 값은 시세를 입력하기 전까지 미정이다.
export const shop = { bottle: 800, flask: 1000, mold: 1000, polish: 50000 };

export const names = {
  bottle: "최고급 포션 빈 병", flask: "최고급 허브오일병", mold: "최고급 거푸집", polish: "최고급 연마제",
  seed: "쥬니퍼베리 씨앗", flower: "쥬니퍼베리 꽃", ore: "지혜의 크리스탈 원석",
  seedOil: "쥬니퍼베리 씨앗 오일", flowerOil: "쥬니퍼베리 꽃 오일", wisdom: "지혜의 크리스탈",
  crystal: "최상급 아이템 결정", stone: "현자의 돌", black: "마법의 가루(검정)", purple: "마법의 가루(보라)",
  time: "뒤틀린 시간의 정수", spell: "상급 주문의 정수", magic: "마력 결정", origin: "태초의 정수",
  chaos: "혼돈의 파편", shard: "시간 조각", dream: "꿈의 돌", scissors: "플래티넘 카르마의 가위",
  wealthRecipe: "재물 획득의 비약 제작 레시피",
};

export const intermediates = {
  seedOil: { seed: 6, flask: 1 },
  flowerOil: { flower: 6, flask: 1 },
  wisdom: { ore: 6, mold: 1 },
};

const alchemy = { group: "비약", skill: "연금술 10", fatigue: 5, duration: 24 };
const meister = { group: "장신구", skill: "장신구 제작 명장", yield: 1, fatigue: 100 };
const common = { polish: 50, magic: 100, stone: 35 };

export const products = {
  small: { ...alchemy, name: "소형 재물 획득의 비약", yield: 6, recipe: "wealthRecipe",
    materials: { seedOil: 5, crystal: 2, stone: 1, bottle: 1 } },
  wealth: { ...alchemy, name: "재물 획득의 비약", yield: 3, recipe: "wealthRecipe",
    materials: { seedOil: 10, crystal: 3, stone: 1, bottle: 1 } },
  hero: { ...alchemy, name: "전설의 영웅 비약", yield: 3, recipe: "heroRecipe",
    materials: { flowerOil: 10, crystal: 5, stone: 2, bottle: 1 } },
  ...Object.fromEntries(["힘", "민첩", "지능", "행운"].map((stat, i) => {
    const id = ["str", "dex", "int", "luk"][i];
    return [id, { ...alchemy, group: "10단계 물약", name: "10단계 " + stat + "의 물약", yield: 5,
      recipe: id + "Recipe", materials: { flowerOil: 3, black: 3, bottle: 5 } }];
  })),
  dominator: { group: "장신구", name: "도미네이터 펜던트", skill: "장신구 제작 10", yield: 1, fatigue: 5,
    recipe: "dominatorRecipe", scissors: true,
    materials: { origin: 5, chaos: 20, shard: 40, wisdom: 10, stone: 10, polish: 10 } },
  ring: { ...meister, name: "마이스터링", materials: { time: 800, origin: 1, spell: 150, ...common } },
  earring: { ...meister, name: "마이스터 이어링", materials: { time: 600, chaos: 10, spell: 150, ...common } },
  shoulder: { ...meister, name: "마이스터 숄더", materials: { time: 700, dream: 50, spell: 100, ...common } },
  whetstone: { group: "기타", name: "마법의 숫돌", skill: "장비 제작 장인", yield: 1, fatigue: 10,
    materials: { crystal: 10, spell: 10, time: 10 } },
};

for (const [id, product] of Object.entries(products)) {
  names[id] = product.name;
  if (product.recipe) names[product.recipe] ??= product.name + " 제작 레시피";
  product.intermediate = Object.keys(product.materials).find(key => key in intermediates);
}

export function readPrices(data) {
  const prices = { ...shop };
  for (const id of Object.keys(names)) {
    const value = data?.[id];
    if (Number.isSafeInteger(value) && value >= 0 && value <= 999999999999) prices[id] = value;
    if (value === null && Object.hasOwn(shop, id)) prices[id] = null;
  }
  return prices;
}
