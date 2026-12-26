import {
  POTENTIAL_BOSS_DEFENSE,
  POTENTIAL_PAGE_TARGETS,
  STAT_EQUIVALENCE,
  getAvailablePotentialTargetTypes,
  getPotentialBossEquivalentGoal,
  getPotentialBossTargetType,
  hasPotentialBossProfile,
  isBossPotentialTarget,
} from "maple-core/potential";
import { getProfileSubStats } from "./profile-stat-equivalence.js";

export const MIN_TARGET_CHANCE_PERCENT = 0.01;
export const MAX_TARGET_CHANCE_PERCENT = 99.99;
// Legacy default / manual-input fallback. Mean mode computes its own cost CDF.
export const DEFAULT_TARGET_CHANCE_PERCENT = 63.21;
export const TARGET_CHANCE_DEFAULT_REVISION = 1;

// 잠재·에디셔널에서 직업/부위에 따라 자주 직접 찾는 특수 옵션은 항상
// 목록 위에 둔다. 목록에 존재하지 않는 옵션은 정렬 과정에서 자연스럽게 빠진다.
export const PRIORITY_POTENTIAL_TARGET_TYPES = Object.freeze([
  "attack-power-percent",
  "magic-power-percent",
  "boss-damage",
  "ignore-defense",
  "damage",
  "cooldown",
  "critical-damage",
  "critical-rate",
]);

// 일반 잠재의 공격력·마력 고정 수치는 필요한 경우 고를 수 있게 하되,
// 자주 찾는 비율·특수 옵션보다 앞에 섞이지 않도록 목록 맨 아래에 둔다.
const REGULAR_TRAILING_TARGET_TYPES = Object.freeze([
  "attack-power-flat",
  "magic-power-flat",
]);

export const ADDITIONAL_TARGET_TYPE_ORDER = Object.freeze([
  ...PRIORITY_POTENTIAL_TARGET_TYPES,
  "stat-equivalent",
  "str-percent",
  "dex-percent",
  "int-percent",
  "luk-percent",
  "hp-percent",
  "all-stat-percent",
  "drop",
  "meso",
  "str-per-nine",
  "dex-per-nine",
  "int-per-nine",
  "luk-per-nine",
  "str-flat",
  "dex-flat",
  "int-flat",
  "luk-flat",
  "hp-flat",
  "attack-power-flat",
  "magic-power-flat",
  "all-stat-flat",
  "auto-steal",
]);

export function normalizePotentialTargetChance(
  value,
  fallback = DEFAULT_TARGET_CHANCE_PERCENT,
) {
  if (value === "" || value === null || value === undefined) return fallback;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(
    MAX_TARGET_CHANCE_PERCENT,
    Math.max(
      MIN_TARGET_CHANCE_PERCENT,
      Math.round(numeric * 100) / 100,
    ),
  );
}

/** 과거 기본값 50%만 한 번 옮기고 사용자가 정한 값은 그대로 둔다. */
export function migratePotentialTargetChanceDefault({
  targetChancePercent,
  targetChanceAverage,
  targetChanceDefaultRevision,
}) {
  const shouldMigrateLegacyDefault =
    targetChanceDefaultRevision !== TARGET_CHANCE_DEFAULT_REVISION &&
    Number(targetChancePercent) === 50;

  return {
    targetChanceAverage: typeof targetChanceAverage === "boolean" ? targetChanceAverage
      : targetChancePercent == null || shouldMigrateLegacyDefault ||
        Number(targetChancePercent) === DEFAULT_TARGET_CHANCE_PERCENT,
    targetChancePercent: normalizePotentialTargetChance(
      shouldMigrateLegacyDefault
        ? DEFAULT_TARGET_CHANCE_PERCENT
        : targetChancePercent,
    ),
    targetChanceDefaultRevision: TARGET_CHANCE_DEFAULT_REVISION,
  };
}

/** 화면에 노출하는 유효 목표의 라벨과 단위를 돌려준다. */
export function getPotentialTargetInfo(type) {
  const fixed = POTENTIAL_PAGE_TARGETS[type];
  if (fixed) return { ...fixed, exact: false };
  return null;
}

