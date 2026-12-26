import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  POTENTIAL_PAGE_TARGETS,
  calculatePotentialExpected,
  calculatePrimePotentialExpected,
  getPotentialSuccessCombinations,
  encodeExactPotentialTargetType,
  getAvailablePotentialTargetTypes,
  getPotentialBossTargetType,
} from "maple-core/potential";
import {
  ADDITIONAL_TARGET_TYPE_ORDER,
  DEFAULT_TARGET_CHANCE_PERCENT,
  PRIORITY_POTENTIAL_TARGET_TYPES,
  TARGET_CHANCE_DEFAULT_REVISION,
  formatPotentialTargetSummary,
  getPotentialTargetInfo,
  getPotentialTargetTypesForRow,
  isCompletePotentialTarget,
  mergePotentialTargets,
  migratePotentialTargetChanceDefault,
  normalizePotentialTargetChance,
  orderFirstLineOptions,
  orderPrimeAttackTargets,
  primeAttackPriority,
  orderPotentialTargetTypes,
  cachePotentialResults,
  ignoreDefenseChangesResult,
  potentialBossCalculationOptions,
  shouldShowPotentialIgnoreDefense,
  summarizePotentialTargetEquivalents,
} from "../src/shared/potential-target-ui.js";

const ADDITIONAL_NUMERIC_TARGETS = [
  "str-flat",
  "dex-flat",
  "int-flat",
  "luk-flat",
  "all-stat-flat",
  "str-per-nine",
  "dex-per-nine",
  "int-per-nine",
  "luk-per-nine",
  "attack-power-flat",
  "magic-power-flat",
  "damage",
  "critical-rate",
  "hp-flat",
  "auto-steal",
];

async function potentialTables(file = "additional-legendary-6-120.json") {
  const base = new URL("../public/potential-tables/", import.meta.url);
  const [index, packed] = await Promise.all([
    readFile(new URL("index.json", base), "utf8").then(JSON.parse),
    readFile(new URL(file, base), "utf8")
      .then(JSON.parse),
  ]);
  return packed.map((line) =>
    line.map(([nameIndex, probability]) => ({
      name: index.names[nameIndex],
      probability,
    })),
  );
}

test("평균 모드를 명시적으로 저장하고 사용자가 고른 확률을 보존한다", () => {
  assert.equal(
    DEFAULT_TARGET_CHANCE_PERCENT,
    Math.round((1 - Math.exp(-1)) * 10_000) / 100,
  );
  const migratedLegacyDefault = migratePotentialTargetChanceDefault({
    targetChancePercent: 50,
  });
  assert.deepEqual(migratedLegacyDefault, {
    targetChanceAverage: true,
    targetChancePercent: 63.21,
    targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
  });
  assert.deepEqual(
    migratePotentialTargetChanceDefault(migratedLegacyDefault),
    migratedLegacyDefault,
  );
  assert.deepEqual(migratePotentialTargetChanceDefault({}), {
    targetChanceAverage: true,
    targetChancePercent: 63.21,
    targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
  });
  assert.deepEqual(
    migratePotentialTargetChanceDefault({ targetChancePercent: 73.45 }),
    {
      targetChanceAverage: false,
      targetChancePercent: 73.45,
      targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
    },
  );
  assert.deepEqual(
    migratePotentialTargetChanceDefault({
      targetChancePercent: 50,
      targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
    }),
    {
      targetChanceAverage: false,
      targetChancePercent: 50,
      targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
    },
  );
  assert.equal(migratePotentialTargetChanceDefault({ targetChancePercent: 63.21, targetChanceAverage: false }).targetChanceAverage, false);
  assert.equal(migratePotentialTargetChanceDefault({ targetChancePercent: 53.44, targetChanceAverage: true }).targetChanceAverage, true);
  assert.equal(normalizePotentialTargetChance(undefined), 63.21);
  assert.equal(normalizePotentialTargetChance(120), 99.99);
});

