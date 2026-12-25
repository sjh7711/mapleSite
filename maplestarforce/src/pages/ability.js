import { calculateGeometricMeanChance } from "maple-core/potential";
import { calculatorStorage, isSharedResult, registerResultShare } from "../shared/result-share-state.js";
import {
  ABILITY_GRADES,
  ABILITY_RESET_METHODS,
  calculateAbilityAttemptsForChance,
  calculateAbilityExpected,
  calculateAbilityAbyssAttemptsForChance,
  calculateAbilityAbyssChanceWithin,
  chooseAbilityAbyssResult,
  getAbilityOption,
  getAbilityTargetOptions,
  getAbilityTargetValues,
  honorTargetGrade,
  recommendedAbilityStrategy,
} from "maple-core/ability";
import { abilityLockBoard, lowerAbilityValues, remainingAbilityTargets } from "../shared/ability-lock-board.js";
import { abilityRouteCostForChance } from "maple-core/ability-route-reach";
import {
  ABILITY_JOB_PRESETS,
} from "../data/ability-job-presets.js";
import { originalJob, validatedJob } from "../shared/job-defaults.js";
import { publishedSettings, updateKey } from "../shared/published-settings.js";
import {
  cardWithHead,
  chipRow,
  createReachChanceControl,
  createReachComparison,
  element,
  formatAttempts,
  formatMeso,
  formatProbability,
  metric,
  metricGrid,
  note,
  renderWithFocus,
  resetAction,
  resultCard as createResultCard,
  resultHero,
  resultLine,
  searchableSelect,
} from "../shared/calculator-ui.js";
import { renderToolNav } from "../shared/shell.js";
import { chip, field, numberInput, switchButton, toggleChip } from "../shared/ui.js";
import { formatHonorAmount } from "../shared/korean-large-number.js";
import { DEFAULT_ABILITY_HONOR_PRICE_MAN, fetchPublishedAbilityHonorPrice, PUBLISHED_PRICE_UPDATE_KEY } from "../shared/ability-price-defaults.js";

import { abilityPracticalGuide } from "../shared/ability-practical-guide.js";

const STORAGE_KEY = "maplestarforce:ability:v2";
const MAN_PER_EOK = 10_000;
const AVERAGE_NORMAL_RESETS_LABEL = "평균 일반 재설정";

const TARGET_CHANCE_DEFAULT = 80;
const TARGET_CHANCE_MIN = 0.01;
const TARGET_CHANCE_MAX = 99.99;
const LINE_NAMES = ["첫 번째 줄", "두 번째 줄", "세 번째 줄"];
const JOB_USAGE_BY_ID = new Map(ABILITY_JOB_PRESETS.map((job) => [job.id, job]));
const POPULAR_TYPES_BY_LINE = [
  [
    "boss-damage",
    "cooldown-skip",
    "passive-level",
    "buff-duration",
    "item-drop",
    "meso-drop",
    "abnormal-damage",
    "critical",
    "attack",
    "magic",
    "max-hp-percent",
    "attack-speed",
    "normal-damage",
  ],
  [
    "abnormal-damage",
    "boss-damage",
    "passive-level",
    "buff-duration",
    "critical",
    "cooldown-skip",
    "attack",
    "magic",
    "item-drop",
    "meso-drop",
    "max-hp-percent",
    "attack-speed",
    "normal-damage",
  ],
  [
    "abnormal-damage",
    "boss-damage",
    "passive-level",
    "buff-duration",
    "critical",
    "cooldown-skip",
    "attack",
    "magic",
    "item-drop",
    "meso-drop",
    "max-hp-percent",
    "attack-speed",
    "normal-damage",
  ],
];

const defaults = {
  method: "optimal",
  useAdvanced: false,
  useCirculator: false,
  normalCirculatorCount: 0,
  honorPriceMan: DEFAULT_ABILITY_HONOR_PRICE_MAN,
  honorPriceOverride: false,
  abyssPriceEok: 2.2,
  swapLower: true,
  halfHonor: false,
  targetChancePercent: TARGET_CHANCE_DEFAULT,
  targetChanceAverage: true,
  job: "",
  presetMode: "",
  targets: [
    { type: "", minimum: 0, grade: "legendary", locked: false },
    { type: "", minimum: 0, grade: "unique", locked: false },
    { type: "", minimum: 0, grade: "unique", locked: false },
  ],
};

function safeLoad() {
  try {
    const saved = JSON.parse(calculatorStorage.getItem(STORAGE_KEY));
    // Repair older saves that switched to normal while retaining legendary lower goals.
    const legendaryLower = Array.isArray(saved?.targets) &&
      saved.targets.slice(1, 3).some(t => t?.type && t.grade === "legendary");
    const useAdvanced = saved?.useAdvanced === true || (!isSharedResult() && legendaryLower);
    const normalCirculatorCount = normalizeCirculatorCount(saved?.normalCirculatorCount ??
      (normalizeCirculatorCount(saved?.blackCount) + normalizeCirculatorCount(saved?.chaosCount)));
    const legacyAbyssCount = normalizeCirculatorCount(saved?.advancedCirculatorCount ?? saved?.abyssCount);
    // Ordinary visits start in optimal strategy; shared links retain their chosen method.
    return saved && typeof saved === "object"
      ? { ...structuredClone(defaults), ...saved, method: isSharedResult() ? saved.method : defaults.method, useAdvanced,
        normalCirculatorCount,
        honorPriceOverride: saved.honorPriceOverride ??
          (saved.honorPriceMan != null && Number(saved.honorPriceMan) !== DEFAULT_ABILITY_HONOR_PRICE_MAN),
        useCirculator: typeof saved.useCirculator === "boolean" ? saved.useCirculator
          : useAdvanced ? legacyAbyssCount > 0 && saved.allowAbyss !== false
          : normalCirculatorCount > 0 && saved.allowBlackChaos !== false }
      : structuredClone(defaults);
  } catch {
    return structuredClone(defaults);
  }
}

function safeSave(value) {
  try {
    calculatorStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // 저장이 막힌 환경에서는 현재 탭에서만 유지한다.
  }
}

const state = safeLoad();
state.method = state.method === "chaos"
  ? "black"
  : ABILITY_RESET_METHODS[state.method] ? state.method : defaults.method;
state.useAdvanced = state.useAdvanced === true;
state.swapLower = state.swapLower !== false;
state.halfHonor = Boolean(state.halfHonor);
state.useCirculator = state.useCirculator !== false;
state.honorPriceMan = Number.isFinite(Number(state.honorPriceMan))
  ? Math.max(0, Number(state.honorPriceMan)) : defaults.honorPriceMan;
