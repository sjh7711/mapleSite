import { getAbilityTargetOptions, getAbilityTargetValues } from "maple-core/ability";
import { ABILITY_JOB_PRESETS } from "../data/ability-job-presets.js";
import { getAdvancedAbilityBossTargets } from "../data/ability-advanced-boss-presets.js";

export const abilityModes = { boss: "일반 보스용", advanced: "고급 보스용", hunt: "사냥용" };
export function lineSpec(mode, line) {
  const method = mode === "advanced" ? "advanced" : "honor";
  const grade = line === 0 || mode === "advanced" ? "legendary" : "unique";
  return {
    grade, options: getAbilityTargetOptions(line, method, grade),
    values: type => getAbilityTargetValues(type, line, method, grade),
  };
}

export function originalJob(jobId) {
  const job = ABILITY_JOB_PRESETS.find(job => job.id === jobId);
  if (!job) throw new RangeError("직업을 선택해 주세요.");
  const normal = mode => job.presets[mode].map((type, line) =>
    ({ type, minimum: lineSpec(mode, line).values(type).at(-1) }));
  const advanced = getAdvancedAbilityBossTargets(jobId, "advanced", "boss")
    .map(({ type, minimum }) => ({ type, minimum }));
  return { boss: normal("boss"), advanced, hunt: normal("hunt") };
}

export function validatedJob(data) {
  const result = {};
  for (const [mode, label] of Object.entries(abilityModes)) {
    const targets = data?.[mode];
    if (!Array.isArray(targets) || targets.length !== 3)
      throw new RangeError(label + " 옵션 세 줄을 확인해 주세요.");
    const seen = new Set();
    result[mode] = targets.map((target, line) => {
      const { type, minimum } = target ?? {};
      const spec = lineSpec(mode, line);
      if (!spec.options.some(option => option.id === type) || !spec.values(type).includes(minimum))
        throw new RangeError(label + " " + (line + 1) + "번째 줄의 옵션과 수치를 확인해 주세요.");
      if (seen.has(type)) throw new RangeError(label + "에 같은 옵션을 두 번 지정할 수 없습니다.");
      seen.add(type);
      return { type, minimum };
    });
  }
  return result;
}
