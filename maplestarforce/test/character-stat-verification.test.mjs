import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("../functions/_lib/stat-verification.ts", import.meta.url))],
  bundle: true, write: false, platform: "node", format: "esm",
});
const { verifyCharacterStats } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

function skill(skill_name, skill_effect, skill_level = 30) {
  return { skill_name, skill_effect, skill_level };
}

const sharp = skill("쓸만한 샤프 아이즈", "HP 100 소비, 270초 동안 크리티컬 확률 10%, 크리티컬 데미지 8% 증가");
const captain = [
  sharp,
  skill("럭키 다이스", "3 : 공격력 15 증가\n4 : 크리티컬 확률 15% 증가\n5 : 데미지 20% 증가"),
  skill("더블 럭키 다이스", "1을 제외하고 주사위 눈이 같으면 아래 효과의 10 혹은 10%p만큼 강화", 6),
  skill("로디드 다이스", "HP 100 소비, 주사위 1개의 눈을 정할 수 있음"),
  skill("파이렛 스타일", "MP 55 소비, 186초 동안 공격력 21%, 상태 이상 내성 31, 모든 속성 내성 31% 증가, 회피율 315 감소", 21),
];
const base = { 데미지: 83, "크리티컬 확률": 131, "크리티컬 데미지": 149.3, 공격력: 4163 };
const ren = [sharp, skill("오라 웨폰", "HP 100 소비, 130초 동안 몬스터 방어율 무시 16%, 최종 데미지 6% 증가\n5초 마다 자신의 공격 스킬 사용 시 최대 10명의 적을 1100% 데미지로 6번 공격하는 오라 파동 발사")];

function verify(skills, computed, api) {
  const snapshot = {
    statData: { final_stat: Object.entries(api).map(([stat_name, value]) => ({ stat_name, stat_value: String(value) })) },
    skillData: [{ character_skill_grade: "4", character_skill: skills }],
    linkSkillData: {}, petEquipmentData: {},
  };
  const source = { computed, attack: { 공격력: { flat: 2379, percent: 75 } } };
  const before = structuredClone(source);
  const result = verifyCharacterStats(snapshot, source, null);
  assert.deepEqual(source, before);
  return result;
}

test("캡틴의 크확은 쓸샾과 다이스 4·5를 동시에 적용해야 설명된다", () => {
  const { buffNames, comparison } = verify(captain, base, {
    데미지: 103, "크리티컬 확률": 156, "크리티컬 데미지": 157.3, 공격력: 4662, HP: 64012,
  });
  assert.deepEqual(buffNames, ["쓸만한 샤프 아이즈 Lv.30", "다이스 4·5", "파이렛 스타일"]);
  assert.equal(comparison[1].conditionalMatch, "쓸만한 샤프 아이즈 Lv.30 + 다이스 4·5");
  assert.equal(comparison[3].calculated, 4163);
  assert.equal(comparison[3].matched, false);
  assert.equal(comparison[4].calculated, null);
  assert.equal(comparison[4].conditionalMatch, undefined);
});

test("주사위 중복 눈과 공격력 고정치·퍼센트를 실제 적용 순서로 계산한다", () => {
  for (const [데미지, 공격력, label] of [[113, 4662, "5·5"], [103, 4662, "5"], [103, 4692, "3·5"]]) {
    const result = verify(captain, base, { ...base, 데미지, 공격력 });
    assert.deepEqual(result.buffNames, ["다이스 " + label, "파이렛 스타일"]);
  }
});

test("서로 배타적인 주사위 결과나 일부만 맞는 스킬을 중복 인정하지 않는다", () => {
  const dice = verify(captain, base, { ...base, 데미지: 113, "크리티컬 확률": 156 });
  assert.equal(dice.comparison.filter(r => r.conditionalMatch).length, 1);
  assert.deepEqual(verify([sharp], base, { ...base, "크리티컬 확률": 141 }).buffNames, []);
  assert.deepEqual(verify([sharp], base, { "크리티컬 데미지": 157.3 }).buffNames, []);
  assert.deepEqual(verify(captain, base, base).buffNames, []);
  assert.deepEqual(verify([], base, { ...base, 데미지: 103 }).buffNames, []);
});

test("렌의 오라 웨폰은 방무와 최종 데미지의 곱연산을 모두 확인한다", () => {
  const raw = { "최종 데미지": 83.051099, "방어율 무시": 96.22820536104186, "크리티컬 확률": 121, "크리티컬 데미지": 129.2 };
  const api = { "최종 데미지": 94.03, "방어율 무시": 96.83, "크리티컬 확률": 131, "크리티컬 데미지": 137.2 };
  assert.deepEqual(verify(ren, raw, api).buffNames, ["쓸만한 샤프 아이즈 Lv.30", "오라 웨폰"]);
  assert.deepEqual(verify(ren, raw, { ...api, "방어율 무시": 96.82 }).buffNames, ["쓸만한 샤프 아이즈 Lv.30"]);
});