state.abyssPriceEok = Number.isFinite(Number(state.abyssPriceEok)) ? Math.max(0, Number(state.abyssPriceEok)) : defaults.abyssPriceEok;
state.job = JOB_USAGE_BY_ID.has(state.job) ? state.job : "";
state.presetMode = ["boss", "boss-legendary", "hunt"].includes(state.presetMode) ? state.presetMode : "";
state.targetChancePercent = normalizeTargetChance(state.targetChancePercent);
state.targetChanceAverage = state.targetChanceAverage !== false;
for (const key of ["bossHonorPriceMan", "miraclePrice", "blackPrice", "chaosPrice",
  "allowMiracle", "allowBlack", "allowChaos", "allowBlackChaos", "allowAbyss",
  "miracleCount", "blackCount", "chaosCount", "abyssCount", "advancedCirculatorCount",
  "routeChancePercent", "routeChanceAverage", "routeChanceDefaultVersion"]) {
  delete state[key];
}
state.targets = Array.from({ length: 3 }, (_, line) => {
  const target = Array.isArray(state.targets) ? state.targets[line] : null;
  const grade = line === 0
    ? "legendary"
    : target?.grade === "legendary" ? "legendary" : target?.grade === "epic" ? "epic" : "unique";
  const targetMethod = line > 0 && grade === "legendary" ? "advanced" : state.method;
  const type = targetOptionsFor(line, targetMethod, grade).some(
    (entry) => entry.id === target?.type,
  )
    ? target.type
    : "";
  const values = type ? targetValuesFor(type, line, targetMethod, grade) : [];
  const minimum = values.includes(Number(target?.minimum))
    ? Number(target.minimum)
    : values.at(-1) ?? 0;
  const normalized = {
    type,
    minimum,
    grade: inferTargetGrade(type, line, targetMethod, minimum, grade),
    locked: supportsLocks() && Boolean(type) && Boolean(target?.locked),
  };
  if (normalized.locked && target.acceptedValue != null) {
    if (lowerAbilityValues(normalized, line, state.useAdvanced).includes(target.acceptedValue)) {
      normalized.acceptedValue = target.acceptedValue;
    } else normalized.locked = false;
  }
  if (normalized.locked && target.keepCurrent === true && normalized.acceptedValue == null) normalized.keepCurrent = true;
  return normalized;
});
clearInactiveAcceptances();
safeSave(state);
let pendingPresetPlacement = "";
// A guide milestone is local to the displayed plan. Only achieved goals are saved.
let acquiredLine = null;
let singleExhausted = false;
let guideSession = null;
let beforeSkip = null;

renderToolNav(document.querySelector("#toolnav"), "ability");
const root = document.querySelector("#tool");
const OPTIMAL_STRATEGY_CACHE_LIMIT = 16;
const optimalStrategyCache = new Map();
let optimalStrategyWorker = null;
let optimalStrategyPendingKey = "";
let optimalStrategyErrorKey = "";
let optimalStrategyErrorMessage = "";
let optimalStrategyRequestId = 0;

function stopOptimalStrategyWorker() {
  optimalStrategyWorker?.terminate();
  optimalStrategyWorker = null;
  optimalStrategyPendingKey = "";
}

function cacheOptimalStrategy(key, result) {
  if (optimalStrategyCache.has(key)) optimalStrategyCache.delete(key);
  optimalStrategyCache.set(key, result);
  if (optimalStrategyCache.size > OPTIMAL_STRATEGY_CACHE_LIMIT) {
    optimalStrategyCache.delete(optimalStrategyCache.keys().next().value);
  }
}

function requestOptimalStrategy(options) {
  const key = JSON.stringify(options);
  const cached = optimalStrategyCache.get(key);
  if (cached) {
    cacheOptimalStrategy(key, cached);
    if (optimalStrategyPendingKey !== key) stopOptimalStrategyWorker();
    return { status: "ready", result: cached };
  }
  if (key === optimalStrategyErrorKey) {
    if (optimalStrategyPendingKey !== key) stopOptimalStrategyWorker();
    return { status: "error", message: optimalStrategyErrorMessage };
  }
  if (key === optimalStrategyPendingKey && optimalStrategyWorker) {
    return { status: "loading" };
  }

  stopOptimalStrategyWorker();
  const requestId = ++optimalStrategyRequestId;
  let worker;
  try {
    worker = new Worker(
      new URL("../workers/ability-optimal.worker.js", import.meta.url),
      { type: "module", name: "ability-optimal-strategy" },
    );
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  optimalStrategyWorker = worker;
  optimalStrategyPendingKey = key;
  optimalStrategyErrorKey = "";
  optimalStrategyErrorMessage = "";
  worker.onmessage = ({ data }) => {
    if (
      worker !== optimalStrategyWorker ||
      data?.requestId !== requestId ||
      data?.key !== key
    ) return;
    stopOptimalStrategyWorker();
    if (data.error) {
      optimalStrategyErrorKey = key;
      optimalStrategyErrorMessage = data.error;
    } else {
      cacheOptimalStrategy(key, data.result);
    }
    render();
  };
  worker.onerror = (event) => {
    if (worker !== optimalStrategyWorker) return;
    event.preventDefault();
    stopOptimalStrategyWorker();
    optimalStrategyErrorKey = key;
    optimalStrategyErrorMessage = event.message || "최적 전략을 계산하지 못했습니다.";
    render();
  };
  worker.postMessage({ requestId, key, options });
  return { status: "loading" };
}

function normalizeTargetChance(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return TARGET_CHANCE_DEFAULT;
  return Math.max(TARGET_CHANCE_MIN, Math.min(TARGET_CHANCE_MAX, numeric));
}

function normalizeCirculatorCount(value) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.min(9999, Math.max(0, Math.floor(count))) : 0;
}

function averageEquivalentTargetChancePercent(probability) {
  return Number(((calculateGeometricMeanChance(probability) ?? 0) * 100).toFixed(2));
}

function clearInactiveAcceptances() {
  for (const target of state.targets) if (!target.locked) {
    delete target.acceptedValue;
    delete target.keepCurrent;
  }
  if (!state.useAdvanced || !state.targets.some(t => t.acceptedValue != null)
      || !state.targets.some(t => t.type === state.acceptedFirstType && t.grade === "legendary")) {
    delete state.acceptedFirstType;
  }
}

function acceptValues(accepted, firstType) {
  beforeSkip = { targets: structuredClone(state.targets), firstType: state.acceptedFirstType,
    guideSession, acquiredLine, singleExhausted };
  for (const [line, value] of accepted) {
    const target = state.targets[line];
    target.locked = true;
    // Single-option routes track the type only, so don't invent a value.
    if (value == null) target.keepCurrent = true;
    else if (value < target.minimum) target.acceptedValue = value;
  }
  if (firstType && firstType !== state.targets[0].type) state.acceptedFirstType = firstType;
  guideSession = null;
  acquiredLine = null;
  singleExhausted = false;
  safeSave(state);
  render();
}

function undoAcceptance() {
  const previous = beforeSkip;
  beforeSkip = null;
  state.targets = previous.targets;
  if (previous.firstType) state.acceptedFirstType = previous.firstType;
  else delete state.acceptedFirstType;
  guideSession = previous.guideSession;
  acquiredLine = previous.acquiredLine;
  singleExhausted = previous.singleExhausted;
  safeSave(state);
  render();
}

