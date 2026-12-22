// 가격은 개당 메소. NPC 기본가 이외의 값은 시세를 입력하기 전까지 미정이다.
export const shop = { bottle: 800, flask: 1000, mold: 1000, polish: 50000 };

export const names = {
  bottle: "최고급 포션 빈 병", flask: "최고급 허브오일병", mold: "최고급 거푸집", polish: "최고급 연마제",
  seed: "쥬니퍼베리 씨앗", flower: "쥬니퍼베리 꽃", ore: "지혜의 크리스탈 원석",
  seedOil: "쥬니퍼베리 씨앗 오일", flowerOil: "쥬니퍼베리 꽃 오일", wisdom: "지혜의 크리스탈",
  crystal: "최상급 아이템 결정", stone: "현자의 돌", black: "마법의 가루(검정)", purple: "마법의 가루(보라)",
  time: "뒤틀린 시간의 정수", spell: "상급 주문의 정수", magic: "마력 결정", origin: "태초의 정수",
  chaos: "혼돈의 파편", shard: "시간 조각", dream: "꿈의 돌", scissors: "플래티넘 카르마의 가위",
  lithium: "리튬", lithiumOre: "리튬의 원석", bossKiller: "보스 킬러의 비약",
  greatHero: "대영웅의 비약", hyssopOil: "히솝 꽃 오일", hyssop: "히솝 꽃",
  twilight: "황혼의 정수", radiant: "영롱한 황혼의 정수",
  wealthRecipe: "재물 획득의 비약 제작 레시피",
};

export const intermediates = {
  seedOil: { seed: 6, flask: 1 },
  hyssopOil: { hyssop: 6, flask: 1 },
  flowerOil: { flower: 6, flask: 1 },
  wisdom: { ore: 6, mold: 1 },
  lithium: { lithiumOre: 6, mold: 1 },
};

const alchemy = { group: "비약", skill: "연금술 10", fatigue: 5, duration: 24 };
const meister = { group: "장신구", skill: "장신구 제작 명장", yield: 1, fatigue: 100 };
const common = { polish: 50, magic: 100, stone: 35 };

export const bossPotionBase = {
  yield: 2, fatigue: 5, materials: { hyssopOil: 10, bottle: 1, magic: 10, time: 15, twilight: 3 },
};

const advancedPotion = (name, base) => ({
  group: "비약", name, skill: "연금술 명장", yield: 2, fatigue: 10,
  materials: { [base]: 1, hyssopOil: 10, spell: 1, radiant: 1 },
});
const stats = [
  ["str", "힘", "wisdom"], ["dex", "민첩", "lithium"],
  ["int", "지능", "wisdom"], ["luk", "행운", "lithium"],
];

export const products = {
  small: { ...alchemy, name: "소형 재물 획득의 비약", yield: 6, recipe: "wealthRecipe",
    materials: { seedOil: 5, crystal: 2, stone: 1, bottle: 1 } },
  wealth: { ...alchemy, name: "재물 획득의 비약", yield: 3, recipe: "wealthRecipe",
    materials: { seedOil: 10, crystal: 3, stone: 1, bottle: 1 } },
  hero: { ...alchemy, name: "전설의 영웅 비약", yield: 3, recipe: "heroRecipe",
    materials: { flowerOil: 10, crystal: 5, stone: 2, bottle: 1 } },
  advancedHero: advancedPotion("고급 대영웅의 비약", "greatHero"),
  advancedBossKiller: advancedPotion("고급 보스 킬러의 비약", "bossKiller"),
  ...Object.fromEntries(stats.map(([base, stat, mineral]) => {
    const id = "enhanced" + base[0].toUpperCase() + base.slice(1);
    return [id, { group: "향상된 10단계 물약", name: "향상된 10단계 " + stat + "의 물약",
      skill: "연금술 10", yield: 5, fatigue: 5, recipe: id + "Recipe", permanent: true,
      materials: { [base]: 5, [mineral]: 1 } }];
  })),
  dominator: { group: "장신구", name: "도미네이터 펜던트", skill: "장신구 제작 10", yield: 1, fatigue: 5,
    recipe: "dominatorRecipe", scissors: true,
    materials: { origin: 5, chaos: 20, shard: 40, wisdom: 10, stone: 10, polish: 10 } },
  ring: { ...meister, name: "마이스터링", materials: { time: 800, origin: 1, spell: 150, ...common } },
  earring: { ...meister, name: "마이스터 이어링", materials: { time: 600, chaos: 10, spell: 150, ...common } },
  shoulder: { ...meister, name: "마이스터 숄더", materials: { time: 700, dream: 50, spell: 100, ...common } },
  whetstone: { group: "기타", name: "마법의 숫돌", skill: "장비 제작 장인", yield: 1, fatigue: 10,
    materials: { crystal: 10, spell: 10, time: 10 } },
  // 일반 물약의 기존 시세와 레시피 키는 그대로 중간재에 사용한다.
  ...Object.fromEntries(stats.map(([id, stat]) => [id, {
    ...alchemy, group: "중간재", intermediateOnly: true, name: "10단계 " + stat + "의 물약",
    yield: 5, recipe: id + "Recipe", materials: { flowerOil: 3, purple: 3, bottle: 5 },
  }])),
};

for (const [id, product] of Object.entries(products)) {
  names[id] = product.name;
  if (product.recipe) names[product.recipe] ??= product.name + " 제작 레시피";
  product.intermediate = Object.keys(product.materials).find(key => key in intermediates);
}

export function readPrices(data, catalog = { names, shop }) {
  const prices = { ...catalog.shop };
  // 추가 품목을 잠시 불러오지 못해도 개인 시세와 저장 슬롯은 유지한다.
  const customKeys = Object.keys(data ?? {}).filter(key => /^(?:custom_[a-f0-9]{32}|(?:mat|book)_[^\s]{1,725})$/.test(key));
  for (const id of [...Object.keys(catalog.names), ...customKeys]) {
    const value = data?.[id];
    if (Number.isSafeInteger(value) && value >= 0 && value <= 999999999999) prices[id] = value;
    if (value === null && (Object.hasOwn(catalog.shop, id) || id.startsWith("mat_"))) prices[id] = null;
  }
  // 새 제작법이 붙기 전에 입력한 재료 시세도 프리셋과 현재 시세에서 이어 쓴다.
  for (const [product, material] of Object.entries(catalog.aliases ?? {})) {
    if (!Object.hasOwn(data ?? {}, product) && Object.hasOwn(prices, material)) prices[product] = prices[material];
  }
  return prices;
}
