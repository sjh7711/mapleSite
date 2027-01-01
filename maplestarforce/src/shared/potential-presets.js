import {
  POTENTIAL_PAGE_TARGETS,
  parsePotentialOption,
} from "maple-core/potential";

const REGULAR_PRESET_PARTS = {
  1: { name: "무기", kind: "weapon" },
  2: { name: "엠블렘", kind: "emblem" },
  3: { name: "보조무기", kind: "weapon" },
  4: { name: "포스실드/소울링", kind: "weapon" },
  5: { name: "방패", kind: "weapon" },
  13: { name: "벨트", kind: "accessory", statsOnly: true },
  15: { name: "얼굴장식", kind: "accessory" },
  16: { name: "눈장식", kind: "accessory" },
  17: { name: "귀고리", kind: "accessory" },
  18: { name: "반지", kind: "accessory" },
  19: { name: "펜던트", kind: "accessory" },
  20: { name: "기계심장", kind: "accessory", statsOnly: true },
};
const STAT_TARGET_TYPES = [
  "str-percent",
  "dex-percent",
  "int-percent",
  "luk-percent",
];
export const MAX_POTENTIAL_TARGET_SETS = 16;

function optionMetrics(option) {
  if (!option || typeof option.name !== "string") return null;
  try {
    return parsePotentialOption(option.name);
  } catch {
    return null;
  }
}

function minimumPositiveValue(line, selectValue) {
  if (!Array.isArray(line)) return null;
  const values = line
    .map(optionMetrics)
    .filter(Boolean)
    .map(selectValue)
    .filter((value) => Number.isFinite(value) && value > 0);
  return values.length ? Math.min(...values) : null;
}

function maximumPositiveValue(line, selectValue) {
  if (!Array.isArray(line)) return null;
  const values = line
    .map(optionMetrics)
    .filter(Boolean)
    .map(selectValue)
    .filter((value) => Number.isFinite(value) && value > 0);
  return values.length ? Math.max(...values) : null;
}

function lineMinimumValues(tables, selectValue) {
  if (!Array.isArray(tables) || tables.length < 3) return null;
  const values = tables.slice(0, 3).map((line) =>
    minimumPositiveValue(line, selectValue)
  );
  return values.every(Number.isFinite) ? values : null;
}

function roundTarget(value) {
  return Math.round(value * 1e10) / 1e10;
}

function additiveLineTarget(tables, selectValue, lineCount) {
  const values = lineMinimumValues(tables, selectValue);
  if (!values || lineCount < 1 || lineCount > values.length) return null;
  return roundTarget(
    values.toSorted((left, right) => left - right)
      .slice(0, lineCount)
      .reduce((sum, value) => sum + value, 0),
  );
}

export function getRegularPresetPart({ system, part, grade }) {
  if (system !== "regular" || grade !== "legendary") return null;
  return REGULAR_PRESET_PARTS[Number(part)] ?? null;
}

export function supportsRegularOptimalPreset(options) {
  return Boolean(getRegularPresetPart(options));
}

const STAT_NAMES = ["STR", "DEX", "INT", "LUK"];
const WHOLE_STEPS = [0, 1, 2];
const HALF_STEPS = [0, 0.5, 1, 1.5, 2];

// 첫 줄은 레전드리 고정. 나머지 두 줄을 하나씩 첫 줄의 수치로 교체한다.
function statThresholds(category) {
  const [first, second, third] = category.lineValues;
  return [first + second + third, first * 2 + Math.min(second, third), first * 3];
}