function update(mutator) {
  acquiredLine = null;
  singleExhausted = false;
  guideSession = null;
  beforeSkip = null;
  mutator();
  clearInactiveAcceptances();
  safeSave(state);
  render();
}

function resetTargets() {
  pendingPresetPlacement = "";
  state.targets = structuredClone(defaults.targets);
  state.swapLower = true;
  state.presetMode = "";
}

function valueOnlyMethod(method = state.method) {
  return Boolean(ABILITY_RESET_METHODS[method]?.valueOnly);
}

function probabilityMethod(method = state.method) {
  return method === "optimal" ? (state.useAdvanced ? "advanced" : "honor") : method;
}

function supportsLocks() {
  return Boolean(ABILITY_RESET_METHODS[probabilityMethod()]?.locks);
}

function hasLocks() {
  return state.targets.some(target => target.locked);
}

function lowerLegendaryMethod(method = state.method) {
  return Boolean(ABILITY_RESET_METHODS[probabilityMethod(method)]?.lowerLegendary);
}

function targetOptionsFor(line, method = state.method, grade = null) {
  method = probabilityMethod(method);
  if ((!valueOnlyMethod(method) && !lowerLegendaryMethod(method)) || Number(line) === 0) {
    return getAbilityTargetOptions(line, method, grade);
  }
  const byId = new Map();
  for (const currentGrade of lowerLegendaryMethod(method) ? ["legendary", "unique", "epic"] : ["unique", "epic"]) {
    for (const option of getAbilityTargetOptions(line, method, currentGrade)) {
      byId.set(option.id, option);
    }
  }
  return [...byId.values()];
}

function targetValuesFor(type, line, method = state.method, grade = null) {
  method = probabilityMethod(method);
  if ((!valueOnlyMethod(method) && !lowerLegendaryMethod(method)) || Number(line) === 0) {
    return getAbilityTargetValues(type, line, method, grade);
  }
  return [...new Set([
    ...(lowerLegendaryMethod(method) ? getAbilityTargetValues(type, line, method, "legendary") : []),
    ...getAbilityTargetValues(type, line, method, "epic"),
    ...getAbilityTargetValues(type, line, method, "unique"),
  ])].sort((left, right) => left - right);
}

function inferTargetGrade(type, line, method, minimum, fallback = "unique") {
  method = probabilityMethod(method);
  if (Number(line) === 0) return "legendary";
  if (lowerLegendaryMethod(method)) {
    const grades = ["legendary", "unique", "epic"];
    if (grades.includes(fallback) && getAbilityTargetValues(type, line, method, fallback).includes(Number(minimum))) return fallback;
    return grades.find((grade) => getAbilityTargetValues(type, line, method, grade).includes(Number(minimum))) ?? "legendary";
  }
  if (method === "honor") return honorTargetGrade(type, line, minimum, fallback);
  if (!valueOnlyMethod(method) || !type) return fallback === "epic" ? "epic" : "unique";
  const uniqueValues = getAbilityTargetValues(type, line, method, "unique");
  return uniqueValues.includes(Number(minimum)) ? "unique" : "epic";
}

function targetValueOptions(type, line, values, optionInfo) {
  if (lowerLegendaryMethod() && Number(line) > 0) {
    return ["legendary", "unique", "epic"].flatMap((grade) =>
      [...getAbilityTargetValues(type, line, probabilityMethod(), grade)].sort((a, b) => b - a).map((value) => ({
        value: `${grade}:${value}`, label: `${value}${optionInfo?.unit ?? ""} 이상`,
        group: ABILITY_GRADES[grade].label, groupTone: grade,
      })),
    );
  }
  const gradeOrder = Number(line) === 0 ? ["legendary"] : probabilityMethod() === "advanced" ? ["legendary", "unique", "epic"] : ["unique", "epic"];
  const availableByGrade = new Map(gradeOrder.map((grade) => [
    grade,
    new Set(getAbilityTargetValues(type, line, probabilityMethod() === "advanced" ? "advanced" : "black", grade).map(Number)),
  ]));
  const groups = new Map();

  [...values].sort((left, right) => right - left).forEach((value) => {
    const grades = gradeOrder.filter((grade) => availableByGrade.get(grade)?.has(Number(value)));
    const groupKey = grades.join("-") || "other";
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        label: grades.map((grade) => ABILITY_GRADES[grade]?.label).filter(Boolean).join(" · "),
        tone: grades.length === 1 ? grades[0] : "mixed",
        options: [],
      });
    }
    const valueLabel = optionInfo?.unit === "단계"
      ? `${value}단계 이상`
      : `${value}${optionInfo?.unit ?? ""} 이상`;
    groups.get(groupKey).options.push({ value, label: valueLabel });
  });

  return [...groups.values()].flatMap((group) => group.options.map((option) => ({
    ...option,
    group: group.label,
    groupTone: group.tone,
  })));
}

function sortedTargetOptions(line, grade) {
  const popular = POPULAR_TYPES_BY_LINE[line];
  const priority = new Map(popular.map((type, index) => [type, index]));
  return [...targetOptionsFor(line, state.method, grade)].sort((a, b) => {
    const aRank = priority.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bRank = priority.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (aRank !== bRank) return aRank - bRank;
    return a.label.localeCompare(b.label, "ko-KR");
  });
}

function toggleTargetLock(line) {
  if (!supportsLocks() || !state.targets[line]?.type) return;
  update(() => {
    state.presetMode = "";
    pendingPresetPlacement = "";
    state.targets[line].locked = !state.targets[line].locked;
  });
}