export function formatPotentialTargetSummary({ type, value }) {
  const info = getPotentialTargetInfo(type);
  if (!info) return String(type);
  let label = info.label;
  if ((info.unit === "%" || info.unit.endsWith("급")) && label.endsWith(info.unit)) {
    label = label.slice(0, -info.unit.length);
  }
  return `${label} ${value}${info.unit}`;
}

/** 빈 목표는 유지하되, 공식 옵션 원문 목표는 실제 잠재 줄 수(1~3)만 받는다. */
export function isCompletePotentialTarget(target) {
  const info = getPotentialTargetInfo(target?.type);
  const value = Number(target?.value);
  if (!info || !Number.isFinite(value) || value <= 0) return false;
  return !info.exact || (Number.isSafeInteger(value) && value <= 3);
}

/** 환산 가능한 조건만 합산하고, 제외한 조건은 이름을 숨기지 않는다. */
export function summarizePotentialTargetEquivalents(items, characterName) {
  const basis = `${characterName || "내 캐릭터"} 기준 환산`;
  const values = Array.isArray(items) ? items : [];
  const converted = values.filter(({ mainStatPercent, attackPercent }) =>
    Number.isFinite(mainStatPercent) && Number.isFinite(attackPercent)
  );
  const excludedLabels = values
    .filter(({ mainStatPercent, attackPercent }) =>
      !Number.isFinite(mainStatPercent) || !Number.isFinite(attackPercent)
    )
    .map(({ label }) => label)
    .filter(Boolean);
  const excluded = excludedLabels.length > 0
    ? ` · 환산 제외: ${excludedLabels.join(", ")}`
    : "";

  if (converted.length === 0) {
    return values.length > 0
      ? `${basis} · 환산 가능한 조건 없음${excluded}`
      : "";
  }

  const format = (value) => Number(value).toLocaleString("ko-KR", {
    maximumFractionDigits: 2,
  });
  const main = converted.reduce(
    (sum, equivalent) => sum + equivalent.mainStatPercent,
    0,
  );
  const attack = converted.reduce(
    (sum, equivalent) => sum + equivalent.attackPercent,
    0,
  );
  return `${basis} · 주스탯 ${format(main)}%급 · 공/마 ${format(attack)}%급${excluded}`;
}

export function potentialBossCalculationOptions(profile, part, includeIgnoreDefense) {
  return {
    mainStat: profile.mainStat,
    subStat: profile.subStat === "none" ? null : profile.subStat,
    subStats: getProfileSubStats(profile),
    attackType: profile.attackType,
    characterLevel: Math.round(profile.characterLevel ?? profile.character?.level),
    statEquivalence: {
      ...STAT_EQUIVALENCE,
      ...profile.statEquivalence,
      includePotentialIgnoreDefense: getPotentialBossTargetType(part) !== "boss-attack-equivalent" ||
        includeIgnoreDefense !== false,
    },
    enemyDefense: POTENTIAL_BOSS_DEFENSE,
  };
}

function potentialBossGoal(targets, profile, part, includeIgnoreDefense, fixedFirstOption) {
  return getPotentialBossEquivalentGoal({
    ...potentialBossCalculationOptions(profile, part, includeIgnoreDefense),
    bossTargetType: getPotentialBossTargetType(part),
    targets: mergePotentialTargets(targets).map(({ type, value }) => ({ targetType: type, target: value })),
    fixedFirstOption,
  });
}

export function formatPotentialBossGoal(targets, profile, part, includeIgnoreDefense, fixedFirstOption = null) {
  const conditions = potentialBossGoal(targets, profile, part, includeIgnoreDefense, fixedFirstOption);
  return conditions.map(({ targetType, target }) => formatPotentialTargetSummary({
    type: targetType,
    value: Number(target.toFixed(2)),
  })).join(" + ");
}

