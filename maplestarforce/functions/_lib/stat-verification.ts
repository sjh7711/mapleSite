import {
  bossCriticalEffects,
  covenantLinkDamage,
  loadedDiceOutcomes,
  statWindowSkillEffects,
  reconstructCharacterStats,
  type CharacterStatSources,
  type PresetPolicy,
} from "maple-core/stat-efficiency";
import type { CharacterPotentialData, JsonObject } from "./nexon";

type StatRow = { stat_name: string; stat_value: string };

export function statDataWithValues(statData: JsonObject, values?: Record<string, number>) {
  if (!values || !Array.isArray(statData.final_stat)) return statData;
  return {
    ...statData,
    final_stat: (statData.final_stat as StatRow[]).map((row) => Object.hasOwn(values, row.stat_name)
      ? { ...row, stat_value: String(values[row.stat_name]) } : row),
  };
}

export function reconstructPresetSources(
  { character, snapshot }: CharacterPotentialData,
  mainStat: string,
  attackType: "attack" | "magic",
  presetMode: PresetPolicy["mode"],
  { boss = false, includeMaintainedSummon = false } = {},
) {
  return reconstructCharacterStats({
    character, snapshot, mainStat, attackType, presetMode,
    activeSkillNames: boss ? ["익스트림 아쳐리 : 활", "익스트림 아쳐리 : 석궁"] : [],
    includeMaintainedSummon,
  });
}

function roundedStat(name: string, value: number) {
  const scale = /^(?:STR|DEX|INT|LUK|HP|공격력|마력)$/u.test(name) ? 1 : 100;
  return Math.round((value + 1e-9) * scale);
}

type Buff = {
  label: string;
  damage?: number;
  criticalRate?: number;
  criticalDamage?: number;
  ignoreDefense?: number;
  finalDamage?: number;
  flatAttack?: number;
  attackPercent?: number;
  archery?: CharacterStatSources;
};

function verificationBuffGroups(
  snapshot: CharacterPotentialData["snapshot"],
  source: CharacterStatSources,
  maintained: CharacterStatSources | null,
) {
  // 같은 스킬의 레벨이나 주사위 결과는 한 번에 하나만 선택한다.
  const groups: Buff[][] = [];
  const { skillData } = snapshot;
  if (maintained && maintained.computed["최종 데미지"] !== source.computed["최종 데미지"]) {
    groups.push([{ label: "익스트림 아쳐리", archery: maintained }]);
  }
  const { sharpEyes: sharp } = bossCriticalEffects(skillData, {});
  if (sharp.name && sharp.criticalRate > 0 && sharp.criticalDamage > 0) {
    const options = [{
      label: sharp.level ? `${sharp.name} Lv.${sharp.level}` : sharp.name,
      criticalRate: sharp.criticalRate, criticalDamage: sharp.criticalDamage,
      ignoreDefense: sharp.ignoreDefense,
    }];
    // 이미 걸린 샤프 아이즈의 시전 레벨은 현재 레벨과 다를 수 있다.
    if (sharp.name === "샤프 아이즈" && sharp.level === 31 &&
        sharp.criticalRate - sharp.hyperRate === 21 && sharp.criticalDamage === 16) {
      options.push({ ...options[0], label: "샤프 아이즈 Lv.30",
        criticalRate: 20 + sharp.hyperRate, criticalDamage: 15 });
    }
    groups.push(options);
  }
  const dice = loadedDiceOutcomes(skillData);
  if (dice?.length) {
    groups.push(dice.map(({ rolls, ...effects }) => ({
      label: `다이스 ${rolls.join("·")}`, ...effects,
    })));
  }
  const { pirateStyle, weaponAura } = statWindowSkillEffects(skillData);
  if (pirateStyle > 0) groups.push([{ label: "파이렛 스타일", attackPercent: pirateStyle }]);
  if (weaponAura.finalDamage > 0 && weaponAura.ignoreDefense > 0) {
    groups.push([{ label: "오라 웨폰", ...weaponAura }]);
  }
  const covenant = covenantLinkDamage(snapshot.linkSkillData);
  if (covenant > 0) groups.push([{ label: "커버넌트(소환수 유지)", damage: covenant }]);
  return groups;
}