function targetRow(line) {
  const target = state.targets[line];
  const isValueOnly = valueOnlyMethod();
  const selectedElsewhere = new Set(
    state.targets
      .filter((_, index) => index !== line)
      .map((entry) => entry.type)
      .filter(Boolean),
  );
  const typeOptions = [
    { value: "", label: "선택 안 함" },
    ...sortedTargetOptions(line, target.grade).map((entry) => ({
      value: entry.id,
      label: entry.label,
      disabled: selectedElsewhere.has(entry.id),
    })),
  ];
  // An advanced toggle changes available methods, never the user's targets.
  if (target.type && !typeOptions.some((option) => option.value === target.type)) {
    typeOptions.push({ value: target.type, label: getAbilityOption(target.type)?.label ?? target.type, disabled: true });
  }
  const type = searchableSelect(typeOptions, target.type, (next) => {
    update(() => {
      state.presetMode = "";
      const values = next
        ? targetValuesFor(next, line, state.method, target.grade)
        : [];
      const minimum = values.at(-1) ?? 0;
      state.targets[line] = {
        type: next,
        minimum,
        grade: inferTargetGrade(next, line, state.method, minimum, target.grade),
        locked: false,
      };
    });
  }, {
    key: `ability-type-${line}`,
    anchorValue: "",
    ariaLabel: `${LINE_NAMES[line]} 목표 옵션`,
    className: "ability-target-type",
    matchInOrder: true,
    wrapLabel: true,
    clearable: true,
  });

  const values = target.type
    ? targetValuesFor(target.type, line, state.method, target.grade)
    : [];
  const optionInfo = getAbilityOption(target.type);
  const valueOptions = targetValueOptions(target.type, line, values, optionInfo);
  const selectedValue = lowerLegendaryMethod() && line > 0 ? `${target.grade}:${target.minimum}` : target.minimum;
  if (target.type && !valueOptions.some((option) => String(option.value) === String(selectedValue))) {
    valueOptions.unshift({ value: selectedValue, label: `${target.minimum}${optionInfo?.unit ?? ""} 이상`,
      group: ABILITY_GRADES[target.grade].label, groupTone: target.grade, disabled: true });
  }
  const minimum = searchableSelect(
    valueOptions,
    selectedValue,
    (next) => update(() => {
      state.presetMode = "";
      const [selectedGrade, selectedValue] = String(next).includes(":") ? String(next).split(":") : [target.grade, next];
      state.targets[line].locked = false;
      state.targets[line].minimum = Number(selectedValue);
      state.targets[line].grade = inferTargetGrade(
        target.type,
        line,
        state.method,
        Number(selectedValue),
        selectedGrade,
      );
    }),
    {
      key: `ability-minimum-${line}`,
      ariaLabel: `${LINE_NAMES[line]} 목표 수치`,
      disabled: !target.type,
      className: "ability-target-minimum",
    },
  );

  const lock = toggleChip(
    "잠금",
    target.locked,
    () => toggleTargetLock(line),
    !supportsLocks() || !target.type,
    { key: `ability-lock-${line}` },
  );
  lock.classList.add("ability-lock");
  lock.title = target.acceptedValue != null
    ? `${target.acceptedValue}${optionInfo?.unit ?? ""} 유지 · 잠금 해제`
    : target.keepCurrent ? "현재 수치 유지 · 잠금 해제"
    : target.locked ? "잠금 해제" : "이미 달성한 줄을 잠그고 남은 비용 계산";
  lock.setAttribute("aria-label", `${LINE_NAMES[line]} 옵션 잠금`);

  const item = element("div", "ability-target-row");
  item.dataset.mode = isValueOnly ? "value" : "full";
  const label = element("strong", "ability-target-row__label", LINE_NAMES[line]);
  if (isValueOnly) {
    item.append(label, type, minimum);
  } else {
    item.append(label, type, minimum, lock);
  }

  return item;
}

let customJobs = {};
let settingsRequest = 0;
async function refreshJobSettings() {
  const request = ++settingsRequest;
  const jobs = await publishedSettings("ability", entries => Object.fromEntries(
    Object.entries(entries).filter(([id]) => JOB_USAGE_BY_ID.has(id)).map(([id, data]) => [id, validatedJob(data)]),
  ));
  if (request === settingsRequest) customJobs = jobs;
}

function applyJobPreset(mode) {
  const job = JOB_USAGE_BY_ID.get(state.job);
  if (!job || !["boss", "boss-legendary", "hunt"].includes(mode)) return;
  state.presetMode = mode;
  state.swapLower = !valueOnlyMethod();
  pendingPresetPlacement = "";
  const presets = customJobs[job.id] ?? originalJob(job.id);
  if (mode === "boss-legendary" || (mode === "boss" && state.method === "advanced")) {
    state.targets = presets.advanced.map(target => ({ ...target, grade: "legendary", locked: false }));
    if (state.method === "optimal" && state.useAdvanced) pendingPresetPlacement = JSON.stringify(state.targets);
    return;
  }
  state.targets = presets[mode].map(({ type, minimum: configured }, line) => {
    const grade = line === 0 ? "legendary" : "unique";
    const available = targetOptionsFor(line, state.method, grade);
    const selectedType = available.some((entry) => entry.id === type) ? type : "";
    const values = selectedType
      ? getAbilityTargetValues(selectedType, line, "honor", grade)
      : [];
    const minimum = values.includes(configured) ? configured : values.at(-1) ?? 0;
    return {
      type: selectedType,
      minimum,
      grade: inferTargetGrade(selectedType, line, state.method, minimum, grade),
      locked: false,
    };
  });
}

function jobPresetPanel() {
  const bossMode = state.method === "optimal" && state.useAdvanced ? "boss-legendary" : "boss";
  const jobSelect = searchableSelect(
    [
      { value: "", label: "직업 선택" },
      ...ABILITY_JOB_PRESETS.map((job) => ({ value: job.id, label: job.name })),
    ],
    state.job,
    (next) => update(() => {
      state.job = next;
      if (state.presetMode && next) applyJobPreset(state.presetMode === "hunt" ? "hunt" : bossMode);
    }),
    {
      key: "ability-job",
      ariaLabel: "직업 선택",
      className: "ability-job-select",
      matchInitials: true,
      matchInOrder: true,
      placeholder: "직업명·초성 검색",
    },
  );

  const modeButtons = [[bossMode, "보스용 적용"], ["hunt", "사냥용 적용"]].map(([mode, label]) => {
    const button = chip(label, state.presetMode === mode, () => update(() => applyJobPreset(mode)), !state.job);
    button.dataset.key = `ability-preset-${mode}`;
    if (mode === "boss-legendary") {
      button.dataset.presetTone = "legendary";
      button.title = "레전드리 · 레전드리 · 레전드리";
    }
    return button;
  });
  const controls = element("div", "ability-job-preset__controls");
  controls.append(jobSelect, ...modeButtons);

  const panel = element("section", "ability-job-preset");
  panel.append(controls);
  return panel;
}

function normalizeMethodTargets() {
  const method = probabilityMethod();
  pendingPresetPlacement = "";
  state.presetMode = "";
  state.targets.forEach((target, line) => {
    if (!supportsLocks() ||
        (method !== "advanced" && line > 0 && target.grade === "legendary")) target.locked = false;
    target.grade = line === 0 ? "legendary"
      : lowerLegendaryMethod(method) && target.grade === "legendary"
        ? "legendary" : target.grade === "epic" ? "epic" : "unique";
    if (!target.type) return;
    const available = targetOptionsFor(line, method, target.grade);
    const values = available.some((entry) => entry.id === target.type)
      ? targetValuesFor(target.type, line, method, target.grade) : [];
    if (!values.length) {
      Object.assign(target, { type: "", minimum: 0, locked: false });
    } else if (!values.includes(Number(target.minimum))) {
      target.minimum = values.at(-1);
    }
    target.grade = inferTargetGrade(target.type, line, method, target.minimum, target.grade);
  });
}

