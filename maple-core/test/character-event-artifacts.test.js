import test from "node:test";
import assert from "node:assert/strict";
import {
  reconstructCharacterStats, resolveCharacterPresetSnapshot, characterBaselineSkillSummary,
  selectedBuffDurationPercent, resolveCombatCooldownReduction, unresolvedEventSkills,
} from "maple-core/stat-efficiency";
import { fullBossDopingForWorld } from "maple-core/stat-profile";
import { combatReusePercent } from "../src/combat-reuse.js";

const statData = { final_stat: Object.entries({
  "AP 배분 STR": 1000, STR: 22000, DEX: 3300, 공격력: 4500, 마력: 2000,
  "크리티컬 확률": 120, "크리티컬 데미지": 120, "보스 몬스터 데미지": 300,
  "방어율 무시": 96, "버프 지속시간": 50,
}).map(([stat_name, stat_value]) => ({ stat_name, stat_value: String(stat_value) })) };
const art = (...names) => ({ union_artifact_effect: names.map(name => ({ name })) });
const farm = art("메소 획득량 12% 증가", "일반 몬스터 공격 시 데미지 30% 증가");
const boss = art("보스 몬스터 공격 시 데미지 15.00% 증가", "공격력 30, 마력 30 증가",
  "올스탯 150, 최대 HP 7500, 최대 MP 7500 증가", "몬스터 방어율 무시 20% 증가",
  "버프 지속시간 20% 증가", "재사용 대기시간 미적용 확률 7.50% 증가");
const artifactData = { ...farm, use_preset_no: 1, union_artifact_preset_1: farm,
  union_artifact_preset_2: boss, union_artifact_preset_3: null };