function getAccessoryPreset({
  tables, partInfo, part, includeNearOptimal, includeDropMeso,
  minExtra, accessoryStat, includeAllStat,
}) {
  const stats = STAT_TARGET_TYPES.map((type, index) => targetCategory({
    id: "stat", type, label: STAT_NAMES[index], tables,
    selectValue: metrics => metrics.statPercent[index],
  }));
  const all = targetCategory({
    id: "all", type: "all-stat-percent", label: "올스탯", tables,
    selectValue: metrics => metrics.allStatPercent,
  });
  if (!stats.every(Boolean) || !all) return null;
  const index = STAT_NAMES.indexOf(accessoryStat);
  if (index < 0) accessoryStat = "all";
  minExtra = Math.ceil(minExtra);
  includeNearOptimal = minExtra === 0 && Boolean(includeNearOptimal);
  const thresholds = statThresholds(stats[Math.max(0, index)]);
  const statTargets = stats.map(stat => {
    const levels = statThresholds(stat);
    return includeNearOptimal ? 2 * levels[0] - levels[1] : levels[minExtra];
  });
  const allStatTarget = statThresholds(all)[minExtra];

  // 드메가 없는 부위에서도 스탯 목표는 독립적으로 사용할 수 있다.
  const dropMesoValue = (key, lines) => partInfo.statsOnly
    ? null
    : additiveLineTarget(tables, (metrics) => metrics[key], lines);
  const dropOne = dropMesoValue("drop", 1);
  const dropTwo = dropMesoValue("drop", 2);
  const mesoOne = dropMesoValue("meso", 1);
  const mesoTwo = dropMesoValue("meso", 2);
  const canIncludeDropMeso = [dropOne, dropTwo, mesoOne, mesoTwo].every(Number.isFinite);
  const includesDropMeso = canIncludeDropMeso && Boolean(includeDropMeso);

  const statTargetSets = [];
  const previewRows = [];
  const add = (targets, group, example) => {
    statTargetSets.push(targets);
    previewRows.push({ ...example, group });
  };
  for (const [i, stat] of stats.entries()) {
    if (index >= 0 && index !== i) continue;
    const value = statTargets[i];
    const pure = { ...stat, type: stat.type.replace("-percent", "-only-percent") };
    const candidates = [0, 1, 2, 3].flatMap(count => {
      if (count && !includeAllStat) return [];
      const pattern = [...Array(3 - count).fill("stat"), ...Array(count).fill("all")];
      return minimumRows([pure, all], pattern, row => row.sum >= value);
    });
    if (index < 0 && includeAllStat) {
      // 전체 스탯은 기존 네 가지 합산 목표와 별도 올스탯 목표를 유지한다.
      add([{ type: stat.type, value }], stat.label, candidates[0]);
    } else {
      for (const row of candidates) {
        add(row.targets, row.targets.length > 1 ? "혼합" : "단일", row);
      }
    }
  }
  if (index < 0 && includeAllStat) {
    const [example] = minimumRows([all], ["all", "all", "all"], row => row.sum >= allStatTarget);
    add([{ type: all.type, value: allStatTarget }], "올스탯", example);
  }
  const dropMesoTargetSets = includesDropMeso ? [
    [{ type: "drop", value: dropTwo }],
    [{ type: "meso", value: mesoTwo }],
    [
      { type: "drop", value: dropOne },
      { type: "meso", value: mesoOne },
    ],
  ] : [];
  const targetSets = [...statTargetSets, ...dropMesoTargetSets];
  const statDescription = [
    `${index < 0 ? STAT_NAMES.join("·") : accessoryStat} ${statTargets[Math.max(index, 0)]}%`,
  ];
  if (includeAllStat && index < 0) statDescription.push(`올스탯 ${allStatTarget}%`);
  if (includesDropMeso) {
    statDescription.push(
      `드랍 ${dropTwo}%`,
      `메획 ${mesoTwo}%`,
      `드랍 ${dropOne}% + 메획 ${mesoOne}%`,
    );
  }

  return {
    id: [
      `regular-accessory-${part}`,
      includeNearOptimal ? "near-optimal" : "optimal",
      includesDropMeso ? "drop-meso" : "stats-only",
    ].join("-"),
    kind: partInfo.kind,
    name: partInfo.name,
    label: `${partInfo.name} ${
      includeNearOptimal ? "정옵션 -3% " : "정옵션 "
    }${targetSets.length}세트 적용`,
    description: statDescription.join(" · "),
    minExtra, extraSteps: WHOLE_STEPS, thresholds, accessoryStat,
    includesAllStat: includeAllStat, previewRows,
    targetSets,
    values: {
      stat: statTargets[0],
      allStat: allStatTarget,
      drop: dropTwo,
      meso: mesoTwo,
      mixedDrop: dropOne,
      mixedMeso: mesoOne,
    },
    canIncludeIgnoreDefense: false,
    includesIgnoreDefense: false,
    canIncludeNearOptimal: minExtra === 0,
    includesNearOptimal: Boolean(includeNearOptimal),
    canIncludeDropMeso,
    includesDropMeso,
  };
}