function setupCard() {
  const isOptimal = state.method === "optimal";
  const family = ["advanced", "abyss"].includes(probabilityMethod()) ? "advanced" : "honor";
  function selectMethod(method, resetFamily) {
    if (state.method === method && family === resetFamily) return;
    update(() => {
      state.method = method;
      state.useAdvanced = resetFamily === "advanced";
      normalizeMethodTargets();
    });
  }

  const methods = chipRow(...["honor", "advanced"].map((id) =>
    chip(ABILITY_RESET_METHODS[id].label, family === id, () => selectMethod(isOptimal ? "optimal" : id, id), false, {
      key: `ability-method-${id}`,
    })));
  methods.setAttribute("role", "group");
  methods.setAttribute("aria-label", "재설정 방식");

  const useOptimal = switchButton("최적 전략", isOptimal, () => selectMethod(isOptimal ? family : "optimal", family),
    { key: "ability-use-optimal" });
  const circulatorMethod = family === "honor" ? "black" : "abyss";
  const locked = hasLocks();
  const circulatorEnabled = isOptimal ? state.useCirculator : !locked && state.method === circulatorMethod;
  const useCirculator = switchButton("서큘레이터 사용", circulatorEnabled, () => {
    if (isOptimal) update(() => { state.useCirculator = !state.useCirculator; });
    else selectMethod(state.method === circulatorMethod ? family : circulatorMethod, family);
  }, { key: "ability-use-circulator", disabled: !isOptimal && locked });
  if (!isOptimal && locked) useCirculator.title = "잠금을 모두 해제하면 서큘레이터를 사용할 수 있습니다.";
  const options = element("div", isOptimal ? "ability-strategy-options" : "ability-reset-options");
  const toggleRow = chipRow(useOptimal, useCirculator);
  toggleRow.classList.add("ability-reset-toggles");
  options.append(toggleRow);

  if (isOptimal) {
    const inputs = element("div", "ability-strategy-prices");
    const honorPrice = numberInput(state.honorPriceMan, (next) => update(() => {
      state.honorPriceMan = Number.isFinite(Number(next)) ? Math.max(0, Number(next)) : defaults.honorPriceMan;
      state.honorPriceOverride = true;
    }), { min: 0, step: 1, inputMode: "decimal" });
    honorPrice.dataset.key = "ability-honor-price";
    honorPrice.title = "명성치 5,000당 가격";
    inputs.append(field("명훈 가격 (만 메소)", honorPrice));

    if (circulatorEnabled && !state.useAdvanced) {
      const count = numberInput(state.normalCirculatorCount, (value) => update(() => {
        state.normalCirculatorCount = normalizeCirculatorCount(value);
      }), { min: 0, max: 9999, step: 1, inputMode: "numeric" });
      count.dataset.key = "ability-circulator-count";
      inputs.append(field("서큘 보유량", count));
    }

    if (state.useAdvanced && circulatorEnabled) {
      const priceMan = Number((state.abyssPriceEok * MAN_PER_EOK).toFixed(4));
      const abyssPrice = numberInput(priceMan, (next) => update(() => {
        state.abyssPriceEok = Number.isFinite(next) ? Math.max(0, next) / MAN_PER_EOK : defaults.abyssPriceEok;
      }), { min: 0, step: 1, inputMode: "decimal" });
      abyssPrice.dataset.key = "ability-abyss-price";
      abyssPrice.title = "심서큘 1개당 가격";
      inputs.append(field("심서큘 가격 (만 메소)", abyssPrice, "ability-strategy-abyss-price"));
    }
    options.append(inputs);
  }
  const resetStrategy = isOptimal ? resetAction("초기화", () => update(() => {
    for (const key of ["useCirculator", "normalCirculatorCount", "honorPriceMan", "honorPriceOverride", "abyssPriceEok"]) {
      state[key] = defaults[key];
    }
    pendingPresetPlacement = "";
  }), { key: "reset-ability-strategy", title: "최적 전략 설정만 기본값으로 되돌립니다. 목표 옵션은 유지합니다." }) : null;
  const section = cardWithHead(
    "재설정 방식",
    resetStrategy,
    methods,
    options,
  );
  section.classList.add("ability-setup-card");
  return section;
}

function targetsCard() {
  const reset = resetAction("목표 초기화", () => update(resetTargets));
  const lowerLocked = state.targets.slice(1).some((target) => target.locked);
  const order = switchButton(
    "2·3번째 줄 순서 무관",
    state.swapLower && !lowerLocked && !valueOnlyMethod(),
    () => update(() => { state.swapLower = !state.swapLower; }),
    { key: "ability-swap-lower", disabled: lowerLocked || valueOnlyMethod() },
  );
  const halfHonor = switchButton(
    "어빌 반값 선데이",
    state.halfHonor,
    () => update(() => { state.halfHonor = !state.halfHonor; }),
    { key: "ability-half-honor", disabled: !["honor", "advanced", "optimal"].includes(state.method) },
  );
  const targetSwitches = chipRow(order, halfHonor);
  targetSwitches.classList.add("ability-order");
  const controls = element("div", "ability-target-list");
  controls.append(...[0, 1, 2].map(targetRow));
  const section = cardWithHead(
    "목표 옵션",
    reset,
    jobPresetPanel(),
    controls,
    targetSwitches,
  );
  section.classList.add("ability-target-card");
  return section;
}

function formatHonor(value) {
  return formatHonorAmount(value);
}

function formatCirculatorCount(value) {
  if (!Number.isFinite(value)) return "도달 불가";
  return `${value.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}개`;
}

function formatResource(value) {
  if (["honor", "advanced"].includes(state.method)) return `${formatHonor(value)} 명성치`;
  if (!Number.isFinite(value)) return "도달 불가";
  return `${value.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}개`;
}

function formatOdds(probability) {
  if (!Number.isFinite(probability) || probability <= 0) return "1 / ∞ · 0%";
  const odds = (1 / probability).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
  return `1 / ${odds} · ${formatProbability(probability, 8)}`;
}

