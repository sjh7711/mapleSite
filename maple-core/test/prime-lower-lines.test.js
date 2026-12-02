import test from "node:test";
import assert from "node:assert/strict";
import {
  STAT_EQUIVALENCE, calculateCombinedPotentialExpected,
  calculatePotentialOptionsStatEquivalent, convertPotentialTargetToEquivalents,
  getPotentialSuccessCombinations, calculatePrimePotentialCostComparison, calculatePrimePotentialGoalComparison, calculatePrimePotentialExpected, encodeExactPotentialTargetType, getPotentialResetCost,
} from "../src/potential.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const str = { targetType: "str-percent", target: 9 };
const dex = { targetType: "dex-percent", target: 9 };
const tables = [
  [{ name: "STR +12%", probability: 1 }],
  [{ name: "STR +9%", probability: 0.8 }, { name: "DEX +9%", probability: 0.2 }],
  [{ name: "STR +9%", probability: 0.25 }, { name: "DEX +9%", probability: 0.75 }],
];
for (const system of ["regular", "additional"]) {
  const options = { tables, system, grade: "legendary", itemLevel: 200, mainStat: "STR" };
  test(`${system}: Prime uses the approved standard-cube cost assumption for each reset`, () => {
    assert.equal(getPotentialResetCost(200, "legendary", system, "prime"), 800_000);
    assert.equal(getPotentialResetCost(250, "legendary", system, "prime"), 1_250_000);
    const args = { ...options, targets: [{ ...str, target: 18 }] };
    const level200 = calculatePrimePotentialExpected(args);
    const level250 = calculatePrimePotentialExpected({ ...args, itemLevel: 250 });
    assert.equal(level200.resetCost, 800_000);
    assert.equal(level250.resetCost, 1_250_000);
    close(level200.expectedCost / 1_000_000, 2.075);
    close(level250.expectedCost / 1_000_000, 3.2421875);
    close(level200.expectedResets, level250.expectedResets);
    assert.deepEqual(level250.expectedCostRange, [level250.expectedCost, level250.expectedCost]);
    assert.throws(() => getPotentialResetCost(250, "unique", system, "prime"), /선택한 등급/);
  });
  test(`${system}: a single total target sums both rerolled lines and excludes the fixed first line`, () => {
    const result = calculatePrimePotentialExpected({ ...options, targets: [{ ...str, target: 18 }] });
    close(result.rawProbability, 0.2);
    // Failure states have weights .6, .05, .15; the identical current result is excluded.
    close(result.expectedResets, (1 - (0.6 ** 2 + 0.05 ** 2 + 0.15 ** 2) / 0.8) / 0.2);
    assert.equal(result.dependsOnFirstLine, false);
    assert.equal(calculatePrimePotentialExpected({ ...options, targets: [{ ...str, target: 30 }] }).expectedResets, Infinity);
  });
  test("prime cost comparison uses the same final target for both methods", () => {
    const comparisonTables = [
      [{ name: "STR +12%", probability: 0.2 }, { name: "STR +9%", probability: 0.3 }, { name: "DEX +12%", probability: 0.5 }],
      ...tables.slice(1),
    ];
    const args = { ...options, tables: comparisonTables, targets: [{ ...str, target: 21 }] };
    const freeFirst = calculatePrimePotentialCostComparison({ ...args, fixedFirstOption: "STR +12%" });
    close(freeFirst.prime.rawProbability, 0.85);
    close(freeFirst.meso.rawProbability, 0.23);
    close((freeFirst.breakEvenPrice + freeFirst.prime.resetCost) * freeFirst.prime.expectedResets
      / freeFirst.meso.expectedCost, 1);

    const restricted = calculatePrimePotentialCostComparison({ ...args, fixedFirstOption: "STR +12%", keepFirstOption: true });
    close(restricted.meso.rawProbability, 0.17);
    close(restricted.prime.rawProbability, freeFirst.prime.rawProbability);
    const allowHigher = calculatePrimePotentialCostComparison({ ...args, fixedFirstOption: "STR +9%", keepFirstOption: true });
    close(allowHigher.meso.rawProbability, 0.23);

    const impossible = calculatePrimePotentialCostComparison({ ...args, fixedFirstOption: "DEX +12%" });
    assert.equal(impossible.prime.expectedResets, Infinity);
    assert.equal(impossible.breakEvenPrice, null);
  });
  test(`${system}: aggregate conditions allow either line order and OR sets do not double count`, () => {
    close(calculatePrimePotentialExpected({ ...options, targets: [str, dex] }).rawProbability, 0.65);
    close(calculatePrimePotentialExpected({ ...options, targetSets: [[str], [str, dex]] }).rawProbability, 0.85);
    close(calculatePrimePotentialExpected({ ...options, targetSets: [[str], [dex]] }).rawProbability, 1);
  });
  test(`${system}: combined ignore defense uses stacking and does not include the fixed line`, () => {
    const args = { ...options, tables: [
      [{ name: "몬스터 방어율 무시 +40%", probability: 1 }],
      [{ name: "몬스터 방어율 무시 +30%", probability: 1 }],
      [{ name: "몬스터 방어율 무시 +40%", probability: 1 }],
    ], targetType: "ignore-defense" };
    close(calculatePrimePotentialExpected({ ...args, target: 58 }).rawProbability, 1);
    close(calculatePrimePotentialExpected({ ...args, target: 59 }).rawProbability, 0);
  });
  test(`${system}: aggregate targets retain the unknown first-line duplicate limits`, () => {
    const name = "쓸만한 샤프 아이즈 스킬 사용 가능";
    const table = [{ name, probability: 0.5 }, { name: "STR +9%", probability: 0.5 }];
    const result = calculatePrimePotentialExpected({ ...options, tables: [table, table, table],
      targets: [{ targetType: encodeExactPotentialTargetType(name), target: 1 }],
    });
    assert.equal(result.dependsOnFirstLine, true);
    assert.deepEqual(result.rawProbabilityRange, [0, 0.75]);
    assert.equal(result.expectedCost, null);
    assert.deepEqual(result.expectedCostRange, [800_000, Infinity]);
    const free = calculatePrimePotentialExpected({ ...options, itemLevel: 30, tables: [table, table, table],
      targets: [{ targetType: encodeExactPotentialTargetType(name), target: 1 }],
    });
    assert.deepEqual(free.expectedCostRange, [0, Infinity]);
  });
  test(`${system}: Prime targets belong to the second and third lines`, () => {
    const result = calculatePrimePotentialExpected({ ...options, lineTargets: [str, dex] });
    close(result.rawProbability, 0.6);
    assert.equal(result.dependsOnFirstLine, false);
    close(calculatePrimePotentialExpected({ ...options, lineTargets: [dex, str] }).rawProbability, 0.05);
    close(calculatePrimePotentialExpected({ ...options, lineTargets: [null, str] }).rawProbability, 0.25);
    close(calculatePrimePotentialExpected({ ...options, lineTargets: [str, null] }).rawProbability, 0.8);
    assert.equal(calculatePrimePotentialExpected({ ...options, lineTargets: [{ ...str, target: 12 }, null] }).rawProbability, 0);
    assert.throws(() => calculatePrimePotentialExpected({ ...options, lineTargets: [null, null] }), /목표/);
  });
  test(`${system}: Unknown first-line restrictions produce bounds, not an assumed first-line distribution`, () => {
    const name = "쓸만한 샤프 아이즈 스킬 사용 가능";
    const table = [{ name, probability: 0.5 }, { name: "STR +9%", probability: 0.5 }];
    const args = { ...options, tables: [table, table, table], lineTargets: [{ targetType: encodeExactPotentialTargetType(name), target: 1 }, null] };
    const result = calculatePrimePotentialExpected(args);
    assert.equal(result.dependsOnFirstLine, true);
    assert.equal(result.probability, null);
    assert.equal(result.expectedResets, null);
    assert.deepEqual(result.rawProbabilityRange, [0, 0.5]);
    assert.equal(result.expectedResetsRange[1], Infinity);
    const differentWeights = calculatePrimePotentialExpected({ ...args, tables: [[{ ...table[0], probability: 0.99 }, { ...table[1], probability: 0.01 }], table, table] });
    assert.deepEqual(differentWeights.expectedResetsRange, result.expectedResetsRange);
  });
  test(`${system}: Shared option sets use OR without counting overlapping successes twice`, () => {
    const result = calculatePrimePotentialExpected({ ...options, lineTargetSets: [[str, dex], [dex, str]] });
    close(result.rawProbability, 0.65);
    const repeated = calculatePrimePotentialExpected({ ...options, lineTargetSets: [[str, dex], [str, dex]] });
    close(repeated.rawProbability, 0.6);
    const overlapping = calculatePrimePotentialExpected({ ...options, lineTargetSets: [[str, null], [null, str]] });
    close(overlapping.rawProbability, 0.85);
    assert.throws(() => calculatePrimePotentialExpected({ ...options, lineTargetSets: [[null, null]] }), /목표/);
  });
}