function targetCategory({ id, type, label, tables, selectValue }) {
  if (!Array.isArray(tables) || tables.length < 3) return null;
  const options = tables.slice(0, 3).map(line =>
    [...new Set(line.map(optionMetrics).filter(Boolean).map(selectValue).filter(value => value > 0))]
      .sort((a, b) => b - a));
  if (options.some(values => !values.length)) return null;
  const lineValues = options.map(values => values.at(-1));
  const low = Math.min(...lineValues.slice(1));
  const high = options[0][0];
  return { id, type, label, lineValues, options, low, high };
}

function uniquePermutations(values) {
  const permutations = new Map();
  for (let first = 0; first < values.length; first += 1) {
    for (let second = 0; second < values.length; second += 1) {
      if (second === first) continue;
      const third = [0, 1, 2].find((index) => index !== first && index !== second);
      const permutation = [values[first], values[second], values[third]];
      permutations.set(permutation.join("|"), permutation);
    }
  }
  return [...permutations.values()];
}

function patternTargetSets(categories, pattern) {
  const categoryMap = new Map(categories.map((category) => [category.id, category]));
  const typeOrder = [...new Set(pattern)];
  const targetSets = new Map();
  for (const permutation of uniquePermutations(pattern)) {
    const totals = new Map(typeOrder.map((id) => [id, 0]));
    permutation.forEach((id, lineIndex) => {
      const category = categoryMap.get(id);
      totals.set(id, totals.get(id) + category.lineValues[lineIndex]);
    });
    const targets = typeOrder.map((id) => {
      const category = categoryMap.get(id);
      return {
        type: category.type,
        value: roundTarget(totals.get(id)),
      };
    });
    const signature = targets.map(({ type, value }) => `${type}:${value}`).join("|");
    targetSets.set(signature, targets);
  }
  return [...targetSets.values()];
}

// 실제 확률표에 존재하는 세 줄만 순열별로 열거한다. 같은 합계라면 첫 줄이
// 높은 예시를 보여주고, 더 낮은 목표로 이미 포함되는 OR 조건은 제거한다.
function minimumRows(categories, pattern, accept) {
  const byId = new Map(categories.map(category => [category.id, category]));
  const order = [...new Set(pattern)].map(id => byId.get(id));
  const matches = new Map();
  for (const permutation of uniquePermutations(pattern)) {
    const line = permutation.map(id => byId.get(id));
    for (const a of line[0].options[0]) {
      for (const b of line[1].options[1]) {
        for (const c of line[2].options[2]) {
          const values = [a, b, c];
          const targets = order.map(category => ({
            type: category.type,
            value: values.reduce((sum, v, i) => sum + (line[i] === category ? v : 0), 0),
          }));
          const score = values.reduce((sum, v, i) => {
            const { low, high } = line[i];
            return sum + (high > low ? (v - low) / (high - low) : Number(i === 0));
          }, -1);
          const sum = a + b + c;
          if (!accept({ targets, score, sum })) continue;
          const key = targets.map(target => target.value).join("/");
          const priority = Number(a === line[0].high) * 10000 + a * 100 + b;
          if (matches.get(key)?.priority >= priority) continue;
          const lines = values.map((v, i) => ({
            label: `${line[i].label} ${v}%`, extra: i > 0 && v > line[i].low,
          }));
          matches.set(key, { targets, lines, priority, score, sum });
        }
      }
    }
  }
  const rows = [...matches.values()];
  return rows.filter(row => !rows.some(other => row !== other &&
    other.targets.every(({ value }, i) => value <= row.targets[i].value)))
    .sort((a, b) => a.score - b.score || b.targets[0].value - a.targets[0].value);
}