/** 방무가 환산되는 장비에서도 직접 입력한 수치 자체는 방무로 대체하지 않는다. */
export function shouldShowPotentialIgnoreDefense({
  part, profile, targetSets, availableTargetTypes, showEquivalence,
  fixedFirstOption = null, compareByGrade = false, changesResult,
}) {
  if (getPotentialBossTargetType(part) !== "boss-attack-equivalent" ||
      !hasPotentialBossProfile(profile) || profile.statEquivalence.currentIgnoreDefense >= 1) return false;
  // OFF에서도 다시 켤 수 있게 현재 상태와 무관하게 양쪽을 비교한다.
  if (showEquivalence && targetSets.some((targets) =>
    formatPotentialBossGoal(targets, profile, part, true, fixedFirstOption) !==
    formatPotentialBossGoal(targets, profile, part, false, fixedFirstOption)
  )) return true;

  if (!availableTargetTypes.includes("ignore-defense")) return false;
  const usesGrade = targetSets.some((targets) =>
    targets.some(({ type }) => type === "boss-attack-equivalent") ||
    (compareByGrade && fixedFirstOption && targets.length > 0));
  return Boolean(usesGrade && changesResult());
}

/** 방무 합산 순서에 따른 미세한 부동소수점 오차는 결과 변화로 보지 않는다. */
function potentialResultSignature(result) {
  const probability = (row) => row?.rawProbability?.toPrecision(12);
  if (result.prime) {
    return [probability(result.prime), probability(result.meso), result.equivalentTargetSets];
  }
  if ("possible" in result) {
    return [result.possible, ...[result.regular, result.additional].map((row) => [
      probability(row), row?.requirements.map(({ targetType, target }) =>
        [targetType, target.toFixed(2)]),
    ])];
  }
  return probability(result);
}

export function ignoreDefenseChangesResult(calculate) {
  // 방무를 제외하면 환산 대상이 하나도 남지 않는 프라임 목표도 있다.
  const signature = (enabled) => {
    try { return JSON.stringify(potentialResultSignature(calculate(enabled))); }
    catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  };
  return signature(true) !== signature(false);
}

/** 화면과 버튼 판정이 같은 계산을 재사용한다. 마지막 입력의 ON/OFF 두 결과만 보관한다. */
export function cachePotentialResults(calculate) {
  let key, lastTables;
  const results = new Map();
  return (options, tables) => {
    const { statEquivalence, ...rest } = options;
    const { includePotentialIgnoreDefense, ...equivalence } = statEquivalence;
    const nextKey = JSON.stringify([rest, equivalence]);
    if (key !== nextKey || Object.keys(tables).some((name) => tables[name] !== lastTables[name])) {
      key = nextKey;
      lastTables = tables;
      results.clear();
    }
    if (!results.has(includePotentialIgnoreDefense)) {
      results.set(includePotentialIgnoreDefense, calculate({ ...options, ...tables }));
    }
    return results.get(includePotentialIgnoreDefense);
  };
}

/** 잠재·에디셔널의 긴 목표 목록에서 주요 특수 옵션을 먼저 표시한다. */
export function orderPotentialTargetTypes(types, { system } = {}) {
  const values = Array.isArray(types) ? [...types] : [];
  const orderedTypes = system === "additional"
    ? ADDITIONAL_TARGET_TYPE_ORDER
    : PRIORITY_POTENTIAL_TARGET_TYPES;
  const priority = new Map(
    orderedTypes.map((type, index) => [type, index]),
  );
  const trailing = system === "regular"
    ? new Map(
        REGULAR_TRAILING_TARGET_TYPES.map((type, index) => [type, index]),
      )
    : new Map();
  const originalOrder = new Map(values.map((type, index) => [type, index]));
  return values.sort((left, right) => {
    const leftPriority = priority.get(left) ?? Number.POSITIVE_INFINITY;
    const rightPriority = priority.get(right) ?? Number.POSITIVE_INFINITY;
    if (leftPriority !== rightPriority) return leftPriority - rightPriority;

    const leftTrailing = trailing.has(left);
    const rightTrailing = trailing.has(right);
    if (leftTrailing !== rightTrailing) return leftTrailing ? 1 : -1;
    if (leftTrailing && rightTrailing) {
      return trailing.get(left) - trailing.get(right);
    }
    return (originalOrder.get(left) ?? 0) - (originalOrder.get(right) ?? 0);
  });
}

