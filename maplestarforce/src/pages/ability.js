import { calculatorStorage, isSharedResult, registerResultShare } from "../shared/result-share-state.js";
import {
  ABILITY_GRADES,
  ABILITY_RESET_METHODS,
  getAbilityOption,
  getAbilityTargetOptions,
  getAbilityTargetValues,
  honorTargetGrade,
  recommendedAbilityStrategy,
} from "maple-core/ability";
import { formatCirculatorCount, lowerAbilityValues, remainingAbilityTargets } from "../shared/ability-lock-board.js";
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
  formatMeso,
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

import { actualLineBoard } from "../shared/ability-current-board.js";

const STORAGE_KEY = "maplestarforce:ability:v2";
const MAN_PER_EOK = 10_000;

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

const DEFAULT_CIRCULATOR_USE = { honor: false, advanced: true };
const defaults = {
  method: "optimal",
  useAdvanced: false,
  useCirculator: DEFAULT_CIRCULATOR_USE.honor,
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
    const useAdvanced = saved?.useAdvanced === true || ["advanced", "abyss"].includes(saved?.method)
      || (!isSharedResult() && legendaryLower);
    const normalCirculatorCount = normalizeCirculatorCount(saved?.normalCirculatorCount ??
      (normalizeCirculatorCount(saved?.blackCount) + normalizeCirculatorCount(saved?.chaosCount)));
    // Older saves and shared links may specify a standalone reset or circulator.
    const circulatorOnly = ["black", "chaos", "abyss"].includes(saved?.method);
    return saved && typeof saved === "object"
      ? { ...structuredClone(defaults), ...saved, method: defaults.method, useAdvanced,
        normalCirculatorCount,
        honorPriceOverride: saved.honorPriceOverride ??
          (saved.honorPriceMan != null && Number(saved.honorPriceMan) !== DEFAULT_ABILITY_HONOR_PRICE_MAN),
        useCirculator: circulatorOnly || (typeof saved.useCirculator === "boolean" ? saved.useCirculator
          : useAdvanced ? saved.allowAbyss !== false
          : normalCirculatorCount > 0 && saved.allowBlackChaos !== false) }
      : structuredClone(defaults);
  } catch {
    return structuredClone(defaults);
  }
}

function safeSave(value) {
  try {
    // Share only the active mode's setting. Remember both choices on this device.
    circulatorUse[probabilityMethod()] = value.useCirculator;
    calculatorStorage.setItem(STORAGE_KEY, JSON.stringify({ ...value, circulatorUse }));
  } catch {
    // 저장이 막힌 환경에서는 현재 탭에서만 유지한다.
  }
}

const state = safeLoad();
const circulatorUse = { ...DEFAULT_CIRCULATOR_USE };
for (const mode of Object.keys(circulatorUse)) {
  if (typeof state.circulatorUse?.[mode] === "boolean") circulatorUse[mode] = state.circulatorUse[mode];
}
delete state.circulatorUse;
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
  const targetMethod = line > 0 && grade === "legendary" ? "advanced" : probabilityMethod();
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
    locked: Boolean(type) && Boolean(target?.locked),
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
// Roll positions belong to this visit, independently of saved target presets.
let actual = null;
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

function positionIdentity() {
  return JSON.stringify([state.useAdvanced, state.targets, state.swapLower, state.job, state.presetMode]);
}

function acceptValues(accepted) {
  actual?.worker?.terminate();
  beforeSkip = { targets: structuredClone(state.targets), firstType: state.acceptedFirstType, actual };
  for (const [line, value] of accepted) {
    const target = state.targets[line];
    target.locked = true;
    if (value < target.minimum) target.acceptedValue = value;
  }
  actual = { identity: positionIdentity(), accepted: actual.picks, history: [], exhausted: false };
  safeSave(state);
  render();
}

function undoAcceptance() {
  const previous = beforeSkip;
  actual?.worker?.terminate();
  beforeSkip = null;
  state.targets = previous.targets;
  if (previous.firstType) state.acceptedFirstType = previous.firstType;
  else delete state.acceptedFirstType;
  actual = previous.actual;
  safeSave(state);
  render();
}