const pick = (unionArtifactData, mode = "auto", extra = {}) => resolveCharacterPresetSnapshot({
  mainStat: "STR", subStats: ["DEX"], attackType: "attack", statData, unionArtifactData,
  presetPolicy: {mode}, ...extra,
});
test("아티팩트 사냥→보스 전환은 효과 목록을 교체하고 활성 스냅샷을 보존한다", () => {
  const { selection, selectedSnapshot, activeSnapshot } = pick(artifactData);
  assert.deepEqual(selection.available.artifact, [1, 2]);
  assert.equal(selection.active.artifact, 1);
  assert.equal(selection.selected.artifact, 2);
  assert.deepEqual(selectedSnapshot.unionArtifactData.union_artifact_effect, boss.union_artifact_effect);
  assert.equal(selectedBuffDurationPercent(50, activeSnapshot, selectedSnapshot), 70);
  assert.equal(combatReusePercent({}, selectedSnapshot.unionArtifactData), 7.5);
  assert.deepEqual(activeSnapshot.unionArtifactData.union_artifact_effect, farm.union_artifact_effect);
  assert.equal(pick(artifactData, "active").selection.selected.artifact, 1);
  assert.equal(pick({...artifactData, use_preset_no: null}).selection.active.artifact, 1);
  assert.equal(pick(artifactData, "auto", {statData:null}).selection.selected.artifact, 2);
  assert.equal(pick({...artifactData,...boss, use_preset_no:3, union_artifact_preset_3:boss}).selection.selected.artifact,3);
  for (const value of [undefined, {}, farm, {...art(),use_preset_no:null, union_artifact_preset_1:null}]) {
    assert.equal(pick(value).selection.available.artifact, undefined);
  }
});
test("아티팩트는 직업별 공·마, 크확 포화 및 방무에 따라 고른다", () => {
  const data = { ...art("공격력 30 증가"), use_preset_no: 1, union_artifact_preset_1:art("공격력 30 증가"),
    union_artifact_preset_2:art("마력 30 증가"), union_artifact_preset_3:art("크리티컬 확률 20% 증가") };
  assert.equal(pick(data).selection.selected.artifact,1);
  assert.equal(pick(data,"auto",{attackType:"magic"}).selection.selected.artifact,2);
  assert.equal(pick({...data,union_artifact_preset_3:art("몬스터 방어율 무시 20% 증가")}).selection.selected.artifact,3);
});
const skill = (skill_name, skill_effect = "", skill_level = 1) => ({skill_name,skill_effect,skill_level});
const skills = (...list) => [{character_skill_grade:"0",character_skill:list}];
const calc = (skillData,extra={},world_name="챌린저스2") => reconstructCharacterStats({
  character:{character_class:"히어로",world_name}, mainStat:"STR",
  snapshot:{statData,skillData,equipmentData:{item_equipment:[{item_equipment_slot:"모자"}]},...extra},
}).computed;
test("챌린저스 티어·버닝 효과는 현재 습득한 최고 단계만 반영하고 실제 수치를 우선한다",()=>{
  const input = skills(skill("챌린저스 비기너"),skill("챌린저스"),skill("하이퍼 버닝 MAX"),
    skill("버닝 BEYOND MAX"),skill("챌린저스 패스 : 특별 지원"),
    skill("새 봄 축제", "획득 경험치 12% 증가\n보스 몬스터 공격 시 데미지 12% 증가\n일반 몬스터 공격 시 데미지 99% 증가"),
    skill("만료 이벤트","보스 몬스터 공격 시 데미지 88% 증가",0));
  const v=calc(input);
  assert.equal(v["보스 몬스터 데미지"],102);
  assert.equal(v["크리티컬 확률"],65);
  assert.equal(v["버프 지속시간"],60);
  assert.equal(v.STR,1130);
  assert.equal(v.공격력,110);
  assert.equal(v.데미지,0);
  assert.equal(v["방어율 무시"],76);
  assert.deepEqual(characterBaselineSkillSummary(input,"챌린저스2").map(a=>a.name),
    ["챌린저스","버닝 BEYOND MAX","새 봄 축제"]);
  assert.equal(calc(input,{},"스카니아")["보스 몬스터 데미지"],32);
  assert.equal(calc(skills(skill("챌린저스 골드","보스 몬스터 데미지 +19%")))["보스 몬스터 데미지"],19);
  assert.equal(fullBossDopingForWorld("챌린저스2").championBlessingLevel,0);
  assert.equal(fullBossDopingForWorld("스카니아").championBlessingLevel,5);
});
test("챌린저스 아티팩트·월드 링크 펫·노블레스 패시브를 한 번씩 반영한다",()=>{
  const otherStatData={other_stat:[{other_stat_type:"[챌린저스] 챌린저스 아티팩트",stat_info:[
    {stat_name:"버프 지속시간",stat_value:"10.00"}, {stat_name:"재사용 대기시간 미적용",stat_value:"3.75"},
    {stat_name:"STR (+%)",stat_value:"13.00"}, {stat_name:"보스 몬스터 데미지",stat_value:"10"},
  ]}]};
  const guildData={guild_noblesse_skill:[
    skill("보스 킬링 머신","보스 몬스터 공격 시 데미지 30% 증가"),
    skill("방어력은 숫자일 뿐","몬스터 방어율 무시 8% 증가"),
    skill("길드의 이름으로","데미지 30% 증가"), skill("크게 한방","크리티컬 데미지 30% 증가"),
  ]};
  const pet={item_option:[{option_type:"공격력",option_value:"45"}]};
  const petEquipmentData={pet_activate_flag:"2",world_link_pet_1_equipment:pet,
    pet_1_equipment:pet,world_share_pet_1_equipment:pet,
    world_link_petite_luna_pet_skill:[skill("루나 파워업","공격력 30, 마력 30 증가")]};
  const v=calc(skills(skill("루나 파워업","공격력 30, 마력 30 증가"),skill("챌린저스 아티팩트","보스 몬스터 데미지 10% 증가")),
    {otherStatData, guildData, petEquipmentData});
  assert.equal(v.공격력,75);
  assert.equal(v.STR,1130);
  assert.equal(v.데미지,30);
  assert.equal(v["보스 몬스터 데미지"],40);
  assert.equal(v["크리티컬 데미지"],30);
  assert.equal(v["버프 지속시간"],10);
  assert.ok(Math.abs(v["방어율 무시"]-8)<1e-9);
  assert.equal(combatReusePercent({},null,otherStatData),3.75);
  assert.equal(resolveCombatCooldownReduction({final_stat:[{stat_name:"재사용 대기시간 감소 (%)",stat_value:"5"}]}, {}, {union_raider_stat:[]}).unionPercent,5);
});
test("파이렛 플래그 AP는 일시 버프이고 파이렛 블레스 첫 줄은 상시다",()=>{
  const v=calc(skills(skill("메이플 용사","[패시브 효과 : AP를 직접 투자한 모든 능력치 16% 증가]"),
    skill("파이렛 플래그 VI","60초 동안 자신의 AP를 직접 투자한 모든 능력치 28% 증가")),
    {linkSkillData:{character_owned_link_skill:skill("파이렛 블레스(캡틴)","힘 30, 민첩 30, 지력 30, 운 30 증가\n재사용 대기시간 5초")}});
  assert.equal(v.STR,1190);
});