function abyssResultGuide(guide) {
  const itemName = guide.itemMethod === "black" ? "블서큘" : "심서큘";
  const details = element("section", "ability-abyss-guide");
  if (guide.compact) details.classList.add("ability-abyss-guide--compact");
  details.append(element("h4", "ability-abyss-guide__title", guide.compact ? "사용 결과 비교" : `${itemName} 결과 선택 도우미`));
  const lineValues = [0, 1, 2].map((line) => [...new Set(guide.states.map((entry) => entry.values[line]))].sort((a, b) => b - a));
  const oldValues = [0, 1, 2].map((line) => {
    const value = guide.initialValues?.[line];
    return Number.isFinite(value) && lineValues[line].includes(value) ? value : lineValues[line].length === 1 ? lineValues[line][0] : null;
  });
  const newValues = lineValues.map((values) => values.length === 1 ? values[0] : null);
  let remaining = guide.unlimited ? 0 : guide.maximumUses - 1;
  const result = element("p", "ability-strategy-lock-note", oldValues.every(Number.isFinite)
    ? "새 결과의 수치를 선택하세요." : "기존 결과와 새 결과의 수치를 선택하세요.");
  const reason = element("div", "ability-abyss-guide__reason");
  const costs = element("dl", "ability-abyss-guide__costs");
  const costLabel = element("dt");
  costLabel.append(element("span", "", "목표 완성까지"), element("span", "", "남은 평균 비용"));
  const costCells = ["기존", "새 결과"].map((label, i) => {
    const cell = element("dd", "", "—");
    cell.dataset.guideCost = i ? "new" : "old";
    cell.setAttribute("aria-label", `${label}의 목표 완성까지 남은 평균 비용`);
    return cell;
  });
  costs.append(costLabel, ...costCells);
  const showCosts = Boolean(guide.unlimited && guide.stateValues);
  const costFor = (values) => {
    const index = guide.states.findIndex((s) => s.values.every((v, i) => v === values[i]));
    const vector = guide.stateValues?.[index];
    return vector ? vector[0] * state.honorPriceMan * 10000 / 5000 + vector[1] + vector[7] * state.abyssPriceEok * 100000000 : NaN;
  };
  const actions = element("div", "ability-abyss-guide__actions");
  const isValid = (values) => guide.states.some((entry) => entry.values.every((v, i) => v === values[i]));
  const buttons = [];
  for (const [key, label, values] of [["old", "기존 결과 유지", oldValues], ["new", "새 결과 적용", newValues]]) {
    const button = chip(label, false, () => {
      if (isValid(values)) guide.onContinue([...values], remaining);
    }, !isValid(values));
    button.removeAttribute("aria-pressed");
    button.dataset.guideChoice = key;
    buttons.push({ button, values });
    actions.append(button);
  }
  result.setAttribute("aria-live", "polite");
  function paint() {
    reason.replaceChildren();
    buttons.forEach(({ button, values }) => { button.disabled = !isValid(values); });
    const oldCost = costFor(oldValues), newCost = costFor(newValues);
    if (showCosts) [oldCost, newCost].forEach((value, i) => { costCells[i].textContent = Number.isFinite(value) ? formatMeso(value) : "—"; });
    if ([...oldValues, ...newValues].some((value) => value === null)) {
      result.textContent = oldValues.every(Number.isFinite) ? "새 결과의 수치를 선택하세요." : "기존 결과와 새 결과의 수치를 선택하세요.";
      delete result.dataset.apply;
      return;
    }
    const choice = chooseAbilityAbyssResult(guide, oldValues, newValues, remaining);
    if (!choice) return;
    result.textContent = choice.apply ? "새 결과를 적용하세요." : "기존 결과를 유지하세요.";
    result.dataset.apply = String(choice.apply);
    if (showCosts) {
      if (Number.isFinite(oldCost) && Number.isFinite(newCost)) {
        const improved = newValues.every((v, i) => v >= oldValues[i]) && newValues.some((v, i) => v > oldValues[i]);
        const worsened = oldValues.every((v, i) => v >= newValues[i]) && oldValues.some((v, i) => v > newValues[i]);
        if (guide.valuePreference && choice.apply && improved) {
          reason.append(element("p", "", "다른 수치가 떨어지지 않고 옵션이 좋아졌으므로 새 결과를 적용하세요."));
          if (newCost - oldCost >= 1) reason.append(element("small", "", `수치 개선을 우선하면 남은 평균 비용이 ${formatMeso(newCost - oldCost)} 늘어납니다.`));
        } else if (guide.valuePreference && !choice.apply && worsened) {
          reason.append(element("p", "", "현재 수치가 더 좋으므로 기존 결과를 유지하세요."));
        } else if (!choice.apply && Math.abs(oldCost - newCost) < 1) {
          reason.append(element("p", "", "남은 평균 비용이 같아 기존 결과를 유지합니다."));
        }
      }
    }
  }
  const count = numberInput(remaining, (value) => {
    remaining = Math.max(0, Math.min(guide.maximumUses - 1, Math.floor(Number(value) || 0)));
    count.value = remaining;
    paint();
  }, { min: 0, max: guide.maximumUses - 1, inputMode: "numeric" });
  count.dataset.key = "abyss-guide-remaining";
  if (!guide.unlimited) details.append(field(guide.compact ? `사용 후 남은 ${itemName}` : `이번 사용 후 남은 ${itemName}`, count));
  if (guide.compact) {
    const headings = element("div", "ability-abyss-guide__columns");
    ["옵션", "기존", "새 결과"].forEach((label) => headings.append(element("span", "", label)));
    details.append(headings);
  }
  (guide.displayOrder ?? [0, 1, 2]).forEach(line => {
    const target = guide.targets[line];
    const row = element("div", "ability-abyss-guide__line");
    const label = element("strong", "", guide.shortLabels?.[line] ?? guide.labels[line]);
    label.title = guide.labels[line];
    row.append(label);
    const values = lineValues[line];
    const unit = getAbilityOption(target.type).unit ?? "";
    const fields = element("div", "ability-abyss-guide__values");
    for (const [name, label, selected] of [["old", "기존 결과", oldValues], ["new", "새 결과", newValues]]) {
      if (guide.displayOrder && name === "old") {
        row.append(element("span", "", `${selected[line]}${unit}`));
        continue;
      }
      const control = searchableSelect(values.map((value) => ({ value: String(value), label: `${value}${unit}` })), selected[line] === null ? "" : String(selected[line]), (value) => {
        selected[line] = Number(value);
        paint();
      }, { key: `abyss-guide-${name}-${line}`, ariaLabel: `${guide.labels[line]} ${label}`, placeholder: guide.compact ? "선택" : "수치 선택" });
      if (guide.compact) row.append(control);
      else fields.append(field(label, control));
    }
    if (!guide.compact) row.append(fields);
    details.append(row);
  });
  if (showCosts) details.append(costs);
  details.append(result, reason, actions);
  paint();
  return details;
}

function optimalReachChanceControl(reach, expectedCost) {
  if (!reach) return null;
  const averageChance = () => Number((reach.averageChance * 100).toFixed(2));
  const comparison = createReachComparison([
    { label: "비용", average: formatMeso(expectedCost), highlight: true },
  ]);
  return createReachChanceControl({
    id: "ability-optimal-target-chance-range",
    className: "ability-reach-control",
    rangeKey: "ability-optimal-target-chance-range",
    numberKey: "ability-optimal-target-chance-number",
    value: state.targetChancePercent,
    min: TARGET_CHANCE_MIN,
    max: TARGET_CHANCE_MAX,
    average: state.targetChanceAverage,
    averageValue: averageChance,
    resetTitle: "추천 전략의 평균 비용 기준으로 봅니다.",
    comparison: comparison.node,
    normalize: normalizeTargetChance,
    onChange: (value, { average }) => {
      state.targetChanceAverage = average;
      if (average) comparison.update(null);
      else {
        state.targetChancePercent = value;
        comparison.update(value, formatMeso(abilityRouteCostForChance(reach, value / 100)));
      }
    },
    onCommit: () => safeSave(state),
  });
}