test("prime hat pricing keeps cooldown independent from stat equivalence", () => {
  const cooldown = "스킬 재사용 대기시간 -1초";
  const tables = [
    [{ name: cooldown, probability: 0.25 }, { name: "STR +12%", probability: 0.75 }],
    [{ name: "STR +9%", probability: 0.5 }, { name: cooldown, probability: 0.5 }],
    [{ name: "STR +9%", probability: 0.5 }, { name: "DEX +9%", probability: 0.5 }],
  ];
  const options = {
    tables, fixedFirstOption: cooldown, system: "regular", grade: "legendary", itemLevel: 200,
    mainStat: "STR", characterLevel: 290, targetSets: [[{ ...str, target: 9 }]],
  };
  const chosen = calculatePrimePotentialGoalComparison(options);
  const equivalent = calculatePrimePotentialGoalComparison({ ...options, basis: "stat-equivalent" });
  close(chosen.prime.rawProbability, 0.75);
  close(chosen.meso.rawProbability, 0.1875);
  close(equivalent.prime.rawProbability, 0.75);
  close(equivalent.meso.rawProbability, 0.5625);
  assert.deepEqual(equivalent.equivalentTargetSets, [[
    { targetType: "cooldown", target: 1 }, { targetType: "stat-equivalent", target: 9 },
  ]]);
  const extraCooldown = calculatePrimePotentialGoalComparison({
    ...options, basis: "stat-equivalent",
    targetSets: [[{ targetType: "cooldown", target: 1 }, { ...str, target: 9 }]],
  });
  close(extraCooldown.prime.rawProbability, 0.25);
  assert.equal(extraCooldown.equivalentTargetSets[0][0].target, 2);
});

