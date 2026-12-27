import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";
import { FULL_BOSS_DOPING } from "maple-core/stat-profile";

const PROJECT_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let temporaryDirectory;
let calculateSpecialAddOptionConversion;

before(async () => {
  temporaryDirectory = await mkdtemp(join(tmpdir(), "special-add-option-test-"));
  const outfile = join(temporaryDirectory, "entry.mjs");
  await build({
    entryPoints: [
      join(PROJECT_ROOT, "functions/_lib/add-option-conversion.ts"),
    ],
    outfile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    logLevel: "silent",
  });
  ({ calculateSpecialAddOptionConversion } = await import(
    pathToFileURL(outfile).href
  ));
});

after(async () => {
  if (temporaryDirectory) {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});

function emptySnapshot(finalStats) {
  return {
    statData: {
      final_stat: Object.entries(finalStats).map(([stat_name, stat_value]) => ({
        stat_name,
        stat_value: String(stat_value),
      })),
    },
    equipmentData: { item_equipment: [] },
    setEffectData: { set_effect: [] },
    otherStatData: { other_stat: [] },
    linkSkillData: { character_link_skill: [] },
    skillData: [],
    symbolData: { symbol: [] },
    hyperStatData: { use_preset_no: "1", hyper_stat_preset_1: [] },
    hexaStatData: {
      character_hexa_stat_core: [],
      character_hexa_stat_core_2: [],
      character_hexa_stat_core_3: [],
    },
    abilityData: { ability_info: [] },
    unionRaiderData: {
      union_raider_stat: [],
      union_occupied_stat: [],
      union_state_stat: [],
    },
    unionArtifactData: { union_artifact_effect: [] },
  };
}

test("제논은 STR·DEX·LUK를 모두 쓰고 INT·HP·마력은 제외한다", () => {
  const input = {
    character: { character_class: "제논" },
    snapshot: emptySnapshot({
      STR: 1_000,
      DEX: 1_000,
      LUK: 1_000,
      공격력: 1_000,
      데미지: 100,
      "보스 몬스터 데미지": 200,
    }),
    statModel: "xenon",
  };
  const result = calculateSpecialAddOptionConversion(input);

  assert.equal(result.details.mode, "character-dynamic");
  assert.ok(result.flatStatToDamagePercent.STR > 0);
  assert.ok(result.flatStatToDamagePercent.DEX > 0);
  assert.ok(result.flatStatToDamagePercent.LUK > 0);
  assert.equal(result.flatStatToDamagePercent.INT, 0);
  assert.equal(result.flatStatToDamagePercent.HP, 0);
  assert.ok(result.allStatPercentToDamagePercent > 0);
  assert.ok(result.flatAttackToDamagePercent > 0);
  assert.ok(Math.abs(
    result.targetToDamagePercent - result.flatStatToDamagePercent.STR
  ) < 1e-12);

  const full = calculateSpecialAddOptionConversion({
    ...input, doping: FULL_BOSS_DOPING,
  }).details;
  for (const stat of ["STR", "DEX", "LUK"]) {
    assert.ok(Math.abs(full.dopedBase[stat] - result.details.dopedBase[stat] - 138.29) < 1e-9);
  }
  assert.ok(Math.abs(full.combatModel.totals.flatAttack - result.details.combatModel.totals.flatAttack - 394.3) < 1e-9);
  assert.equal(full.guildNoblesseResolved, false);
  assert.equal(full.dopedCriticalDamage - result.details.dopedCriticalDamage, 23.5);
  assert.ok(Math.abs(full.dopedIgnoreDefense - 0.235) < 1e-12);
  const withGuild = calculateSpecialAddOptionConversion({
    ...input, doping: FULL_BOSS_DOPING,
    snapshot: { ...input.snapshot, guildData: { guild_noblesse_skill: [
      { skill_name: "크게 한방", skill_level: 15, skill_effect: "30분 동안 크리티컬 데미지 30% 증가" },
    ] } },
  }).details;
  assert.equal(withGuild.guildNoblesseResolved, true);
  assert.equal(withGuild.dopedCriticalDamage - full.dopedCriticalDamage, 30);
});

test("제논은 패치 시점의 HEXA, 공격대원 스탯, 하이브리드 로직을 세 주스탯에 적용한다", () => {
  const snapshot = emptySnapshot({ STR: 2_244, DEX: 2_206, LUK: 2_206, 공격력: 1_000 });
  snapshot.linkSkillData.character_owned_link_skill = {
    skill_name: "하이브리드 로직",
    skill_effect: "모든 능력치 10% 증가",
  };
  snapshot.hexaStatData = {
    date: "2026-09-17",
    character_hexa_stat_core: [{ main_stat_name: "주력 스탯 증가", main_stat_level: 9 }],
  };
  snapshot.unionRaiderData = {
    union_raider_stat: ["ALLSTAT 50, 최대 HP 2500 증가"],
    union_state_stat: ["STR 35 증가"],
  };
  const input = { character: { character_class: "제논" }, snapshot, statModel: "xenon" };
  const { details } = calculateSpecialAddOptionConversion(input);
  assert.deepEqual(details.base, { STR: 1_035, DEX: 1_000, LUK: 1_000 });
  assert.deepEqual(details.statPercent, { STR: 10, DEX: 10, LUK: 10 });
  assert.equal(details.unreflected.STR.hexa, 1_056);
  assert.equal(details.unreflected.STR.union, 50);

  const historical = structuredClone(input);
  historical.snapshot.hexaStatData.date = "2026-09-16";
  historical.snapshot.statData.final_stat.slice(0, 3).forEach((stat) => {
    stat.stat_value = String(Number(stat.stat_value) - 288);
  });
  const previous = calculateSpecialAddOptionConversion(historical).details;
  assert.equal(previous.unreflected.STR.hexa, 768);
  assert.deepEqual(previous.base, details.base);
});

test("제논도 공통 기준·공용 스킬·직업 스킬·대상 효과 파이프라인을 쓴다", () => {
  const snapshot = emptySnapshot({
    STR: 1_000,
    DEX: 1_000,
    LUK: 1_000,
    공격력: 1_000,
    데미지: 100,
    "보스 몬스터 데미지": 200,
    "방어율 무시": 90,
    "크리티컬 데미지": 50,
  });
  snapshot.skillData = [{
    character_skill: [
      {
        skill_name: "영구 패시브",
        skill_effect: "영구적으로 크리티컬 데미지 50% 증가",
      },
      {
        skill_name: "오라 웨폰",
        skill_effect:
          "130초 동안 몬스터 방어율 무시 16%, 최종 데미지 6% 증가\n" +
          "재사용 대기시간 120초",
      },
      {
        skill_name: "오펜시브 매트릭스",
        skill_effect: "공격 시 적의 방어율 무시 30% 증가",
      },
      {
        skill_name: "방어구 분쇄",
        skill_effect:
          "공격 시 20초 동안 대상의 방어율 10%만큼 감소, 최대 5번 중첩",
      },
    ],
  }];

  const result = calculateSpecialAddOptionConversion({
    character: { character_class: "제논" },
    snapshot,
    statModel: "xenon",
    doping: { totals: { combatDurationSeconds: 360 } },
  });

  assert.equal(result.details.targetDefenseRemaining, 0.5);
  assert.equal(result.details.combatModel.basis, "nexon-final-stat");
  assert.ok(result.details.combatModel.effects.some(
    (effect) => effect.source === "영구 패시브" && !effect.applied,
  ));
  assert.ok(result.details.combatModel.effects.some(
    (effect) => effect.source === "오라 웨폰" && effect.applied,
  ));
  assert.ok(result.details.combatModel.effects.some(
    (effect) => effect.source === "오펜시브 매트릭스" && effect.applied &&
      effect.averagedModifiers.ignoreDefenseSources[0] === 30,
  ));
});

test("제논은 선택한 장비·하이퍼·유니온·링크·어빌리티 delta를 active 스냅샷에서 재구성한다", () => {
  const active = emptySnapshot({
    STR: 10_000,
    DEX: 10_000,
    LUK: 10_000,
    공격력: 2_000,
    데미지: 100,
    "보스 몬스터 데미지": 200,
    "상태이상 추가 데미지": 0,
  });
  active.equipmentData = {
    preset_no: 1,
    item_equipment: [
      {
        item_equipment_slot: "무기",
        item_total_option: {
          str: "100",
          dex: "100",
          luk: "100",
          attack_power: "100",
          damage: "10",
          boss_damage: "0",
        },
        potential_option_1: "STR +10%",
      },
    ],
  };
  active.hyperStatData = {
    use_preset_no: "1",
    hyper_stat_preset_1: [
      { stat_type: "STR", stat_increase: "STR 10 증가" },
    ],
  };
  active.unionRaiderData = {
    use_preset_no: 1,
    union_state_stat: ["STR 10 증가"],
  };
  active.linkSkillData = {
    character_link_skill: [
      { skill_effect: "STR 10 증가" },
    ],
  };
  active.abilityData = {
    preset_no: 1,
    ability_info: [{ ability_value: "STR 10 증가" }],
  };

  const selected = structuredClone(active);
  selected.equipmentData = {
    preset_no: 2,
    item_equipment: [
      {
        item_equipment_slot: "무기",
        item_total_option: {
          str: "200",
          dex: "200",
          luk: "200",
          attack_power: "200",
          damage: "30",
          boss_damage: "30",
        },
        potential_option_1: "STR +20%",
      },
    ],
  };
  selected.hyperStatData = {
    use_preset_no: "2",
    hyper_stat_preset_2: [
      { stat_type: "DEX", stat_increase: "DEX 20 증가" },
      {
        stat_type: "보스 몬스터 공격 시 데미지 증가",
        stat_increase: "보스 몬스터 공격 시 데미지 10% 증가",
      },
    ],
  };
  selected.unionRaiderData = {
    use_preset_no: 2,
    union_state_stat: [
      "LUK 30 증가",
      "보스 몬스터 공격 시 데미지 20% 증가",
    ],
  };
  selected.linkSkillData = {
    character_link_skill: [
      { skill_effect: "STR 20 증가, 데미지 10% 증가" },
    ],
  };
  selected.abilityData = {
    preset_no: 2,
    ability_info: [
      { ability_value: "DEX 20 증가" },
      { ability_value: "보스 몬스터 공격 시 데미지 20% 증가" },
    ],
  };

  const baseline = calculateSpecialAddOptionConversion({
    character: { character_class: "제논", character_level: 280 },
    snapshot: active,
    statModel: "xenon",
    doping: null,
  });
  const result = calculateSpecialAddOptionConversion({
    character: { character_class: "제논", character_level: 280 },
    snapshot: selected,
    activeSnapshot: active,
    presetSelection: {
      mode: "manual",
      selected: { equipment: 2, hyper: 2, union: 2, link: 2, ability: 2 },
    },
    statModel: "xenon",
    doping: null,
  });

  assert.equal(result.details.activeHyperStatPreset, "1");
  assert.equal(result.details.selectedHyperStatPreset, "2");
  assert.equal(result.details.activeUnionPreset, 1);
  assert.equal(result.details.selectedUnionPreset, 2);
  assert.equal(result.details.presetSelection.mode, "manual");
  assert.ok(result.details.current.STR > baseline.details.current.STR);
  assert.ok(result.details.current.DEX > baseline.details.current.DEX);
  assert.ok(result.details.current.LUK > baseline.details.current.LUK);
  assert.ok(result.details.rawAttack > baseline.details.rawAttack);
  assert.ok(result.details.damageTotal > baseline.details.damageTotal);
  assert.equal(
    result.details.damageTotal - baseline.details.damageTotal,
    110,
  );
});

test("데몬어벤져는 API HP 상한과 무관한 하나의 관행 추옵 점수만 쓴다", () => {
  const result = calculateSpecialAddOptionConversion({
    character: { character_class: "데몬어벤져" },
    snapshot: emptySnapshot({
      HP: 500_000,
      STR: 9_999,
      공격력: 4_000,
      "최대 스탯공격력": 99_999_999,
      데미지: 100,
      "보스 몬스터 데미지": 300,
      "최종 데미지": 50,
    }),
    statModel: "demon-avenger",
    doping: { totals: { hp: 99_999, hpPercent: 99 } },
  });

  assert.equal(result.details.mode, "conventional-fallback");
  assert.equal(result.flatStatToDamagePercent.HP * 35, 1);
  assert.equal(result.flatStatToDamagePercent.STR, 0.25);
  assert.equal(result.flatAttackToDamagePercent, 4);
  assert.equal(result.allStatPercentToDamagePercent, 0);
  assert.equal(result.targetToDamagePercent, 1);
});

test("잠재능력 화면은 특수 직업 추옵 프로필을 %급 환산에 쓰지 않는다", async () => {
  const source = await import("node:fs/promises").then(({ readFile }) =>
    readFile(join(PROJECT_ROOT, "src/shared/potential-page.js"), "utf8"),
  );
  assert.match(
    source,
    /getActiveProfile\(\{ capability: "potentialEquivalence" \}\)/,
  );
  assert.match(
    source,
    /getCalculationProfile\([\s\S]*?\{ capability: "potentialEquivalence" \}\)/,
  );
});

test('제논도 소울 잠재를 공퍼 역산에 포함하고 API 최종 공격력에 중복 가산하지 않는다', () => {
  const snapshot=emptySnapshot({STR:1000,DEX:1000,LUK:1000,공격력:1130,데미지:100,'보스 몬스터 데미지':200});
  snapshot.equipmentData.item_equipment=[{
    item_equipment_slot:'무기',soul_active:'1',soul_option:'공격력 +3%',soul_pad:'20',
    soul_potential_option_1:'공격력 +4%',soul_potential_option_2:'공격력 +3%',soul_potential_option_3:'공격력 +3%',
  }];
  const result=calculateSpecialAddOptionConversion({character:{character_class:'제논'},snapshot,statModel:'xenon',doping:null});
  assert.equal(result.details.activeAttackPercent,13);
  assert.equal(result.details.selectedAttackPercent,13);
  // 기존 정수 올림 역산 오차는 1 공 × 1.13 이내다. 소울 공 20을 다시 더하면 안 된다.
  assert.ok(Math.abs(result.details.dopedAttack-1130)<=1.13+1e-8);
});

test("제논 프리셋 교체 시 렙당 DEX의 +1을 고정 DEX로 중복 합산하지 않는다", () => {
  const activeSnapshot = emptySnapshot({ STR: 1000, DEX: 1000, LUK: 1000, 공격력: 1000, 데미지: 100 });
  const snapshot = {
    ...activeSnapshot,
    equipmentData: { item_equipment: [{
      item_equipment_slot: "엠블렘",
      additional_potential_option_2: "DEX +12",
      additional_potential_option_3: "캐릭터 기준 9레벨 당 DEX +1 (최대 300레벨)",
    }] },
  };
  for (const [level, dex] of [[285, 1043], [315, 1045]]) {
    const { details } = calculateSpecialAddOptionConversion({
      character: { character_class: "제논", character_level: level },
      snapshot, activeSnapshot, statModel: "xenon",
    });
    assert.equal(details.base.DEX, dex);
    assert.equal(details.base.STR, 1000);
  }
});