function update(mutator) {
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

function probabilityMethod() {
  return state.useAdvanced ? "advanced" : "honor";
}

function hasLocks() {
  return state.targets.some(target => target.locked);
}

function targetOptionsFor(line, method = probabilityMethod(), grade = null) {
  if (method !== "advanced" || Number(line) === 0) {
    return getAbilityTargetOptions(line, method, grade);
  }
  const byId = new Map();
  for (const currentGrade of ["legendary", "unique", "epic"]) {
    for (const option of getAbilityTargetOptions(line, method, currentGrade)) {
      byId.set(option.id, option);
    }
  }
  return [...byId.values()];
}

function targetValuesFor(type, line, method = probabilityMethod(), grade = null) {
  if (method !== "advanced" || Number(line) === 0) {
    return getAbilityTargetValues(type, line, method, grade);
  }
  return [...new Set([
    ...getAbilityTargetValues(type, line, method, "legendary"),
    ...getAbilityTargetValues(type, line, method, "epic"),
    ...getAbilityTargetValues(type, line, method, "unique"),
  ])].sort((left, right) => left - right);
}

function inferTargetGrade(type, line, method, minimum, fallback = "unique") {
  if (Number(line) === 0) return "legendary";
  if (method === "advanced") {
    const grades = ["legendary", "unique", "epic"];
    if (grades.includes(fallback) && getAbilityTargetValues(type, line, method, fallback).includes(Number(minimum))) return fallback;
    return grades.find((grade) => getAbilityTargetValues(type, line, method, grade).includes(Number(minimum))) ?? "legendary";
  }
  return honorTargetGrade(type, line, minimum, fallback);
}

function targetValueOptions(type, line, values, optionInfo) {
  if (state.useAdvanced && Number(line) > 0) {
    return ["legendary", "unique", "epic"].flatMap((grade) =>
      [...getAbilityTargetValues(type, line, probabilityMethod(), grade)].sort((a, b) => b - a).map((value) => ({
        value: `${grade}:${value}`, label: `${value}${optionInfo?.unit ?? ""} 이상`,
        group: ABILITY_GRADES[grade].label, groupTone: grade,
      })),
    );
  }
  const gradeOrder = Number(line) === 0 ? ["legendary"] : ["unique", "epic"];
  const availableByGrade = new Map(gradeOrder.map((grade) => [
    grade,
    new Set(getAbilityTargetValues(type, line, state.useAdvanced ? "advanced" : "black", grade).map(Number)),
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
  return [...targetOptionsFor(line, probabilityMethod(), grade)].sort((a, b) => {
    const aRank = priority.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bRank = priority.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    if (aRank !== bRank) return aRank - bRank;
    return a.label.localeCompare(b.label, "ko-KR");
  });
}

function toggleTargetLock(line) {
  if (!state.targets[line]?.type) return;
  update(() => {
    state.presetMode = "";
    pendingPresetPlacement = "";
    state.targets[line].locked = !state.targets[line].locked;
  });
}

function targetRow(line) {
  const target = state.targets[line];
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
  if (target.type && !typeOptions.some((option) => option.value === target.type)) {
    typeOptions.push({ value: target.type, label: getAbilityOption(target.type)?.label ?? target.type, disabled: true });
  }
  const type = searchableSelect(typeOptions, target.type, (next) => {
    update(() => {
      state.presetMode = "";
      const values = next
        ? targetValuesFor(next, line, probabilityMethod(), target.grade)
        : [];
      const minimum = values.at(-1) ?? 0;
      state.targets[line] = {
        type: next,
        minimum,
        grade: inferTargetGrade(next, line, probabilityMethod(), minimum, target.grade),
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
    ? targetValuesFor(target.type, line, probabilityMethod(), target.grade)
    : [];
  const optionInfo = getAbilityOption(target.type);
  const valueOptions = targetValueOptions(target.type, line, values, optionInfo);
  const selectedValue = state.useAdvanced && line > 0 ? `${target.grade}:${target.minimum}` : target.minimum;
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
        probabilityMethod(),
        Number(selectedValue),
        selectedGrade,
      );
    }),
    {
      key: `ability-minimum-${line}`,
      ariaLabel: `${LINE_NAMES[line]} 목표 수치`,
      placeholder: target.type ? "수치 선택" : "—",
      disabled: !target.type,
      className: "ability-target-minimum",
    },
  );

  const lock = toggleChip(
    "잠금",
    target.locked,
    () => toggleTargetLock(line),
    !target.type,
    { key: `ability-lock-${line}` },
  );
  lock.classList.add("ability-lock");
  lock.title = target.acceptedValue != null
    ? `${target.acceptedValue}${optionInfo?.unit ?? ""} 유지 · 잠금 해제`
    : target.keepCurrent ? "현재 수치 유지 · 잠금 해제"
    : target.locked ? "잠금 해제" : "이미 달성한 줄을 잠그고 남은 비용 계산";
  lock.setAttribute("aria-label", `${LINE_NAMES[line]} 옵션 잠금`);

  const item = element("div", "ability-target-row");
  const label = element("strong", "ability-target-row__label", LINE_NAMES[line]);
  item.append(label, type, minimum, lock);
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
  state.swapLower = true;
  pendingPresetPlacement = "";
  const presets = customJobs[job.id] ?? originalJob(job.id);
  if (mode === "boss-legendary") {
    state.targets = presets.advanced.map(target => ({ ...target, grade: "legendary", locked: false }));
    if (state.useAdvanced) pendingPresetPlacement = JSON.stringify(state.targets);
    return;
  }
  state.targets = presets[mode].map(({ type, minimum: configured }, line) => {
    const grade = line === 0 ? "legendary" : "unique";
    const available = targetOptionsFor(line, probabilityMethod(), grade);
    const selectedType = available.some((entry) => entry.id === type) ? type : "";
    const values = selectedType
      ? getAbilityTargetValues(selectedType, line, "honor", grade)
      : [];
    const minimum = values.includes(configured) ? configured : values.at(-1) ?? 0;
    return {
      type: selectedType,
      minimum,
      grade: inferTargetGrade(selectedType, line, probabilityMethod(), minimum, grade),
      locked: false,
    };
  });
}

function jobPresetPanel() {
  const bossMode = state.useAdvanced ? "boss-legendary" : "boss";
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
    if (method !== "advanced" && line > 0 && target.grade === "legendary") target.locked = false;
    target.grade = line === 0 ? "legendary"
      : method === "advanced" && target.grade === "legendary"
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
  const family = probabilityMethod();
  function selectMethod(resetFamily) {
    if (family === resetFamily) return;
    update(() => {
      state.useAdvanced = resetFamily === "advanced";
      state.useCirculator = circulatorUse[resetFamily];
      normalizeMethodTargets();
    });
  }

  const methods = chipRow(...["honor", "advanced"].map((id) =>
    chip(ABILITY_RESET_METHODS[id].label, family === id, () => selectMethod(id), false, {
      key: `ability-method-${id}`,
    })));
  methods.setAttribute("role", "group");
  methods.setAttribute("aria-label", "재설정 방식");

  const halfHonor = switchButton(
    "어빌 반값 선데이",
    state.halfHonor,
    () => update(() => { state.halfHonor = !state.halfHonor; }),
    { key: "ability-half-honor" },
  );
  const useCirculator = switchButton("서큘레이터 사용", state.useCirculator, () => {
    update(() => { state.useCirculator = !state.useCirculator; });
  }, { key: "ability-use-circulator" });
  const options = element("div", "ability-strategy-options");
  const toggleRow = chipRow(halfHonor, useCirculator);
  toggleRow.classList.add("ability-reset-toggles");
  options.append(toggleRow);

  const inputs = element("div", "ability-strategy-prices");
  const honorPrice = numberInput(state.honorPriceMan, (next) => update(() => {
    state.honorPriceMan = Number.isFinite(Number(next)) ? Math.max(0, Number(next)) : defaults.honorPriceMan;
    state.honorPriceOverride = true;
  }), { min: 0, step: 1, inputMode: "decimal" });
  honorPrice.dataset.key = "ability-honor-price";
  honorPrice.title = "명성치 5,000당 가격";
  inputs.append(field("명훈 가격 (만 메소)", honorPrice));

  if (state.useCirculator && !state.useAdvanced) {
    const count = numberInput(state.normalCirculatorCount, (value) => update(() => {
      state.normalCirculatorCount = normalizeCirculatorCount(value);
    }), { min: 0, max: 9999, step: 1, inputMode: "numeric" });
    count.dataset.key = "ability-circulator-count";
    inputs.append(field("서큘 보유량", count));
  }

  if (state.useAdvanced && state.useCirculator) {
    const priceMan = Number((state.abyssPriceEok * MAN_PER_EOK).toFixed(4));
    const abyssPrice = numberInput(priceMan, (next) => update(() => {
      state.abyssPriceEok = Number.isFinite(next) ? Math.max(0, next) / MAN_PER_EOK : defaults.abyssPriceEok;
    }), { min: 0, step: 1, inputMode: "decimal" });
    abyssPrice.dataset.key = "ability-abyss-price";
    abyssPrice.title = "심서큘 1개당 가격";
    inputs.append(field("심서큘 가격 (만 메소)", abyssPrice));
  }
  options.append(inputs);
  const resetStrategy = resetAction("초기화", () => update(() => {
    state.useCirculator = DEFAULT_CIRCULATOR_USE[family];
    for (const key of ["normalCirculatorCount", "honorPriceMan", "honorPriceOverride", "abyssPriceEok"]) {
      state[key] = defaults[key];
    }
    pendingPresetPlacement = "";
  }), { key: "reset-ability-strategy", title: "가격과 서큘레이터 설정을 초기화합니다. 목표 옵션은 유지합니다." });
  const section = cardWithHead(
    "재설정 방식",
    resetStrategy,
    methods,
    options,
  );
  section.classList.replace("card", "ability-setup-card");
  return section;
}

function targetsCard() {
  const reset = resetAction("목표 초기화", () => update(resetTargets));
  const lowerLocked = state.targets.slice(1).some((target) => target.locked);
  const canReorder = state.useAdvanced && !state.targets[0].locked &&
    state.targets.every(t => t.type && t.acceptedValue == null && !t.keepCurrent) &&
    state.targets.slice(1).some(t => !t.locked && t.grade === "legendary");
  const orderFixed = lowerLocked && !canReorder;
  const order = switchButton(
    "2·3번째 줄 순서 무관",
    state.swapLower && !orderFixed,
    () => update(() => { state.swapLower = !state.swapLower; }),
    { key: "ability-swap-lower", disabled: orderFixed },
  );
  const targetSwitches = chipRow(order);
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
  section.classList.replace("card", "ability-target-card");
  return section;
}

function formatHonor(value) {
  return formatHonorAmount(value);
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

function optimalResultCard(progress) {
  const section = createResultCard("기댓값 · 시작 기준");
  section.classList.add("ability-result-card", "ability-strategy-result");
  const title = "추천 진행 순서";
  function showStatus(guide, message) {
    progress.append(element("h2", "", title), element("div", "result-empty", guide));
    section.append(element("div", "result-empty", message));
    return section;
  }
  if (!state.targets.some(target => target.type)) {
    stopOptimalStrategyWorker();
    actual = null;
    return showStatus("목표 옵션을 선택하면 진행 순서가 표시됩니다.", "목표 옵션을 하나 이상 선택해주세요.");
  }

  const identity = positionIdentity();
  if (actual && actual.identity !== identity) actual = null;
  const useCirculator = state.useCirculator;
  actual ??= { identity, history: [], exhausted: false };
  if (actual.stock !== state.normalCirculatorCount || !useCirculator) actual.exhausted = false;
  actual.stock = state.normalCirculatorCount;
  const finishing = actual.exhausted;
  const satisfied = state.targets.some(t => t.acceptedValue != null || t.keepCurrent);
  const unlimitedAbyss = state.useAdvanced && useCirculator && !finishing;
  const strategyOptions = {
    useAdvanced: state.useAdvanced,
    comparePlacements: state.useAdvanced && !finishing && !satisfied,
    flexiblePlacement: state.useAdvanced && !finishing && !satisfied,
    unlimitedCirculators: unlimitedAbyss,
    compareAcquisition: unlimitedAbyss,
    includePractical: !unlimitedAbyss,
    targets: remainingAbilityTargets(state, actual.accepted),
    swapLower: state.swapLower,
    halfHonor: state.halfHonor,
    honorPricePer5000: state.honorPriceMan * 10000,
    abyssPrice: state.abyssPriceEok * 100000000,
    allowMiracle: false,
    allowBlack: false,
    allowChaos: useCirculator && !state.useAdvanced && !finishing,
    allowAbyss: unlimitedAbyss,
    chaosCount: useCirculator && !state.useAdvanced && !finishing ? state.normalCirculatorCount : 0,
  };
  const request = requestOptimalStrategy(strategyOptions);
  // Guide steps can change without re-rendering the result card.
  const normalNeed = useCirculator && !state.useAdvanced ? metric("평균 서큘 필요량 (무제한)", "") : null;
  const board = result => actualLineBoard({
    title, state, options: strategyOptions, result, session: actual,
    job: JOB_USAGE_BY_ID.get(state.job)?.name,
    onAccept: acceptValues, onUndoAccept: beforeSkip ? undoAcceptance : null,
    onExhaust: value => { actual.exhausted = value; render(); },
    onCirculatorEstimate: normalNeed ? text => { normalNeed.querySelector("strong").textContent = text; } : undefined,
  });
  if (request.status === "loading") {
    const previous = root.querySelector(".ability-progress");
    if (previous) progress.style.minHeight = previous.offsetHeight + "px";
    return showStatus("최적 전략을 계산하는 중…", "기댓값을 계산하는 중…");
  }
  if (request.status === "error") {
    return showStatus("추천 진행 순서를 계산하지 못했습니다.", request.message);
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
      return showStatus("추천 배치를 적용하는 중…", "기댓값을 계산하는 중…");
    }
  }
  if (result.error) {
    return showStatus("목표 옵션을 확인해주세요.", result.error);
  }

  const usage = [];
  if (normalNeed) usage.push(normalNeed);
  else if (useCirculator) usage.push(
    metric("평균 심서큘 사용량", formatCirculatorCount(result.expectedCirculators.abyss ?? 0)),
    metric("심서큘 구매 비용", formatMeso(result.expectedAbyssMeso)),
  );
  if (result.complete) {
    section.append(resultHero(satisfied ? "진행 완료" : "목표 달성", formatMeso(0)),
      metricGrid(metric("평균 명성치", "0"), metric("명성치 구매 비용", formatMeso(0)), ...usage));
    progress.append(board(result));
    return section;
  }
  const reachControl = optimalReachChanceControl(detailedResult.goalReach, result.expectedTotalMeso);
  section.append(reachControl ?? resultHero(
    result.placementRecommendation ? "추천 배치 평균 비용" : "추천 전략 평균 비용",
    formatMeso(result.expectedTotalMeso),
  ));
  if (result.advancedUnnecessary) section.append(note("이 목표는 일반 재설정으로 진행할 때 평균 총비용이 더 낮습니다."));
  const metrics = [
    metric("평균 명성치", formatHonor(result.expectedHonor).replaceAll(",", "")),
    metric("명성치 구매 비용", formatMeso(result.expectedHonorMeso)),
    ...usage,
  ];
  if (state.useAdvanced) metrics.push(metric("재설정 메소", formatMeso(result.expectedMeso)));
  section.append(metricGrid(...metrics));
  if (useCirculator && hasLocks() && !satisfied && !finishing &&
      (state.useAdvanced || state.normalCirculatorCount > 0)) {
    const item = state.useAdvanced ? "심서큘" : "서큘레이터";
    section.append(note("재설정할 때는 잠근 줄을 유지합니다. " + item + " 사용 시 잠근 줄의 수치도 바뀔 수 있습니다."));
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

  progress.append(board(result));
  if (unlimitedAbyss && !hasLocks()) {
    section.append(note("평균 비용은 명성치 구매 비용, 심서큘 구매 비용, 재설정 메소의 합계입니다."));
  }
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
  actual?.worker?.terminate();
  const grid = element("div", "calculator-grid calculator-grid--ability");
  const controls = element("div", "calculator-column card ability-controls");
  controls.append(setupCard(), targetsCard());
  const progress = element("div", "card ability-progress");
  const result = element("div", "calculator-result");
  result.append(optimalResultCard(progress));
  grid.append(controls, progress, result);
  renderWithFocus(root, [grid]);
}

async function refreshHonorPrice() {
  if (isSharedResult()) return;
  const price = await fetchPublishedAbilityHonorPrice().catch(() => null);
  if (price === null) return;
  defaults.honorPriceMan = price;
  if (!state.honorPriceOverride && state.honorPriceMan !== price) {
    state.honorPriceMan = price;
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