// 검증 전용. 실제 보스 환산과 출처 합산에는 추정 버프를 다시 더하지 않는다.
function matchCombination(source: CharacterStatSources, buffs: Buff[], api: Map<string, number>) {
  const start = buffs.find((buff) => buff.archery)?.archery ?? source;
  const values = { ...start.computed };
  let { flat, percent } = start.attack.공격력;
  const labels = new Map<string, string[]>();
  for (const buff of buffs) {
    const add = (name: string) => labels.set(name, [...(labels.get(name) ?? []), buff.label]);
    if (buff.archery) {
      add("최종 데미지");
      if (start.computed.공격력 !== source.computed.공격력) add("공격력");
    }
    if (buff.flatAttack || buff.attackPercent) {
      flat += buff.flatAttack ?? 0;
      percent += buff.attackPercent ?? 0;
      add("공격력");
    }
    for (const [name, amount] of [
      ["데미지", buff.damage], ["크리티컬 확률", buff.criticalRate], ["크리티컬 데미지", buff.criticalDamage],
    ] as const) {
      if (!amount) continue;
      values[name] += amount;
      add(name);
    }
    if (buff.ignoreDefense) {
      values["방어율 무시"] = 100 - (100 - values["방어율 무시"]) * (1 - buff.ignoreDefense / 100);
      add("방어율 무시");
    }
    if (buff.finalDamage) {
      values["최종 데미지"] = (100 + values["최종 데미지"]) * (1 + buff.finalDamage / 100) - 100;
      add("최종 데미지");
    }
  }
  if (labels.has("공격력")) values.공격력 = Math.floor(flat * (1 + percent / 100) + 1e-8);
  // 같은 조합이 바꾸는 모든 항목이 API와 일치해야 한다.
  for (const name of labels.keys()) {
    const actual = api.get(name);
    if (actual === undefined || roundedStat(name, values[name]) !== roundedStat(name, actual)) return null;
    if (roundedStat(name, source.computed[name]) === roundedStat(name, actual)) labels.delete(name);
  }
  return labels;
}

function conditionalStatMatches(
  snapshot: CharacterPotentialData["snapshot"],
  source: CharacterStatSources | null,
  maintainedSource: CharacterStatSources | null,
  api: Map<string, number>,
) {
  let best = { labels: new Map<string, string[]>(), buffNames: [] as string[] };
  if (!source) return best;
  const groups = verificationBuffGroups(snapshot, source, maintainedSource);
  let combinations: Buff[][] = [[]];
  for (const group of groups) {
    combinations = combinations.flatMap((current) => [
      current, ...group.map((buff) => [...current, buff]),
    ]);
  }
  for (const buffs of combinations) {
    if (!buffs.length) continue;
    const labels = matchCombination(source, buffs, api);
    if (!labels?.size) continue;
    // 더 많은 차이를 설명하는 조합을 고르고 동률이면 필요한 버프 수를 줄인다.
    if (labels.size > best.labels.size ||
        (labels.size === best.labels.size && buffs.length < best.buffNames.length)) {
      best = { labels, buffNames: buffs.map((buff) => buff.label) };
    }
  }
  return best;
}

export function verifyCharacterStats(
  snapshot: CharacterPotentialData["snapshot"],
  source: CharacterStatSources | null,
  maintainedSource: CharacterStatSources | null,
) {
  const rows = Array.isArray(snapshot.statData.final_stat) ? snapshot.statData.final_stat as StatRow[] : [];
  const activeStats = rows.flatMap(({ stat_name: name, stat_value }) => {
    if (!/^(?:STR|DEX|INT|LUK|HP|공격력|마력|데미지|보스 몬스터 데미지|크리티컬 (?:확률|데미지)|방어율 무시|최종 데미지|버프 지속시간|상태이상 추가 데미지)$/u.test(name)) return [];
    const text = String(stat_value ?? "").trim().replaceAll(",", "");
    const api = Number(text);
    if (!text || !Number.isFinite(api)) return [];
    return [{ name, api }];
  });
  const apiByStat = new Map(activeStats.map(row => [row.name, row.api]));
  const { labels, buffNames } = conditionalStatMatches(snapshot, source, maintainedSource, apiByStat);
  const comparison = activeStats.map(({ name, api }) => {
    const calculated = source?.computed[name] ?? null;
    const matched = calculated !== null && roundedStat(name, calculated) === roundedStat(name, api);
    const conditionalMatch = matched ? undefined : labels.get(name)?.join(" + ");
    return {
      name,
      api,
      calculated,
      matched,
      ...(conditionalMatch && { conditionalMatch }),
    };
  });

  const pet = snapshot.petEquipmentData;
  const petPrefix = String(pet?.pet_activate_flag) === "2" ? "world_link_pet_"
    : String(pet?.pet_activate_flag) === "1" ? "world_share_pet_" : "pet_";
  const registeredPetSkills = [...new Set([1, 2, 3].flatMap((number) => {
    const slot = pet?.[`${petPrefix}${number}_auto_skill`] as JsonObject | undefined;
    return [slot?.skill_1, slot?.skill_2]
      .filter((skill): skill is string => typeof skill === "string" && Boolean(skill.trim()))
      .map((skill) => skill.trim());
  }))];
  return { comparison, buffNames, registeredPetSkills };
}