function describeTargetSet(targetSet, categories) {
  const labels = new Map(categories.map(({ type, label }) => [type, label]));
  return targetSet
    .map(({ type, value }) => `${labels.get(type) ?? type} ${value}%`)
    .join(" + ");
}

function getOffensePreset({
  tables,
  partInfo,
  attackType,
  includeIgnoreDefense,
  includePpyogong,
  minExtra,
}) {
  if (!["attack", "magic"].includes(attackType)) return null;
  const attackTargetType = attackType === "magic"
    ? "magic-power-percent"
    : "attack-power-percent";
  const attackLabel = attackType === "magic" ? "마력" : "공격력";
  const selectAttack = attackType === "magic"
    ? (metrics) => metrics.magicPercent
    : (metrics) => metrics.attackPercent;
  const attack = targetCategory({
    id: "attack",
    type: attackTargetType,
    label: attackLabel,
    tables,
    selectValue: selectAttack,
  });
  const boss = partInfo.kind === "weapon"
    ? targetCategory({
        id: "boss",
        type: "boss-damage",
        label: "보공",
        tables,
        selectValue: (metrics) => metrics.bossDamage,
      })
    : null;
  if (minExtra > 0) includePpyogong = false;
  if (boss && !includePpyogong) {
    const firstLineBoss = maximumPositiveValue(
      tables[0],
      (metrics) => metrics.bossDamage,
    );
    if (Number.isFinite(firstLineBoss)) {
      // 첫 줄 보공 35%(201+는 40%)인 뾰공만 제외하고,
      // 상위 보공 40%(201+는 45%) 조합은 정옵 세트에 유지한다.
      boss.lineValues[0] = firstLineBoss;
    }
  }
  const ignoreDefense = targetCategory({
    id: "ignore-defense",
    type: "ignore-defense",
    label: "방무",
    tables,
    selectValue: (metrics) => metrics.ignoreDefense,
  });
  if (!attack) return null;
  const halfCategory = [boss, includeIgnoreDefense && ignoreDefense]
    .find(category => category && category.options[1].includes((category.low + category.high) / 2));
  const extraSteps = halfCategory ? HALF_STEPS : WHOLE_STEPS;
  if (!halfCategory) minExtra = Math.ceil(minExtra);

  const categories = [attack, boss, ignoreDefense].filter(Boolean);
  const patterns = [["attack", "attack", "attack"]];
  if (boss) {
    patterns.push(
      ["attack", "attack", "boss"],
      ["attack", "boss", "boss"],
      ["boss", "boss", "boss"],
    );
  }
  if (includeIgnoreDefense && ignoreDefense) {
    patterns.push(["attack", "attack", "ignore-defense"]);
    if (boss) {
      patterns.push(
        ["attack", "boss", "ignore-defense"],
        ["boss", "boss", "ignore-defense"],
      );
    }
  }
  const short = { attack: attackType === "magic" ? "마" : "공", boss: "보", "ignore-defense": "방" };
  const previewRows = patterns.flatMap(pattern => {
    const group = pattern.map(id => short[id]).reverse().join("");
    if (minExtra > 0) {
      return minimumRows(categories, pattern, row => row.score >= minExtra)
        .map(row => ({ ...row, group }));
    }
    return patternTargetSets(categories, pattern).map(targets => {
      const [row] = minimumRows(categories, pattern, candidate =>
        candidate.targets.every(({ value }, i) => value === targets[i].value));
      return { ...row, targets, group };
    });
  });
  let targetSets = previewRows.map(row => row.targets);
  if (!minExtra && partInfo.kind === "emblem") {
    const attackOnly = targetSets.filter((targets) =>
      targets.length === 1 && targets[0].type === attackTargetType
    );
    const attackAndIgnoreDefense = targetSets
      .filter((targets) =>
        targets.some(({ type }) => type === attackTargetType) &&
        targets.some(({ type }) => type === "ignore-defense")
      )
      .toSorted((left, right) => {
        const attackValue = (targets) =>
          targets.find(({ type }) => type === attackTargetType)?.value ?? 0;
        return attackValue(right) - attackValue(left);
      });
    targetSets = [attackOnly[0], attackAndIgnoreDefense[0]].filter(Boolean);
  }
  const descriptions = targetSets.map((targetSet) =>
    describeTargetSet(targetSet, categories)
  );

  return {
    id: [
      `regular-${partInfo.kind}-${attackType}-optimal`,
      includeIgnoreDefense ? "ied1" : "no-ied",
      includePpyogong ? "ppyogong" : "no-ppyogong",
    ].join("-"),
    kind: partInfo.kind,
    name: partInfo.name,
    label: `${partInfo.name} ${attackLabel} 정옵션 ${targetSets.length}세트 적용`,
    description: descriptions.join(" · "),
    targetSetLabels: descriptions,
    minExtra, extraSteps,
    previewRows: targetSets.map(targets => previewRows.find(row => row.targets === targets)),
    targetSets,
    values: {
      attackLines: attack.lineValues,
      bossLines: boss?.lineValues ?? null,
      ignoreDefenseLines: ignoreDefense?.lineValues ?? null,
      ignoreDefenseOne: ignoreDefense
        ? Math.min(...ignoreDefense.lineValues)
        : null,
    },
    canIncludeIgnoreDefense: Boolean(ignoreDefense),
    includesIgnoreDefense: Boolean(includeIgnoreDefense && ignoreDefense),
    canIncludePpyogong: Boolean(boss),
    includesPpyogong: Boolean(partInfo.kind === "weapon" && includePpyogong),
  };
}