test("잠재·에디·자석펫 목표 확률 입력은 소수와 % 자리를 함께 확보한다", async () => {
  const [potentialPage, petPage, reachControl, css] = await Promise.all([
    readFile(new URL("../src/shared/potential-page.js", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/pet.js", import.meta.url), "utf8"),
    readFile(new URL("../src/shared/reach-control.js", import.meta.url), "utf8"),
    readFile(new URL("../src/calculator.css", import.meta.url), "utf8"),
  ]);

  for (const source of [potentialPage, petPage]) {
    assert.match(source, /createReachChanceControl\(\{/u);
  }
  assert.match(reachControl, /element\("span", "reach-control__number"\)/);
  assert.match(reachControl, /element\("span", "reach-control__unit", "%"\)/);
  assert.match(
    css,
    /\.page--calculator \.reach-control__inputs\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) clamp\(7\.5rem, 12vw, 8rem\);/s,
  );
  assert.match(
    css,
    /\.page--calculator \.reach-control__number\s*\{[^}]*min-width:\s*7\.5rem;/s,
  );
  assert.match(
    css,
    /\.page--calculator \.reach-control__number input\s*\{[^}]*min-width:\s*7\.5rem;[^}]*padding-right:\s*2rem;[^}]*appearance:\s*textfield;/s,
  );
  assert.match(
    css,
    /\.page--calculator \.reach-control__unit\s*\{[^}]*right:\s*0\.75rem;/s,
  );
});

test("에디셔널 신규 수치 목표를 빠짐없이 표시 순서에 포함한다", () => {
  for (const type of ADDITIONAL_NUMERIC_TARGETS) {
    assert.ok(
      ADDITIONAL_TARGET_TYPE_ORDER.includes(type),
      `${type} 표시 순서가 필요합니다.`,
    );
  }
});

test("프에큐 현재 첫 줄을 화에큐와 같은 옵션 종류 순서로 표시한다", () => {
  const names = [
    "최대 MP +8%", "올스탯 +6%", "STR +8%", "마력 +12",
    "공격력 +9%", "DEX +8%", "STR +6%", "스킬 재사용 대기시간 -1초",
  ];
  const targetTypes = orderPotentialTargetTypes(
    getAvailablePotentialTargetTypes([names.map((name) => ({ name }))], { system: "additional" }),
    { system: "additional" },
  );
  assert.deepEqual(orderFirstLineOptions(names, targetTypes, "additional"), [
    "공격력 +9%", "스킬 재사용 대기시간 -1초", "STR +8%", "STR +6%", "DEX +8%",
    "올스탯 +6%", "마력 +12", "최대 MP +8%",
  ]);
});

test("에디셔널 목표를 mesu 유효 옵션 순서로 정렬한다", () => {
  const input = [
    "unknown-future-target",
    "critical-rate",
    "attack-power-flat",
    "str-per-nine",
    "str-flat",
    "str-percent",
    "stat-equivalent",
  ];

  assert.deepEqual(
    orderPotentialTargetTypes(input, { system: "additional" }),
    [
      "critical-rate",
      "stat-equivalent",
      "str-percent",
      "str-per-nine",
      "str-flat",
      "attack-power-flat",
      "unknown-future-target",
    ],
  );
  assert.deepEqual(
    orderPotentialTargetTypes(input, { system: "regular" }),
    [
      "critical-rate",
      "unknown-future-target",
      "str-per-nine",
      "str-flat",
      "str-percent",
      "stat-equivalent",
      "attack-power-flat",
    ],
  );
});

test("잠재와 에디셔널의 주요 특수 옵션을 목록 위에 같은 순서로 배치한다", () => {
  const requested = [
    "attack-power-percent",
    "magic-power-percent",
    "boss-damage",
    "ignore-defense",
    "damage",
    "cooldown",
    "critical-damage",
    "critical-rate",
  ];
  const input = [
    "stat-equivalent",
    "critical-rate",
    "critical-damage",
    "str-percent",
    "cooldown",
    "damage",
    "ignore-defense",
    "boss-damage",
    "magic-power-percent",
    "attack-power-percent",
  ];

  assert.deepEqual(PRIORITY_POTENTIAL_TARGET_TYPES, requested);
  assert.deepEqual(
    orderPotentialTargetTypes(input, { system: "regular" }).slice(0, 8),
    requested,
  );
  assert.deepEqual(
    orderPotentialTargetTypes(input, { system: "additional" }).slice(0, 8),
    requested,
  );
});

test("일반 잠재는 데미지·크리티컬 확률과 공격력·마력만 추가로 노출한다", () => {
  const tables = [
    [
      { name: "STR +32", probability: 10 },
      { name: "올스탯 +10", probability: 10 },
      { name: "최대 HP +600", probability: 10 },
      { name: "공격력 +32", probability: 10 },
      { name: "마력 +32", probability: 10 },
    ],
    [
      { name: "데미지 +13%", probability: 50 },
      { name: "크리티컬 확률 +13%", probability: 50 },
    ],
  ];
  const available = getAvailablePotentialTargetTypes(tables, {
    part: 1,
    system: "regular",
  });

  for (const type of [
    "damage",
    "critical-rate",
    "attack-power-flat",
    "magic-power-flat",
  ]) {
    assert.ok(available.includes(type), `${type} 일반 잠재 목표가 누락됐습니다.`);
  }
  for (const type of [
    "str-flat",
    "dex-flat",
    "int-flat",
    "luk-flat",
    "all-stat-flat",
    "hp-flat",
    "str-per-nine",
  ]) {
    assert.ok(!available.includes(type), `${type} 고정 수치가 노출됐습니다.`);
  }

  const ordered = orderPotentialTargetTypes(available, { system: "regular" });
  assert.deepEqual(ordered.slice(-2), [
    "attack-power-flat",
    "magic-power-flat",
  ]);
});

test("잠재와 에디셔널의 장비 부위 목록은 한벌옷을 마지막에 둔다", async () => {
  const source = await readFile(
    new URL("../src/shared/potential-page.js", import.meta.url),
    "utf8",
  );

  assert.match(source, /left\.label === "한벌옷"/u);
  assert.match(source, /right\.label === "한벌옷"/u);
});

test("잠재와 에디셔널 목표 옵션은 각 줄을 바로 선택 해제할 수 있다", async () => {
  const [source, component, css] = await Promise.all([
    readFile(new URL("../src/shared/potential-page.js", import.meta.url), "utf8"),
    readFile(new URL("../src/shared/searchable-select.js", import.meta.url), "utf8"),
    readFile(new URL("../src/style.css", import.meta.url), "utf8"),
  ]);

  assert.match(source, /placeholder: "옵션 검색",\s*clearable: true/u);
  assert.match(source, /\{ value: "", label: "없음" \}/u);
  assert.match(source, /target\.type = value;\s*target\.value = "";/u);
  assert.doesNotMatch(source, /CLEAR_TARGET_VALUE/u);
  assert.match(component, /clear\.addEventListener\("pointerdown"[\s\S]*event\.stopPropagation\(\)/u);
  assert.match(component, /clear\.addEventListener\("click"[\s\S]*setOpen\(false\)[\s\S]*onChange\(""\)/u);
  assert.match(css, /\.search-select__clear\s*\{[^}]*opacity:\s*0\.32;/su);
  assert.match(css, /\.search-select__clear:hover[^{]*\{[^}]*opacity:\s*0\.95;/su);
});

test("잠재와 에디셔널 목표 도달 확률은 평균으로 보기로 되돌린다", async () => {
  const [source, component] = await Promise.all([
    readFile(new URL("../src/shared/potential-page.js", import.meta.url), "utf8"),
    readFile(new URL("../src/shared/reach-control.js", import.meta.url), "utf8"),
  ]);
  const control = source.slice(
    source.indexOf("function reachChanceSection("),
    source.indexOf("function resultCard("),
  );

  assert.match(control, /createReachChanceControl\(\{/u);
  assert.match(control, /averageValue: averageChance/u);
  assert.match(control, /average: state.targetChanceAverage/u);
  assert.match(control, /average: formatAttempts\(plan\.expectedAttempts\)/u);
  assert.match(control, /if \(average\) comparison\.update\(null\)/u);
  assert.match(component, /"평균으로 보기"/u);
  assert.doesNotMatch(component, /"초기화"/u);
  assert.match(component, /modeStatus\.hidden = !averageMode/u);
  assert.match(component, /reset\.hidden = averageMode/u);
});

test("공식 원문 잡옵은 화면 목표로 다시 노출하지 않는다", () => {
  const optionName = "공격 시 3% 확률로 47의 HP 회복";
  const type = encodeExactPotentialTargetType(optionName);

  assert.equal(getPotentialTargetInfo(type), null);
  assert.equal(isCompletePotentialTarget({ type, value: "" }), false);
  assert.equal(isCompletePotentialTarget({ type, value: "1" }), false);
  assert.equal(isCompletePotentialTarget({ type, value: "3" }), false);
  assert.equal(isCompletePotentialTarget({ type, value: "4" }), false);
  assert.equal(isCompletePotentialTarget({ type, value: "1.5" }), false);
});

test("화면 라벨은 고정 표현 없이 % 유무로 수치 옵션을 구분한다", () => {
  assert.deepEqual(
    Object.fromEntries([
      "str-flat",
      "str-percent",
      "all-stat-flat",
      "all-stat-percent",
      "attack-power-flat",
      "attack-power-percent",
    ].map((type) => [type, POTENTIAL_PAGE_TARGETS[type].label])),
    {
      "str-flat": "STR",
      "str-percent": "STR%",
      "all-stat-flat": "올스탯",
      "all-stat-percent": "올스탯%",
      "attack-power-flat": "공격력",
      "attack-power-percent": "공격력%",
    },
  );
  assert.ok(
    Object.values(POTENTIAL_PAGE_TARGETS).every(({ label }) =>
      !label.includes("고정") && !/\bMP\b/i.test(label)
    ),
  );
});

test("세트 환산은 캐릭터 이름과 환산 가능한 합계 및 제외한 목표를 표시한다", () => {
  assert.equal(
    summarizePotentialTargetEquivalents([
      { label: "INT 8%", mainStatPercent: 8, attackPercent: 1.5 },
      { label: "크리티컬 확률 10%", mainStatPercent: null, attackPercent: null },
    ], "말랑신쫑"),
    "말랑신쫑 기준 환산 · 주스탯 8%급 · 공/마 1.5%급 · 환산 제외: 크리티컬 확률 10%",
  );
  assert.equal(
    summarizePotentialTargetEquivalents([
      { label: "방어력 12%", mainStatPercent: null, attackPercent: null },
    ], "말랑신쫑"),
    "말랑신쫑 기준 환산 · 환산 가능한 조건 없음 · 환산 제외: 방어력 12%",
  );
});

test("캐릭터 정보가 없어도 에디셔널 직접 목표를 고를 수 있다", () => {
  const availableTargetTypes = [
    "stat-equivalent",
    "str-flat",
    "str-per-nine",
    "attack-power-flat",
    "damage",
  ];
  const targets = [
    { type: "", value: "" },
    { type: "", value: "" },
    { type: "", value: "" },
  ];

  assert.deepEqual(
    getPotentialTargetTypesForRow({
      availableTargetTypes,
      targets,
      index: 0,
      hasProfile: false,
    }),
    ["str-flat", "str-per-nine", "attack-power-flat", "damage"],
  );
});

test("주스탯%급은 캐릭터 정보가 있을 때 첫 줄에만 허용한다", () => {
  const availableTargetTypes = ["stat-equivalent", "str-flat", "damage"];
  const targets = [
    { type: "stat-equivalent", value: "12" },
    { type: "", value: "" },
    { type: "", value: "" },
  ];

  assert.deepEqual(
    getPotentialTargetTypesForRow({
      availableTargetTypes,
      targets,
      index: 0,
      hasProfile: true,
    }),
    availableTargetTypes,
  );
  assert.deepEqual(
    getPotentialTargetTypesForRow({
      availableTargetTypes,
      targets,
      index: 1,
      hasProfile: true,
    }),
    [],
  );
});

test("공·마 환산 목표는 선택 항목과 결과에서 같은 표기를 사용한다", () => {
  const type = "boss-attack-equivalent";
  assert.equal(getPotentialTargetInfo(type).label, "공/마% 급");
  assert.equal(getPotentialTargetInfo(type).unit, "% 급");
  assert.equal(formatPotentialTargetSummary({ type, value: 21 }), "공/마 21% 급");
  assert.equal(formatPotentialTargetSummary({ type: "attack-power-percent", value: 21 }), "공격력 21%");
  assert.equal(formatPotentialTargetSummary({ type: "str-percent", value: 21 }), "STR 21%");
});

const defenseProfile = {
  mainStat: "STR", subStat: "DEX", attackType: "attack", characterLevel: 290,
  statEquivalence: {
    flatMainStatToPercent: 0.1, attackToMainStat: 3, allStatPercentToMainPercent: 1.1,
    attackPercentToMainPercent: 3, bossDamageToMainPercent: 0.25,
    oneMainPercentRelative: 0.01, currentIgnoreDefense: 0.96,
  },
};

function showDefense(targetSets, options = {}) {
  return shouldShowPotentialIgnoreDefense({
    part: 1, profile: defenseProfile, availableTargetTypes: ["ignore-defense", "attack-power-percent"],
    targetSets, showEquivalence: false, changesResult: () => true, ...options,
  });
}

test("공격력·마력·보공을 직접 지정하면 %급 표시와 관계없이 방무 스위치를 숨긴다", () => {
  for (const type of ["attack-power-percent", "magic-power-percent", "attack-percent"]) {
    const sets = [[{ type, value: 21 }, { type: "boss-damage", value: 30 }]];
    assert.equal(showDefense(sets), false);
    assert.equal(showDefense(sets, { showEquivalence: true }), false);
  }
  assert.equal(showDefense([
    [{ type: "boss-damage", value: 75 }, { type: "damage", value: 12 }],
    [{ type: "boss-damage", value: 75 }, { type: "attack-power-percent", value: 12 }],
  ]), false);
});

test("공·마%급 목표는 여러 세트 중 하나에만 있어도 방무를 환산할 수 있을 때 스위치를 표시한다", () => {
  const sets = [[{ type: "damage", value: 12 }], [{ type: "boss-attack-equivalent", value: 21 }]];
  assert.equal(showDefense(sets), true);
  assert.equal(showDefense(sets, { part: 6 }), false);
  assert.equal(showDefense(sets, { profile: null }), false);
  assert.equal(showDefense(sets, { availableTargetTypes: ["attack-power-percent"] }), false);
  assert.equal(showDefense(sets, { profile: {
    ...defenseProfile, statEquivalence: { ...defenseProfile.statEquivalence, currentIgnoreDefense: 1 },
  } }), false);
});

test("방무 수치 목표는 %급 표시가 바뀔 때만 스위치가 필요하다", () => {
  const sets = [[{ type: "ignore-defense", value: 40 }]];
  assert.equal(showDefense(sets), false);
  assert.equal(showDefense(sets, { showEquivalence: true }), true);
  assert.equal(showDefense(sets, { showEquivalence: true, profile: null }), false);
  assert.equal(showDefense([[]], { showEquivalence: true }), false);
});

test("프라임은 첫 줄과 비교 기준을 반영하고 직접 옵션 비교에는 스위치를 숨긴다", () => {
  const sets = [[{ type: "boss-damage", value: 30 }]];
  const attack = { fixedFirstOption: "공격력 +12%" };
  const defense = { fixedFirstOption: "몬스터 방어율 무시 +40%" };
  assert.equal(showDefense(sets, attack), false);
  assert.equal(showDefense(sets, { ...attack, showEquivalence: true }), false);
  assert.equal(showDefense(sets, { ...attack, compareByGrade: true }), true);
  assert.equal(showDefense([[]], { ...attack, compareByGrade: true }), false);
  assert.equal(showDefense(sets, defense), false);
  assert.equal(showDefense(sets, { ...defense, showEquivalence: true }), true);
});

test("프라임 공격 장비는 고정 첫 줄 다음에 부위별 공·마%급을 제공한다", () => {
  const availableTargetTypes = ["stat-equivalent", "str-percent", "attack-power-percent"];
  const targets = [{ type: "", value: "" }, { type: "", value: "" }, { type: "", value: "" }];
  for (const part of [1, 2, 3]) {
    for (const system of ["regular", "additional"]) {
      const config = {
        targets, availableTargetTypes, part, system, firstTargetIndex: 1,
        bossTargetType: getPotentialBossTargetType(part),
      };
      assert.deepEqual(getPotentialTargetTypesForRow({ ...config, hasProfile: true, index: 0 }), []);
      assert.deepEqual(getPotentialTargetTypesForRow({ ...config, hasProfile: true, index: 1 }),
        ["boss-attack-equivalent", "str-percent", "attack-power-percent"]);
      assert.deepEqual(getPotentialTargetTypesForRow({ ...config, hasProfile: true, index: 2 }),
        ["str-percent", "attack-power-percent"]);
      assert.deepEqual(getPotentialTargetTypesForRow({ ...config, hasProfile: false, index: 1 }),
        ["str-percent", "attack-power-percent"]);
    }
  }
});

test("모자 에디셔널은 주스탯%급과 쿨타임 감소를 함께 선택할 수 있다", () => {
  const availableTargetTypes = ["stat-equivalent", "cooldown", "str-flat", "damage"];
  const targets = [
    { type: "stat-equivalent", value: "12" },
    { type: "cooldown", value: "1" },
    { type: "", value: "" },
  ];
  for (const index of [1, 2]) {
    const options = { availableTargetTypes, targets, index, hasProfile: true };
    assert.deepEqual(getPotentialTargetTypesForRow({ ...options, system: "additional", part: 6 }), ["cooldown"]);
    assert.deepEqual(getPotentialTargetTypesForRow({ ...options, system: "regular", part: 6 }), []);
    assert.deepEqual(getPotentialTargetTypesForRow({ ...options, system: "additional", part: 11 }), []);
    assert.deepEqual(getPotentialTargetTypesForRow({
      ...options, system: "additional", part: 6,
      availableTargetTypes: ["stat-equivalent", "str-flat"],
    }), []);
  }
});

test("모자 에디셔널의 환산·쿨타임 목표는 두 조건을 모두 만족해야 성공한다", () => {
  const tables = [
    [{ name: "스킬 재사용 대기시간 -1초", probability: 50 }, { name: "STR +12%", probability: 50 }],
    [{ name: "STR +6%", probability: 50 }, { name: "기타", probability: 50 }],
    [{ name: "STR +6%", probability: 50 }, { name: "기타", probability: 50 }],
  ];
  const targets = mergePotentialTargets([
    { type: "stat-equivalent", value: 12 }, { type: "cooldown", value: 1 },
  ]).map(({ type, value }) => ({ targetType: type, target: value }));
  const context = { tables, itemLevel: 200, grade: "legendary", system: "additional", mainStat: "STR", characterLevel: 285 };
  const combined = calculatePotentialExpected({ ...context, targetSets: [targets] });
  const statOnly = calculatePotentialExpected({ ...context, targets: targets.slice(0, 1) });
  const cooldownOnly = calculatePotentialExpected({ ...context, targets: targets.slice(1) });
  assert.equal(combined.rawProbability, 0.125);
  assert.equal(statOnly.rawProbability, 0.625);
  assert.equal(cooldownOnly.rawProbability, 0.5);
  const success = getPotentialSuccessCombinations({ ...context, targets });
  assert.equal(success.totalCount, 1);
  assert.deepEqual(success.combinations[0].scores, [12, 1]);
});

test("프에큐의 환산·쿨타임 조건은 재설정하는 두 줄에서 동시에 충족한다", () => {
  const tables = [
    [{ name: "STR +12%", probability: 100 }],
    [{ name: "스킬 재사용 대기시간 -1초", probability: 50 }, { name: "기타", probability: 50 }],
    [{ name: "STR +12%", probability: 50 }, { name: "기타", probability: 50 }],
  ];
  const result = calculatePrimePotentialExpected({
    tables, itemLevel: 200, grade: "legendary", system: "additional", mainStat: "STR", characterLevel: 285,
    targetSets: [[{ targetType: "stat-equivalent", target: 12 }, { targetType: "cooldown", target: 1 }]],
  });
  assert.equal(result.rawProbability, 0.25);
});

test("앞 칸의 공격력 목표를 다른 칸에서도 선택할 수 있다", () => {
  const availableTargetTypes = ["attack-power-percent", "boss-damage", "stat-equivalent"];
  const targets = [
    { type: "attack-power-percent", value: "12" },
    { type: "attack-power-percent", value: "9" },
    { type: "", value: "" },
  ];
  for (const index of [1, 2]) {
    assert.deepEqual(getPotentialTargetTypesForRow({ availableTargetTypes, targets, index, hasProfile: true }),
      ["attack-power-percent", "boss-damage"]);
  }
});

test("중복 목표는 입력을 보존하며 합산하고 방무는 중첩 공식으로 합친다", () => {
  const targets = [
    { type: "attack-power-percent", value: "12" },
    { type: "attack-power-percent", value: "9" },
    { type: "boss-damage", value: 30 },
    { type: "ignore-defense", value: 40 },
    { type: "ignore-defense", value: 40 },
    { type: "", value: "" },
    { type: "damage", value: "" },
  ];
  const saved = structuredClone(targets);
  assert.deepEqual(mergePotentialTargets(targets), [
    { type: "attack-power-percent", value: 21 },
    { type: "boss-damage", value: 30 },
    { type: "ignore-defense", value: 64 },
  ]);
  assert.deepEqual(targets, saved);
  assert.deepEqual(mergePotentialTargets(mergePotentialTargets(targets)), mergePotentialTargets(targets));
});

test("12%와 9%의 중복 입력은 21% 목표와 같은 확률이며 12% 한 줄만으로 성공하지 않는다", () => {
  const tables = [
    [{ name: "공격력 +12%", probability: 50 }, { name: "기타", probability: 50 }],
    [{ name: "공격력 +9%", probability: 50 }, { name: "기타", probability: 50 }],
    [{ name: "기타", probability: 100 }],
  ];
  const merged = mergePotentialTargets([
    { type: "attack-power-percent", value: 12 }, { type: "attack-power-percent", value: 9 },
  ]).map(({ type, value }) => ({ targetType: type, target: value }));
  const context = { tables, itemLevel: 200, grade: "legendary", mainStat: "STR" };
  const split = calculatePotentialExpected({ ...context, targets: merged });
  const total = calculatePotentialExpected({ ...context, targetType: "attack-power-percent", target: 21 });
  assert.equal(split.rawProbability, 0.25);
  assert.equal(split.probability, total.probability);
  assert.equal(split.expectedResets, total.expectedResets);
});

test("모든 성공 조건은 같은 행에서 오름차순과 내림차순을 선택한다", async () => {
  const [source, css] = await Promise.all([
    readFile(new URL("../src/shared/potential-page.js", import.meta.url), "utf8"),
    readFile(new URL("../src/calculator.css", import.meta.url), "utf8"),
  ]);

  assert.match(source, /statEquivalentSortDirection: "asc"/u);
  assert.match(
    source,
    /!\["asc", "desc"\]\.includes\(state\.statEquivalentSortDirection\)[\s\S]*state\.statEquivalentSortDirection = "asc"/u,
  );
  assert.match(source, /sortDirection: state\.statEquivalentSortDirection/u);
  assert.doesNotMatch(source, /if \(!hasStatEquivalentTarget\) return node;/u);
  assert.match(source, /chip\(\s*"오름차순"[\s\S]*chip\(\s*"내림차순"/u);
  assert.match(source, /aria-label", "성공 조건 정렬"/u);
  assert.match(source, /panel\.append\(node, sortControls\)/u);
  assert.match(
    css,
    /\.success-conditions-panel\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto;/su,
  );
  assert.match(
    css,
    /\.success-condition-sort\s*\{[^}]*grid-column:\s*2;[^}]*grid-row:\s*1;/su,
  );
  assert.match(css, /@media \(max-width: 620px\)[\s\S]*\.success-condition-sort \.chip/u);
});

test("성공 조건 상세는 확률표 재로딩 뒤에도 펼침 상태를 유지한다", async () => {
  const source = await readFile(
    new URL("../src/shared/potential-page.js", import.meta.url),
    "utf8",
  );

  assert.match(source, /successConditionsOpen: false/u);
  assert.match(
    source,
    /state\.successConditionsOpen = state\.successConditionsOpen === true/u,
  );
  assert.match(source, /node\.open = state\.successConditionsOpen/u);
  assert.match(
    source,
    /node\.addEventListener\("toggle", \(\) => \{\s*state\.successConditionsOpen = node\.open;\s*persist\(\);\s*\}\)/u,
  );
});

test("잠재·에디·통합 결과에서 중복 설명 문구를 표시하지 않는다", async () => {
  const [potentialPage, combinedPage] = await Promise.all([
    readFile(new URL("../src/shared/potential-page.js", import.meta.url), "utf8"),
    readFile(new URL("../src/shared/combined-potential-page.js", import.meta.url), "utf8"),
  ]);
  const source = `${potentialPage}\n${combinedPage}`;

  for (const copy of [
    "아래 옵션을 함께 얻으면 성공하며, 표시되지 않은 나머지 줄은 무관합니다.",
    "현재와 완전히 같은 결과를 제외한 조건부 확률을 적용합니다.",
    "여러 세트를 동시에 만족하는 조합도 한 번만 계산합니다.",
    "방어율 무시는 현재 캐릭터의 방무와 선택한 보스 방어율을 기준으로 환산합니다.",
    "추천한 목표를 윗잠과 아랫잠에서 각각 완성할 때의 합산 기댓값입니다.",
  ]) {
    assert.ok(!source.includes(copy), `제거한 설명이 다시 표시됩니다: ${copy}`);
  }
  assert.ok(!source.includes("tablesSavedAt"));
  assert.ok(!source.includes("formatSnapshotDate"));
});

test("에디셔널 모자는 유효 옵션을 남기고 MP·잡옵 목표를 숨긴다", async () => {
  const tables = await potentialTables();
  const available = getAvailablePotentialTargetTypes(tables, {
    part: 6,
    system: "additional",
  });

  for (const type of [
    "str-flat",
    "str-per-nine",
    "hp-flat",
    "attack-power-flat",
    "critical-damage",
    "meso",
    "drop",
  ]) {
    assert.ok(available.includes(type), `${type} 목표가 공식 모자 표에 있습니다.`);
  }
  for (const type of [
    "mp-percent",
    "mp-flat",
    "mp-cost-reduction",
    "defense-percent",
    "defense-flat",
    "speed",
    "jump",
    "healing-efficiency",
  ]) assert.ok(!available.includes(type), `${type} 잡옵이 노출됐습니다.`);
  assert.ok(!available.some((type) => type.startsWith("exact-option:")));
});

test("캐릭터 정보 없이 에디셔널 수치·레벨당 목표 확률을 계산한다", async () => {
  const tables = await potentialTables();
  for (const [targetType, target] of [
    ["str-flat", 20],
    ["str-per-nine", 2],
    ["attack-power-flat", 16],
    ["hp-flat", 300],
  ]) {
    const result = calculatePotentialExpected({
      tables,
      targetSets: [[{ targetType, target }]],
      system: "additional",
      grade: "legendary",
      itemLevel: 200,
    });
    assert.ok(result.probability > 0, `${targetType} 성공 확률이 필요합니다.`);
    assert.ok(Number.isFinite(result.expectedResets));
  }
});

test("같은 무기와 캐릭터에서도 방무를 반영해 실제 달성 확률이 바뀌는 목표에만 표시한다", async () => {
  const tables = await potentialTables("regular-legendary-1-120.json");
  for (const [value, visible] of [[20, true], [30, false]]) {
    const targetType = "boss-attack-equivalent";
    const changesResult = () => ignoreDefenseChangesResult((enabled) => calculatePotentialExpected({
      ...potentialBossCalculationOptions(defenseProfile, 1, enabled),
      system: "regular", grade: "legendary", resetMethod: "meso", itemLevel: 200, tables,
      targetSets: [[{ targetType, target: value }]],
    }));
    assert.equal(showDefense([[{ type: targetType, value }]], { changesResult }), visible);
  }
});

test("표시값과 결과를 구분하고 프라임·통합의 비교 기준도 확인한다", () => {
  const same = { changesResult: () => false };
  assert.equal(showDefense([[{ type: "ignore-defense", value: 40 }]], { ...same, showEquivalence: true }), true);
  assert.equal(showDefense([[{ type: "boss-damage", value: 30 }]], {
    ...same, fixedFirstOption: "공격력 +12%", compareByGrade: true,
  }), false);
  const row = { rawProbability: 0.3 };
  assert.equal(ignoreDefenseChangesResult((on) => on ? row : { rawProbability: 0.1 + 0.2 }), false);
  assert.equal(ignoreDefenseChangesResult((on) => ({
    prime: row, meso: on ? row : { rawProbability: 0.2 },
  })), true);
  assert.equal(ignoreDefenseChangesResult((on) => ({
    possible: true, regular: { ...row, requirements: [{ targetType: "boss-attack-equivalent", target: on ? 20 : 21 }] },
    additional: null,
  })), true);
});

test("방무 전환 시 계산을 재사용하되 확률표와 목표가 바뀌면 다시 계산한다", () => {
  let count = 0;
  const calculate = cachePotentialResults(() => ++count);
  const tables = [];
  const run = (enabled, value = 20, source = tables) =>
    calculate({ value, statEquivalence: { includePotentialIgnoreDefense: enabled } }, { tables: source });
  assert.deepEqual([run(true), run(false), run(true), run(false)], [1, 2, 1, 2]);
  assert.equal(run(true, 21), 3);
  assert.equal(run(true, 21, []), 4);
});

test("장착 장비 환산은 목표 설정과 독립적으로 방무를 적용한다", async () => {
  const { getCharacterEquipmentQuickValue } = await import("../src/shared/character-equipment-summary.js");
  const item = { slot: "무기", tooltip: { potentialLines: ["공격력 +12%", "몬스터 방어율 무시 +40%"] } };
  const grade = (equipment, target) => getCharacterEquipmentQuickValue(item, "upper", {
    ...defenseProfile, includeEquipmentIgnoreDefense: equipment, includePotentialIgnoreDefense: target,
  });
  assert.equal(grade(true, true), grade(true, false));
  assert.notEqual(grade(true, true), grade(false, true));
});

test("윗잠 레전 프큐 무기·엠블렘·보조무기의 첫 줄과 목표 선택지 우선순위", async () => {
  const setup = { system: "regular", grade: "legendary", resetMethod: "prime", mainStat: "DEX" };
  for (const part of [1, 2, 3]) {
    const priority = primeAttackPriority({ ...setup, part });
    const tables = await potentialTables(`regular-legendary-${part}-120.json`);
    const names = tables[0].map(o => o.name);
    const first = orderFirstLineOptions(names, priority, "regular");
    assert.deepEqual(first.slice(0, part === 2 ? 9 : 11), [
      "공격력 +12%", "마력 +12%",
      ...(part === 2 ? [] : ["보스 몬스터 데미지 +35%", "보스 몬스터 데미지 +40%"]),
      "몬스터 방어율 무시 +35%", "몬스터 방어율 무시 +40%", "데미지 +12%", "크리티컬 확률 +12%",
      "DEX +12%", "올스탯 +9%", "STR +12%",
    ]);
    assert.deepEqual([...first].sort(), [...names].sort());
    const types = ["boss-attack-equivalent","str-percent","all-stat-percent","dex-percent","critical-rate",
      "damage","ignore-defense",...(part===2 ? [] : ["boss-damage"]),"magic-power-percent","attack-power-percent"];
    const options = ["attack-power-percent","magic-power-percent",
      ...(part===2 ? [] : ["boss-damage"]),"ignore-defense","damage","critical-rate",
      "dex-percent","all-stat-percent","str-percent"];
    // '없음'은 화면에서 앞에 붙인다. 환산 목표가 없는 줄은 일반 옵션부터 시작한다.
    assert.deepEqual(orderPrimeAttackTargets(types, priority), ["boss-attack-equivalent", ...options]);
    assert.deepEqual(orderPrimeAttackTargets(types.slice(1), priority), options);
  }
  for (const other of [{system:"additional"},{grade:"unique"},{part:6},{resetMethod:"meso"}]) {
    assert.equal(primeAttackPriority({ ...setup, part:1, ...other }), null);
  }
});