// The Prime picker and the two rerolled rows share the same priority.
export function primeAttackPriority({ system, grade, part, resetMethod, mainStat }) {
  if (system !== "regular" || grade !== "legendary" || resetMethod !== "prime" ||
      ![1, 2, 3].includes(Number(part))) return null;
  const stats = ["str-percent", "dex-percent", "int-percent", "luk-percent"];
  const main = String(mainStat).toLowerCase() + "-percent";
  return [
    "boss-attack-equivalent",
    "attack-power-percent", "magic-power-percent", "boss-damage",
    "ignore-defense", "damage", "critical-rate",
    ...(stats.includes(main) ? [main, "all-stat-percent", ...stats.filter(stat => stat !== main)] :
      [...stats, "all-stat-percent"]),
  ];
}

export function orderPrimeAttackTargets(types, priority) {
  if (!priority) return types;
  return [...priority.filter(type => types.includes(type)), ...types.filter(type => !priority.includes(type))];
}

/** 첫 줄은 공식 문구와 같은 종류 안의 수치 순서를 보존한다. */
export function orderFirstLineOptions(names, orderedTargetTypes, system) {
  const ranks = new Map(orderedTargetTypes.map((type, index) => [type, index]));
  const ranked = names.map((name) => {
    const types = getAvailablePotentialTargetTypes([[{ name }]], { system });
    // 올스탯은 개별 스탯 목표에도 기여하지만 목록에서는 별도 종류로 표시한다.
    const type = types.find((value) => value.startsWith("all-stat-")) ??
      types.find((value) => value !== "stat-equivalent");
    return { name, rank: ranks.get(type) ?? ranks.size };
  });
  return ranked.sort((left, right) => left.rank - right.rank).map(({ name }) => name);
}

export function isSavedAttackGearStatGrade(type, part) {
  return type === "stat-equivalent" &&
    getPotentialBossTargetType(part) === "boss-attack-equivalent";
}

/** 환산 목표는 재설정되는 옵션의 첫 칸에만 표시한다. */
export function getPotentialTargetTypesForRow({
  availableTargetTypes,
  targets,
  index,
  hasProfile,
  system,
  part,
  bossTargetType,
  firstTargetIndex = 0,
}) {
  if (index < firstTargetIndex) return [];
  const isGrade = (type) => type === "stat-equivalent" || isBossPotentialTarget(type);
  const types = bossTargetType
    ? [bossTargetType, ...availableTargetTypes.filter((type) =>
      !isGrade(type) || (type === "stat-equivalent" && targets[index]?.type === type))]
    : availableTargetTypes;
  if (index > firstTargetIndex && isGrade(targets[firstTargetIndex]?.type)) {
    // 모자 에디셔널은 주스탯 환산과 별도로 쿨타임 감소 목표를 함께 둔다.
    return system === "additional" && Number(part) === 6
      ? types.filter((type) => type === "cooldown")
      : [];
  }
  return types.filter((type) =>
    (!isGrade(type) || (hasProfile && index === firstTargetIndex))
  );
}

/** 입력 칸은 유지하고 계산에 넘길 때 같은 옵션의 합계 목표를 만든다. */
export function mergePotentialTargets(targets) {
  const totals = new Map();
  for (const target of targets) {
    if (!isCompletePotentialTarget(target)) continue;
    const value = Number(target.value);
    const previous = totals.get(target.type);
    if (!previous) {
      totals.set(target.type, { type: target.type, value });
      continue;
    }
    previous.value = Number((target.type === "ignore-defense"
      ? 100 * (1 - (1 - previous.value / 100) * (1 - value / 100))
      : previous.value + value).toFixed(10));
  }
  return [...totals.values()];
}

/** 이전 프라임의 줄별 목표를 두 줄 합계 목표로 옮긴다. 첫 칸은 비워 둔다. */
export function migratePrimePotentialTargetSets(targetSets) {
  return targetSets.map(({ targets }) => {
    const totals = new Map();
    for (const target of targets.slice(1)) {
      if (!target.type) continue;
      const previous = totals.get(target.type);
      if (!previous || !isCompletePotentialTarget(previous)) {
        totals.set(target.type, { ...target });
      } else if (isCompletePotentialTarget(target)) {
        const left = Number(previous.value);
        const right = Number(target.value);
        previous.value = target.type === "ignore-defense"
          ? Number((100 * (1 - (1 - left / 100) * (1 - right / 100))).toFixed(10))
          : left + right;
      }
    }
    const next = [{ type: "", value: "" }, ...totals.values()];
    while (next.length < 3) next.push({ type: "", value: "" });
    return { targets: next };
  });
}