function optimalResultCard() {
  const useCirculator = state.useCirculator;
  const finishing = singleExhausted ? { targets: state.targets, kept: 0 } : guideSession?.finishing;
  const satisfied = state.targets.some(t => t.acceptedValue != null || t.keepCurrent);
  const unlimitedAbyss = state.useAdvanced && useCirculator && !finishing;
  const request = requestOptimalStrategy({
    useAdvanced: state.useAdvanced,
    comparePlacements: state.useAdvanced && !finishing && !satisfied,
    flexiblePlacement: state.useAdvanced && !finishing && !satisfied,
    unlimitedCirculators: unlimitedAbyss,
    compareAcquisition: unlimitedAbyss,
    includePractical: !unlimitedAbyss,
    targets: finishing ? finishing.targets.map((target, i) => ({ ...target, locked: Boolean(finishing.kept & (1 << i)) })) : remainingAbilityTargets(state),
    swapLower: state.swapLower,
    halfHonor: state.halfHonor,
    honorPricePer5000: state.honorPriceMan * 10000,
    abyssPrice: state.abyssPriceEok * 100000000,
    allowMiracle: false,
    allowBlack: false,
    allowChaos: useCirculator && !state.useAdvanced && !finishing,
    allowAbyss: unlimitedAbyss,
    chaosCount: useCirculator && !state.useAdvanced && !finishing ? state.normalCirculatorCount : 0,
  });
  const section = createResultCard("기댓값");
  section.classList.add("ability-result-card", "ability-strategy-result");
  const board = (result, stage) => abilityLockBoard({
    title: "추천 진행 순서", state, result, stage, onToggle: toggleTargetLock, acquiredLine,
    onAccept: acceptValues, onUndoAccept: beforeSkip ? undoAcceptance : null,
    singleExhausted,
    onAcquire(line, exhausted = false) {
      singleExhausted = exhausted;
      acquiredLine = line;
      render();
    },
    job: JOB_USAGE_BY_ID.get(state.job)?.name,
  });
  if (request.status === "loading") {
    const loading = element("div", "result-empty", "최적 전략을 계산하는 중…");
    section.append(loading);
    const previous = root.querySelector(".ability-lock-board");
    if (previous && state.targets.some((target) => target.type)) {
      // Keep the lock controls available and in place while the worker recomputes.
      const first = previous.parentElement.firstElementChild;
      loading.style.minHeight = Math.max(0, previous.offsetTop - first.offsetTop - 14) + "px";
      if (guideSession) appendGuide(null);
      else section.append(board(null));
    }
    return section;
  }
  if (request.status === "error") {
    section.append(element("div", "result-empty", request.message));
    return section;
  }
  const detailedResult = request.result;
  const result = recommendedAbilityStrategy(detailedResult, state.useAdvanced);
  if (pendingPresetPlacement && state.useAdvanced && state.presetMode === "boss-legendary" &&
      pendingPresetPlacement === JSON.stringify(state.targets)) {
    pendingPresetPlacement = "";
    if (result.placementRecommendation) {
      state.targets = result.placementRecommendation.recommendedTargets.map((target) => ({ ...target, locked: false }));
      safeSave(state);
      queueMicrotask(render);
      section.append(element("div", "result-empty", "추천 배치를 적용하는 중…"));
      return section;
    }
  }
  if (result.error) {
    section.append(element("div", "result-empty", result.error));
    return section;
  }

  // The selected route already accounts for inventory and any completed lines.
  const usage = useCirculator ? [metric(
    state.useAdvanced ? "평균 심서큘 사용량" : "평균 서큘레이터 사용량",
    formatCirculatorCount(result.expectedCirculators[state.useAdvanced ? "abyss" : "chaos"] ?? 0),
  )] : [];
  if (result.complete) {
    section.append(resultHero(satisfied ? "진행 완료" : "목표 달성", formatMeso(0)),
      metricGrid(metric("평균 명성치", "0 명성치"), metric("재설정 횟수", "0회"), ...usage));
    if (guideSession) appendGuide(result);
    else section.append(board(result));
    return section;
  }
  const reachControl = optimalReachChanceControl(detailedResult.goalReach, result.expectedTotalMeso);
  section.append(reachControl ?? resultHero(
    result.placementRecommendation ? "추천 배치 평균 비용" : "추천 전략 평균 비용",
    formatMeso(result.expectedTotalMeso),
  ));
  if (result.advancedUnnecessary) section.append(note("이 목표는 일반 재설정으로 진행할 때 평균 총비용이 더 낮습니다."));
  const metrics = [metric("평균 명성치", `${formatHonor(result.expectedHonor)} 명성치`)];
  const expectedNormalResets = result.expectedNormalResets ?? result.expectedHonorResets;
  if (!state.useAdvanced || expectedNormalResets > 0) {
    metrics.push(metric(AVERAGE_NORMAL_RESETS_LABEL, formatAttempts(expectedNormalResets)));
  }
  if (result.expectedAbyssMeso > 0) metrics.push(metric("심서큘 가치 합계", formatMeso(result.expectedAbyssMeso)));
  if (state.useAdvanced) metrics.push(
    metric("평균 고급 재설정", formatAttempts(result.expectedAdvancedResets)),
    metric("재설정 메소", formatMeso(result.expectedMeso)),
  );
  section.append(metricGrid(...metrics, ...usage));
  if (useCirculator && hasLocks()) {
    section.append(note("잠근 줄의 수치를 유지하기 위해 서큘레이터를 사용하지 않습니다."));
  }
  if (result.objective !== "meso" && result.honorSaved > 0.5) {
    section.append(resultLine(
      state.useAdvanced
        ? result.placementRecommendation ? "추천 배치에서 고급 재설정만 사용할 때보다" : "고급 재설정만 사용할 때보다"
        : "명성치만 사용할 때보다",
      `${formatHonor(result.honorSaved)} 명성치 절약`,
      true,
    ));
  }

  // Keep the original guide across recalculations of confirmed goal locks.
  // Rebuilding the strategy from those locks alone loses the preceding stages.
  function appendGuide(estimate) {
    const { guide, progress } = guideSession;
    let current;
    abilityPracticalGuide(guide, abyssResultGuide, progress, stage => {
      const phaseChanged = finishing?.targets !== stage.finishing?.targets || finishing?.kept !== stage.finishing?.kept;
      if (current && (phaseChanged || state.targets.some((t, i) => t.locked !== Boolean(stage.savedLocks & (1 << i))))) {
        guideSession.finishing = stage.finishing;
        state.targets.forEach((t, i) => { t.locked = Boolean(stage.savedLocks & (1 << i)); });
        safeSave(state);
        render();
        return;
      }
      const replacement = board(estimate, stage);
      if (current) {
        const focus = current.contains(document.activeElement) ? document.activeElement.dataset.key : null;
        replacement.querySelector(".ability-order-summary").open = current.querySelector(".ability-order-summary").open;
        current.replaceWith(replacement);
        if (focus) {
          const same = replacement.querySelector(`[data-key="${focus}"]:not(:disabled)`);
          const target = same && !same.closest("[hidden]") ? same :
            replacement.querySelector('[data-key="ability-board-next"], [data-priority="true"]:not(:disabled)');
          if (target?.focusAfterRender) target.focusAfterRender({ preventScroll: true });
          else target?.focus({ preventScroll: true });
        }
      }
      current = replacement;
    });
    section.append(current);
  }

  const guide = result.steps[0]?.economicGuide;
  if (!singleExhausted && !guideSession && (guide?.practical || guide?.reference)) guideSession = { guide, progress: {} };
  if (guideSession) appendGuide(result);
  else section.append(board(result));
  if (unlimitedAbyss && !hasLocks()) {
    section.append(note("명성치 환산 비용·재설정 메소·평균 사용한 심서큘의 가치를 합산합니다."));
  }
  return section;
}