export function getRegularOptimalPreset({
  system,
  part,
  grade,
  tables,
  attackType = "attack",
  includeIgnoreDefense = false,
  includePpyogong = true,
  includeNearOptimal = false,
  includeDropMeso = true,
  minExtra = 0,
  accessoryStat = "all",
  includeAllStat = true,
}) {
  if (!HALF_STEPS.includes(minExtra)) minExtra = 0;
  const partInfo = getRegularPresetPart({ system, part, grade });
  if (!partInfo) return null;
  return partInfo.kind === "accessory"
    ? getAccessoryPreset({
        tables,
        partInfo,
        part: Number(part),
        includeNearOptimal,
        includeDropMeso, minExtra, accessoryStat, includeAllStat,
      })
    : getOffensePreset({
        tables,
        partInfo,
        attackType,
        includeIgnoreDefense,
        includePpyogong, minExtra,
      });
}

export function materializePresetTargetSets(preset, options = {}) {
  const {
    maxTargets = 3,
    maxSets = MAX_POTENTIAL_TARGET_SETS,
    availableTypes = null,
  } = typeof options === "number" ? { maxTargets: options } : options;
  if (
    !preset ||
    !Array.isArray(preset.targetSets) ||
    preset.targetSets.length < 1 ||
    preset.targetSets.length > maxSets
  ) return [];
  const allowedTypes = availableTypes ? new Set(availableTypes) : null;
  for (const targets of preset.targetSets) {
    if (!Array.isArray(targets) || targets.length < 1 || targets.length > maxTargets) {
      return [];
    }
    const seen = new Set();
    for (const target of targets) {
      if (
        !target ||
        !POTENTIAL_PAGE_TARGETS[target.type] ||
        (allowedTypes && !allowedTypes.has(target.type)) ||
        seen.has(target.type) ||
        !Number.isFinite(Number(target.value)) ||
        Number(target.value) <= 0
      ) return [];
      seen.add(target.type);
    }
  }
  return preset.targetSets.map((targets) => {
    const materialized = targets.map((target) => ({
      type: target.type,
      value: target.value,
    }));
    while (materialized.length < maxTargets) {
      materialized.push({ type: "", value: "" });
    }
    return { targets: materialized };
  });
}