const bossProfile = {
  mainStat: "STR",
  subStat: "DEX",
  attackType: "attack",
  characterLevel: 285,
  statEquivalence: {
    ...STAT_EQUIVALENCE,
    flatMainStatToPercent: 0.1,
    flatSubStatToFlatMainStat: 0.25,
    subStatPercentToMainPercent: 0.2,
    attackToMainStat: 4,
    attackPercentToMainPercent: 2,
    bossDamageToMainPercent: 0.3,
    oneMainPercentRelative: 0.01,
    currentIgnoreDefense: 0.96,
  },
};

test("보스전 공격력%급은 고정 공격력과 주·부스탯%를 같은 단위로 합산한다", () => {
  const result = calculatePotentialOptionsStatEquivalent({
    ...bossProfile,
    bossTargetType: "boss-attack-equivalent",
    optionNames: ["공격력 +10", "마력 +10", "STR +8%", "DEX +10%"],
  });
  assert.equal(result, 7);
  assert.equal(calculatePotentialOptionsStatEquivalent({
    ...bossProfile,
    mainStat: "INT",
    subStat: "LUK",
    attackType: "magic",
    bossTargetType: "boss-attack-equivalent",
    optionNames: ["공격력 +10", "마력 +10", "INT +8%", "LUK +10%"],
  }), 7);
});

test("프라임 방무 토글은 환산 확률과 성공 조합에 적용하고 직접 공격력 목표는 유지한다", () => {
  const attackLine = "공격력 +12%";
  const ignoreDefenseLine = "몬스터 방어율 무시 +40%";
  const tables = [
    [{ name: attackLine, probability: 100 }],
    [{ name: "공격력 +9%", probability: 100 }],
    [
      { name: "공격력 +9%", probability: 50 },
      { name: ignoreDefenseLine, probability: 50 },
    ],
  ];
  const opts = {
    ...bossProfile,
    tables, fixedFirstOption: attackLine, system: "regular", grade: "legendary", itemLevel: 200,
    targetSets: [[{ targetType: "attack-power-percent", target: 18 }]],
    statEquivalence: { ...bossProfile.statEquivalence, currentIgnoreDefense: 0.88 },
  };
  const withIed = calculatePrimePotentialGoalComparison({ ...opts, basis: "boss-attack-equivalent" });
  const withoutIedOpts = {
    ...opts, statEquivalence: { ...opts.statEquivalence, includePotentialIgnoreDefense: false },
  };
  const withoutIed = calculatePrimePotentialGoalComparison({ ...withoutIedOpts, basis: "boss-attack-equivalent" });
  assert.deepEqual(withIed.equivalentTargetSets, [[{ targetType: "boss-attack-equivalent", target: 30 }]]);
  assert.equal(withIed.prime.rawProbability, 1);
  assert.equal(withoutIed.prime.rawProbability, 0.5);
  const direct = calculatePrimePotentialGoalComparison({ ...opts, basis: "options" });
  assert.equal(direct.prime.rawProbability, withoutIed.prime.rawProbability);
  const combinations = (options, result) => getPotentialSuccessCombinations({
    ...options, targets: result.equivalentTargetSets[0],
  }).combinations;
  assert.ok(combinations(opts, withIed).some(({ options }) =>
    options.some(({ name }) => name === ignoreDefenseLine)));
  assert.ok(combinations(withoutIedOpts, withoutIed).every(({ options }) =>
    options.every(({ name }) => name !== ignoreDefenseLine)));
});

test("윗잠과 아랫잠의 방무는 보스전 %급에서도 복리로 합친다", () => {
  const tables = [[{ name: "몬스터 방어율 무시 +30%", probability: 100 }]];
  const run = (ignoreDefense) => {
    const { attackPercent } = convertPotentialTargetToEquivalents({
      ...bossProfile, targetType: "ignore-defense", target: ignoreDefense,
    });
    return calculateCombinedPotentialExpected({
      ...bossProfile,
      itemLevel: 200,
      regularTables: tables,
      additionalTables: tables,
      targets: [{ targetType: "boss-attack-equivalent", target: attackPercent }],
    });
  };
  assert.equal(run(51).possible, true);
  assert.ok(Math.abs(run(51).regularBossIgnoreDefense - 30) < 1e-9);
  assert.equal(run(60).possible, false);
});