function abilityReachChanceControl(result) {
  const averageChance = () => result.complete ? 100 : state.method === "abyss"
    ? Number((calculateAbilityAbyssChanceWithin(result, result.expectedResets) * 100).toFixed(2))
    : averageEquivalentTargetChancePercent(result.probability);
  const advanced = state.method === "advanced";
  const resourceLabel = ["honor", "advanced"].includes(state.method) ? "명성치" : "서큘레이터";
  const comparison = createReachComparison([
    { label: state.method === "honor" ? "일반 재설정 횟수" : "재설정 횟수", average: formatAttempts(result.expectedResets) },
    { label: resourceLabel, average: formatResource(result.expectedResource) },
    ...(advanced ? [{ label: "비용", average: formatMeso(result.expectedMeso ?? 0), highlight: true }] : []),
  ]);

  return createReachChanceControl({
    id: "ability-target-chance-range",
    className: "ability-reach-control",
    rangeKey: "ability-target-chance-range",
    numberKey: "ability-target-chance-number",
    value: state.targetChancePercent,
    min: TARGET_CHANCE_MIN,
    max: TARGET_CHANCE_MAX,
    average: state.targetChanceAverage,
    averageValue: averageChance,
    resetTitle: "평균 재설정 횟수 기준으로 봅니다.",
    comparison: comparison.node,
    normalize: normalizeTargetChance,
    onChange: (value, { average }) => {
      state.targetChanceAverage = average;
      if (average) {
        comparison.update(null);
        return;
      }
      state.targetChancePercent = value;
      const chance = value / 100;
      const attempts = result.complete ? 0
        : state.method === "abyss" ? calculateAbilityAbyssAttemptsForChance(result, chance)
          : calculateAbilityAttemptsForChance(result.probability, chance);
      comparison.update(
        value,
        formatAttempts(attempts),
        formatResource(attempts * result.resourcePerReset),
        advanced ? formatMeso(attempts * (result.mesoPerReset ?? 0)) : null,
      );
    },
    onCommit: () => safeSave(state),
  });
}

function resultCard() {
  if (state.method === "optimal") return optimalResultCard();
  const result = calculateAbilityExpected({
    method: state.method,
    targets: state.targets,
    swapLower: !valueOnlyMethod() && state.swapLower,
    halfHonor: state.halfHonor,
  });
  const section = createResultCard("기댓값");
  section.classList.add("ability-result-card");
  if (result.error) {
    section.append(element("div", "result-empty", result.error));
    return section;
  }

  const metrics = [
    metric(
      "1회 재화",
      result.complete ? "0" : formatResource(result.resourcePerReset),
      ["honor", "advanced"].includes(state.method)
        ? `${result.lockCount}줄 잠금${state.halfHonor ? " · 반값" : ""}`
        : state.method === "miracle" ? "최대 수치 확정" : "옵션·등급 유지",
    ),
  ];
  if (state.method === "advanced") metrics.push(metric("1회 필요 메소", formatMeso(result.mesoPerReset ?? 0)));
  section.append(
    abilityReachChanceControl(result),
    metricGrid(...metrics),
    ...(result.complete ? [resultLine("현재 상태", "목표 달성", true)] : []),
    resultLine("1회 성공 확률", result.complete ? "이미 달성" : formatOdds(result.probability), true),
    resultLine("재설정 방식", state.method === "black" ? "서큘레이터" : ABILITY_RESET_METHODS[state.method].label),
  );
  section.append(
    note(
      valueOnlyMethod()
        ? state.method === "black"
          ? "현재 옵션 종류와 등급은 유지하고 수치만 재설정합니다."
          : "현재 옵션 종류와 등급은 유지하고 수치만 재설정합니다."
        : state.swapLower && !state.targets.slice(1).some((target) => target.locked)
        ? "두 번째와 세 번째 목표는 어느 아랫줄에 등장해도 성공으로 계산합니다."
        : "각 목표는 지정한 줄에 등장해야 성공으로 계산합니다.",
    ),
  );
  if (state.method === "advanced") section.append(note(
    "잠근 줄은 확보한 것으로 계산합니다. 나머지 현재 옵션은 공식 분포로 평균하며 동일 결과 재추첨을 반영합니다. 목표 도달 확률별 횟수는 이 평균을 이용한 근사값입니다.",
  ));
  if (state.method === "abyss") section.append(note(
    "현재 수치는 목표 미달 상태의 공식 분포로 평균합니다. 동일 결과 재추첨을 반영하며, 세 줄이 모두 목표에 도달할 때만 새 결과를 적용하는 기준입니다.",
  ));
  return section;
}

let jobSearchRenderObserver = null;

function render() {
  const active = document.activeElement;
  if (active?.matches('[data-key="ability-job"][aria-expanded="true"]')) {
    // 가격 조회나 전략 계산이 끝나도 검색 중인 입력란을 교체하지 않는다.
    if (!jobSearchRenderObserver) {
      jobSearchRenderObserver = new MutationObserver(() => {
        if (active.getAttribute("aria-expanded") !== "true") render();
      });
      jobSearchRenderObserver.observe(active, { attributeFilter: ["aria-expanded"] });
    }
    return;
  }
  jobSearchRenderObserver?.disconnect();
  jobSearchRenderObserver = null;
  if (state.method !== "optimal") stopOptimalStrategyWorker();
  const grid = element("div", "calculator-grid calculator-grid--ability");
  const controls = element("div", "calculator-column");
  controls.append(setupCard(), targetsCard());
  const result = element("div", "calculator-result");
  result.append(resultCard());
  grid.append(controls, result);
  renderWithFocus(root, [grid]);
}

async function refreshHonorPrice() {
  if (isSharedResult()) return;
  const price = await fetchPublishedAbilityHonorPrice().catch(() => null);
  if (price === null) return;
  defaults.honorPriceMan = price;
  if (!state.honorPriceOverride && state.honorPriceMan !== price) {
    state.honorPriceMan = price;
    guideSession = null;
    beforeSkip = null;
    safeSave(state);
    render();
  }
}

void refreshJobSettings();
render();
void refreshHonorPrice();
window.addEventListener("storage", (event) => {
  if (event.key === updateKey("ability")) void refreshJobSettings();
  if (event.key === PUBLISHED_PRICE_UPDATE_KEY) void refreshHonorPrice();
});
window.addEventListener("pagehide", stopOptimalStrategyWorker, { once: true });

registerResultShare(() => ({ local: { [STORAGE_KEY]: state } }));