test("같은 보스 효과라면 부가 전투 효과를 우선하고 사냥 옵션 때문에 더 강한 구성을 버리지 않는다", () => {
  const one = art("데미지 15% 증가", "메소 획득량 12% 증가");
  const two = art("데미지 15% 증가", "상태 이상 내성 12 증가", "파이널 어택류 스킬의 데미지 30% 증가");
  const data = { ...one, use_preset_no: 1, union_artifact_preset_1: one, union_artifact_preset_2: two };
  for (const stats of [statData, null]) {
    assert.equal(pick(data, "auto", { statData: stats }).selection.selected.artifact, 2);
    const stronger = art("데미지 16% 증가", "메소 획득량 12% 증가");
    assert.equal(pick({ ...data, ...stronger, union_artifact_preset_1: stronger },
      "auto", { statData: stats }).selection.selected.artifact, 1);
  }
});

test("설명이 비어 있는 신규 이벤트는 누락 표시하고 수치가 공개되면 자동 반영한다", () => {
  const unknown = skill("여름의 축복", "Unknown");
  unknown.skill_description = "이벤트 기간 동안 적용";
  const input = skills(unknown, skill("챌린저스 골드"), skill("챌린저스 패스 : 특별 지원"));
  assert.deepEqual(unresolvedEventSkills(input, "챌린저스2"), ["여름의 축복"]);
  unknown.skill_effect = "보스 몬스터 공격 시 데미지 12% 증가";
  assert.deepEqual(unresolvedEventSkills(input, "챌린저스2"), []);
  assert.equal(calc(input)["보스 몬스터 데미지"], 62);
  const otherStatData = { other_stat: [{ other_stat_type: "[이벤트] 여름의 축복",
    stat_info: [{ stat_name: "보스 몬스터 데미지", stat_value: "15" }] }] };
  assert.equal(calc(input, { otherStatData })["보스 몬스터 데미지"], 65);
  unknown.skill_effect = "";
  assert.deepEqual(unresolvedEventSkills(input, "챌린저스2", otherStatData), []);
});

function projectileStats(character_class, weapon, passive, level = 1, character_level = 285) {
  const learned = skill(passive, "공격력 10 증가", level);
  return reconstructCharacterStats({
    character: { character_class, character_level }, mainStat: "DEX",
    snapshot: {
      statData,
      equipmentData: { item_equipment: [{ item_equipment_slot: "무기", item_equipment_part: weapon }] },
      skillData: [{ character_skill_grade: "2", character_skill: [
        skill("공격력 테스트", "공격력 2346 증가, 공격력 75% 증가"), learned, { ...learned },
      ] }],
    },
  });
}

test("소비창 최고 공격력은 직업·무기·스킬에 맞춰 공격력% 적용 전에 한 번만 더한다", () => {
  for (const [job, weapon, passive, name, attack] of [
    ["캡틴", "건", "인피닛 불릿", "자이언트 불릿", 22],
    ["나이트로드", "아대", "스피릿 자벨린", "플레임 표창", 29],
    ["나이트워커", "아대", "스피릿 스로잉", "플레임 표창", 29],
    ["보우마스터", "활", "소울 애로우 : 활", "활전용 티타늄 화살", 9],
    ["윈드브레이커", "활", "실프스 에이드", "활전용 티타늄 화살", 9],
    ["신궁", "석궁", "소울 애로우 : 석궁", "석궁전용 티타늄 화살", 9],
    ["와일드헌터", "석궁", "소울 애로우", "석궁전용 티타늄 화살", 9],
    ["와일드헌터", "석궁", "소울 애로우 : 석궁", "석궁전용 티타늄 화살", 9],
  ]) {
    const result = projectileStats(job, weapon, passive);
    assert.deepEqual(result.projectile, { name, attack }, job);
    assert.deepEqual(result.attack.공격력, { flat: 2356 + attack, percent: 75 }, job);
    assert.equal(result.computed.공격력, Math.floor((2356 + attack) * 1.75), job);
    assert.equal(result.computed.마력, 0, job);
    assert.equal(projectileStats(job, "다른 무기", passive).projectile, null, job);
    assert.equal(projectileStats(job, weapon, passive, 0).projectile, null, job);
    assert.equal(projectileStats(job, weapon, passive, 1, 129).projectile, null, job);
  }
  assert.equal(projectileStats("캡틴", "건", "인피닛 불릿").computed.공격력, 4161);
  assert.equal(projectileStats("메카닉", "건", "인피닛 불릿").computed.공격력, 4123);
  assert.equal(projectileStats("패스파인더", "에인션트 보우", "소울 애로우 : 활").projectile, null);
});

test("헥사 스탯 IV는 활성 코어만 한 번 합산하고 보관 프리셋은 제외한다", () => {
  const core = {
    main_stat_name: "보스 데미지 증가", main_stat_level: 5,
    sub_stat_name_1: "주력 스탯 증가", sub_stat_level_1: 6,
    sub_stat_name_2: "크리티컬 데미지 증가", sub_stat_level_2: 9,
  };
  const data = (iv) => ({
    hexaStatData: { character_hexa_stat_core_4: iv, preset_hexa_stat_core_4: [core] },
  });
  const input = skills(skill("기본"));
  const base = calc(input);
  for (const empty of [null, undefined, []]) assert.deepEqual(calc(input, data(empty)), base);
  const ren = calc(input, data([core]));
  assert.equal(ren.STR - base.STR, 600);
  assert.equal(ren["보스 몬스터 데미지"] - base["보스 몬스터 데미지"], 6);
  assert.ok(Math.abs(ren["크리티컬 데미지"] - base["크리티컬 데미지"] - 3.15) < 1e-9);
  const other = calc(input, data([{
    main_stat_name: "공격력/마력 증가", main_stat_level: 5,
    sub_stat_name_1: "데미지 증가", sub_stat_level_1: 6,
    sub_stat_name_2: "방어율 무시 증가", sub_stat_level_2: 9,
  }]));
  assert.equal(other.공격력 - base.공격력, 30);
  assert.equal(other.마력 - base.마력, 30);
  assert.equal(other.데미지 - base.데미지, 4.5);
  assert.ok(Math.abs(other["방어율 무시"] - 9) < 1e-9);
});

test("시그너스 블레스의 내성은 상시 공·마를 막지 않고 조건부 데미지는 따로 유지한다", () => {
  const input = skills(skill("기본", "공격력 3168 증가, 공격력 138% 증가, 마력 1426 증가"));
  const base = calc(input);
  const linked = calc(input, { linkSkillData: { character_link_skill: [
    skill("시그너스 블레스", "공격력과 마력 25, 상태 이상 내성 15, 모든 속성 내성 15% 증가", 10),
    skill("인텐시브 어썰트", "상태 이상에 걸린 몬스터 공격 시 데미지 8% 증가"),
  ] } });
  assert.equal(base.공격력, 7539);
  assert.equal(linked.공격력, 7599);
  assert.equal(linked.마력, 1451);
  assert.equal(linked.데미지, base.데미지);
  assert.equal(linked["상태이상 추가 데미지"], 8);
});
