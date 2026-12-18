import { calculatorStorage, registerResultShare } from "./result-share-state.js";
import {
  POTENTIAL_GRADES,
  POTENTIAL_PARTS,
  calculatePotentialRankUpExpected,
  calculatePotentialRankUpChanceWithinBudget,
  calculateGeometricMeanChance,
  calculatePotentialRankUpReachForChance,
  calculatePotentialExpected,
  calculatePrimePotentialGoalComparison,
  calculateResetsForChance,
  getPotentialBossTargetType,
  hasPotentialBossProfile,
  isBossPotentialTarget,
  getAvailablePotentialResetMethods,
  getAvailablePotentialTargetTypes,
  getPotentialCombinationProbabilities,
  getPotentialRankUpInfo,
  getPotentialResetCost,
  getPotentialResetMethod,
  getPotentialSuccessCombinations,
} from "maple-core/potential";
import { loadPotentialTables } from "./potential-tables.js";
import {
  potentialCalculatorLayout, potentialOptionSet, potentialSelectorGroup,
  potentialEquivalenceSwitch, potentialIgnoreDefenseSwitch,
  potentialSuccessCombinationList, potentialTargetItem,
  emptyTargetPrompt,
} from "./potential-form-ui.js";
import {
  MAX_POTENTIAL_TARGET_SETS,
  getRegularOptimalPreset,
  materializePresetTargetSets,
  supportsRegularOptimalPreset,
} from "./potential-presets.js";
import {
  MAX_STAT_EQUIVALENT_COMBINATIONS,
  getStatEquivalentSuccessCombinations,
} from "./potential-equivalence-options.js";
import {
  DEFAULT_TARGET_CHANCE_PERCENT,
  MAX_TARGET_CHANCE_PERCENT as MAX_TARGET_CHANCE,
  MIN_TARGET_CHANCE_PERCENT as MIN_TARGET_CHANCE,
  formatPotentialBossGoal,
  formatPotentialTargetSummary as targetSummary,
  getPotentialTargetInfo,
  getPotentialTargetTypesForRow,
  isCompletePotentialTarget,
  isSavedAttackGearStatGrade,
  mergePotentialTargets,
  migratePrimePotentialTargetSets,
  migratePotentialTargetChanceDefault,
  normalizePotentialTargetChance,
  orderAdditionalFirstLineOptions,
  orderPotentialTargetTypes,
  potentialBossCalculationOptions,
  shouldShowPotentialIgnoreDefense,
  cachePotentialResults,
  ignoreDefenseChangesResult,
} from "./potential-target-ui.js";
import { renderToolNav } from "./shell.js";
import { chip, field, numberInput, toggleChip } from "./ui.js";
import {
  card,
  cardWithHead,
  chipRow,
  createReachChanceControl,
  createReachComparison,
  element,
  formatAttempts,
  formatMeso,
  formatMesoPreciseMan,
  formatReachChanceHeading,
  metric,
  metricGrid,
  searchableSelect,
  note,
  potentialResetCostPanel,
  renderWithFocus,
  resetAction,
  resultCard as createResultCard,
  resultLine,
  row,
  details,
} from "./calculator-ui.js";
import {
  characterProfileCard,
  getActiveProfile,
  getCalculationProfile,
  subscribeCharacterProfile,
} from "./character-profile.js";
import { mountCombinedPotentialSystem } from "./combined-potential-page.js";
import {
  loadSharedPotentialEquipment,
  saveSharedPotentialEquipment,
} from "./potential-equipment-state.js";

const GRADE_NAMES = Object.fromEntries(
  Object.entries(POTENTIAL_GRADES).map(([id, grade]) => [id, grade.label]),
);
const gradeButtonLabel = (grade) =>
  grade === "legendary" ? "레전" : GRADE_NAMES[grade];
const MAX_TARGETS = 3;
const MAX_TARGET_SETS = MAX_POTENTIAL_TARGET_SETS;
const EMPTY_TARGETS_REVISION = 1;
const STATS = ["STR", "DEX", "INT", "LUK"];
const MAX_SAVED_TARGET_PRESETS = 20;

function safeLoad(key, fallback) {
  try {
    return { ...fallback, ...JSON.parse(calculatorStorage.getItem(key)) };
  } catch {
    return structuredClone(fallback);
  }
}

function safeSave(key, value) {
  try {
    calculatorStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 비공개 모드처럼 저장이 막힌 경우 현재 탭에서만 유지한다.
  }
}

function safeLoadList(key) {
  try {
    const value = JSON.parse(calculatorStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function hasSavedState(key) {
  try {
    return calculatorStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function displayedResetMethods(system, grade) {
  return getAvailablePotentialResetMethods(system, grade);
}

function resetMethodForSystem(system, { grade, resetMethod, calculationMode, rankTargetGrade }) {
  const counterpart = system === "regular"
    ? { white: "black" }
    : { black: "white" };
  const method = counterpart[resetMethod] ?? resetMethod;
  if (!displayedResetMethods(system, grade).some(({ id }) => id === method)) return "meso";
  if (calculationMode === "rank-up") {
    const rankInfo = getPotentialRankUpInfo({ system, method, grade });
    if (!rankInfo.canRankUp ||
      POTENTIAL_GRADES[rankTargetGrade]?.id > POTENTIAL_GRADES[rankInfo.maxGrade].id) {
      return "meso";
    }
  }
  return method;
}

function mountPotentialSystem({ system, onSystemChange, switchedSettings }) {
  const isAdditional = system === "additional";
  const toolId = isAdditional ? "additional" : "potential";
  const getPotentialProfile = () =>
    getActiveProfile({ capability: "potentialEquivalence" });
  const bossTargetType = () => getPotentialBossTargetType(state.part);
  const isBossProfileReady = () => hasPotentialBossProfile(
    getPotentialProfile(),
    bossTargetType() !== "boss-attack-equivalent" || state.includePotentialIgnoreDefense,
  );
  const primeBasis = () => (["boss-equivalent", "stat-equivalent"].includes(state.primeBasis) && isBossProfileReady()
    ? bossTargetType() : "options");
  const storageKey = `maplestarforce:${toolId}:v6`;
  const targetPresetStorageKey = `maplestarforce:${toolId}:target-presets:v1`;
  const multiSetStorageKey = `maplestarforce:${toolId}:v5`;
  const previousStorageKey = `maplestarforce:${toolId}:v4`;
  const legacyStorageKey = `maplestarforce:${toolId}:v3`;
  const baseDefaults = {
    part: 6,
    itemLevel: 200,
    grade: "legendary",
    resetMethod: "meso",
    primeTargetSets: null,
    primeFirstOption: "",
    primeBasis: "boss-equivalent",
    mainStat: "STR",
    subStat: "DEX",
    attackType: "attack",
    characterLevel: 290,
    includePotentialIgnoreDefense: true,
    calculationMode: "options",
    rankProgressByGrade: { rare: 0, epic: 0, unique: 0 },
    rankTargetGrade: "",
    miracle: false,
    showEquivalence: false,
    presetIncludeIgnoreDefense: false,
    presetIncludePpyogong: false,
    presetIncludeNearOptimal: false,
    presetIncludeDropMeso: true,
    statEquivalentSortDirection: "asc",
    successConditionsOpen: false,
    targetChancePercent: DEFAULT_TARGET_CHANCE_PERCENT,
  };
  const defaultTargets = [
    { type: "", value: "" },
    { type: "", value: "" },
    { type: "", value: "" },
  ];
  const defaults = {
    ...baseDefaults,
    targetSets: [{ targets: structuredClone(defaultTargets) }],
  };
  const previousDefaults = {
    ...baseDefaults,
    targets: structuredClone(defaultTargets),
    comparisonTargets: null,
  };
  const hasCurrentState = hasSavedState(storageKey);
  const hasMultiSetState = hasSavedState(multiSetStorageKey);
  const hasPreviousState = hasSavedState(previousStorageKey);
  let state;
  if (hasCurrentState) {
    state = safeLoad(storageKey, defaults);
  } else if (hasMultiSetState) {
    state = safeLoad(multiSetStorageKey, defaults);
  } else if (hasPreviousState) {
    const previous = safeLoad(previousStorageKey, previousDefaults);
    const previousSets = [previous.targets, previous.comparisonTargets]
      .filter((targets) => Array.isArray(targets) && targets.length)
      .map((targets) => ({ targets: structuredClone(targets) }));
    state = {
      ...defaults,
      ...previous,
      targetSets: previousSets.length
        ? previousSets
        : structuredClone(defaults.targetSets),
    };
  } else {
    const legacy = safeLoad(legacyStorageKey, previousDefaults);
    const migratedTargets = Array.isArray(legacy.targets) && legacy.targets.length
      ? legacy.targets.map((target) => ({
          type: target.type === "attack-percent"
            ? legacy.attackType === "magic"
              ? "magic-power-percent"
              : "attack-power-percent"
            : target.type,
          value: "",
        }))
      : structuredClone(defaultTargets);
    state = {
      ...defaults,
      ...legacy,
      targetSets: [{ targets: migratedTargets }],
    };
  }
  delete state.fixedFirstOption;
  delete state.primeCompare;
  delete state.primePriceMan;
  delete state.primeKeepFirst;
  const gradeProgressDefaults = { rare: 0, epic: 0, unique: 0 };
  const loadedGradeProgress =
    state.rankProgressByGrade && typeof state.rankProgressByGrade === "object"
      ? state.rankProgressByGrade
      : {};
  state.rankProgressByGrade = Object.fromEntries(
    Object.keys(gradeProgressDefaults).map((grade) => [
      grade,
      Math.max(0, Math.round(Number(loadedGradeProgress[grade]) || 0)),
    ]),
  );
  if (
    Object.hasOwn(state, "rankProgress") &&
    Object.hasOwn(state.rankProgressByGrade, state.grade)
  ) {
    state.rankProgressByGrade[state.grade] = Math.max(
      state.rankProgressByGrade[state.grade],
      Math.max(0, Math.round(Number(state.rankProgress) || 0)),
    );
  }
  delete state.rankProgress;
  if (!["options", "rank-up"].includes(state.calculationMode)) {
    state.calculationMode = "options";
  }
  if (!["asc", "desc"].includes(state.statEquivalentSortDirection)) {
    state.statEquivalentSortDirection = "asc";
  }
  state.successConditionsOpen = state.successConditionsOpen === true;
  delete state.targets;
  delete state.comparisonTargets;
  Object.assign(state, migratePotentialTargetChanceDefault(state));
  const sharedEquipment = loadSharedPotentialEquipment(state);
  if (sharedEquipment.part !== state.part || sharedEquipment.itemLevel !== state.itemLevel) {
    state.primeFirstOption = "";
  }
  Object.assign(state, sharedEquipment);
  if (state.emptyTargetsRevision !== EMPTY_TARGETS_REVISION) {
    // 장비·등급 설정은 유지하고, 새 빈 기본값은 기존 사용자에게도 한 번 적용한다.
    state.targetSets = structuredClone(defaults.targetSets);
    state.emptyTargetsRevision = EMPTY_TARGETS_REVISION;
  }
  const rawSets = Array.isArray(state.targetSets) && state.targetSets.length
    ? state.targetSets
    : defaults.targetSets;
  state.targetSets = rawSets.slice(0, MAX_TARGET_SETS).map((set) => {
    const rawTargets = Array.isArray(set)
      ? set
      : Array.isArray(set?.targets)
        ? set.targets
        : [];
    const targets = rawTargets.length
      ? rawTargets.slice(0, MAX_TARGETS).map((target) => ({ ...target }))
      : structuredClone(defaultTargets);
    while (targets.length < MAX_TARGETS) {
      targets.push({ type: "", value: "" });
    }
    return { targets };
  });
  const savedPrimeSets = normalizedPresetTargetSets(state.primeTargetSets);
  state.primeTargetSets = savedPrimeSets.length ? savedPrimeSets : [{ targets: [
    { type: "", value: "" },
    ...Array.from({ length: 2 }, (_, index) => ({
      type: typeof state.primeLineTargets?.[index]?.type === "string" ? state.primeLineTargets[index].type : "",
      value: state.primeLineTargets?.[index]?.value ?? "",
    })),
  ] }];
  for (const set of state.primeTargetSets) set.targets[0] = { type: "", value: "" };
  if (state.primeTargetMode !== "sum") {
    state.primeTargetSets = migratePrimePotentialTargetSets(state.primeTargetSets);
    state.primeTargetMode = "sum";
  }
  // 기존 방식별 목표는 현재 선택한 방식의 값으로 한 번 합친다.
  // 이후에는 프라임의 첫 칸을 포함해 같은 세 칸을 계속 보관한다.
  if (state.sharedTargetsRevision !== 1 && state.resetMethod === "prime") {
    state.targetSets = structuredClone(state.primeTargetSets);
  }
  state.sharedTargetsRevision = 1;
  delete state.primeTargetSets;
  delete state.primeLineTargets;
  let preferredResetMethod = null;
  if (switchedSettings) {
    const resetMethod = resetMethodForSystem(system, switchedSettings);
    // 이 잠재에 저장된 스택은 동일한 재설정 방식에서만 사용한다.
    if (state.resetMethod !== resetMethod) {
      state.rankProgressByGrade = { ...gradeProgressDefaults };
    }
    Object.assign(state, switchedSettings, { resetMethod });
    if (resetMethod === "meso" && switchedSettings.resetMethod !== "meso") {
      preferredResetMethod = switchedSettings.resetMethod;
    }
  }
  if (!displayedResetMethods(system, state.grade).some(
    (method) => method.id === state.resetMethod,
  )) {
    state.resetMethod = "meso";
  }
  if (
    state.calculationMode === "rank-up" &&
    !getPotentialRankUpInfo({
      system,
      method: state.resetMethod,
      grade: state.grade,
    }).canRankUp
  ) {
    state.calculationMode = "options";
  }
  let savedTargetPresets = safeLoadList(targetPresetStorageKey)
    .filter((preset) =>
      preset &&
      typeof preset.id === "string" &&
      typeof preset.name === "string" &&
      Array.isArray(preset.targetSets)
    )
    .slice(0, MAX_SAVED_TARGET_PRESETS);
  let migratedPrimePreset = false;
  savedTargetPresets = savedTargetPresets.map((preset) => {
    if (preset.resetMethod !== "prime" || preset.primeTargetMode === "sum") return preset;
    migratedPrimePreset = true;
    return {
      ...preset,
      primeTargetMode: "sum",
      targetSets: migratePrimePotentialTargetSets(normalizedPresetTargetSets(preset.targetSets)),
      expectation: null,
    };
  });
  if (migratedPrimePreset) persistTargetPresets();
  if (!getPotentialProfile()) {
    state.showEquivalence = false;
  }
  safeSave(storageKey, state);
  saveSharedPotentialEquipment(state);

  const root = document.querySelector("#tool");
  let tables = null;
  const calculateExpected = cachePotentialResults(calculatePotentialExpected);
  const comparePrime = cachePotentialResults(calculatePrimePotentialGoalComparison);
  let tableState = "loading";
  let tableMessage = "확률표를 읽는 중입니다…";
  let loadedKey = "";
  let requestId = 0;
  let availableTargetTypes = [];
  let disposed = false;

  const profileUnsubscribe = subscribeCharacterProfile(() => {
    if (disposed) return;
    const profile = getPotentialProfile();
    let changed = normalizeTargetSets();
    if (!profile && state.showEquivalence) {
      state.showEquivalence = false;
      changed = true;
    }
    if (changed) persist();
    render();
  });

  function persist() {
    safeSave(storageKey, state);
    saveSharedPotentialEquipment(state);
  }

  registerResultShare(() => ({ local: { [storageKey]: state } }));

  function switchPotentialSystem(nextSystem) {
    onSystemChange(nextSystem, {
      grade: state.grade,
      resetMethod: preferredResetMethod ?? state.resetMethod,
      calculationMode: state.calculationMode,
      rankTargetGrade: state.rankTargetGrade,
      miracle: state.miracle,
    });
  }

  function persistTargetPresets() {
    safeSave(targetPresetStorageKey, savedTargetPresets);
  }

  function activeResetMethod() {
    return getPotentialResetMethod(system, state.resetMethod);
  }

  function usesPrimeLowerTargets() {
    return Boolean(activeResetMethod().fixedFirstLine);
  }

  function rankUpContext() {
    const rankInfo = getPotentialRankUpInfo({
      system,
      method: state.resetMethod,
      grade: state.grade,
      miracle: state.miracle,
    });
    if (!rankInfo.canRankUp) {
      return {
        rankInfo,
        targetGrades: [],
        targetGrade: null,
        plan: null,
      };
    }
    const grades = Object.keys(POTENTIAL_GRADES);
    const targetGrades = grades.slice(
      grades.indexOf(state.grade) + 1,
      grades.indexOf(rankInfo.maxGrade) + 1,
    );
    const targetGrade = targetGrades.includes(state.rankTargetGrade)
      ? state.rankTargetGrade
      : targetGrades[0];
    return {
      rankInfo,
      targetGrades,
      targetGrade,
      plan: calculatePotentialRankUpExpected({
        system,
        method: state.resetMethod,
        fromGrade: state.grade,
        toGrade: targetGrade,
        itemLevel: state.itemLevel,
        miracle: state.miracle,
        rankProgressByGrade: state.rankProgressByGrade,
      }),
    };
  }

  function update(mutator, { reload = false, normalizeTargets = false } = {}) {
    mutator();
    persist();
    render();
    if (reload) ensureTables({ normalizeTargets });
  }

  function numberControl(key, value, onValue, options = {}) {
    const { update: updateOptions, ...inputOptions } = options;
    const input = numberInput(
      value,
      (next) => update(() => onValue(next), updateOptions),
      inputOptions,
    );
    input.dataset.key = key;
    return input;
  }

  function tableKey() {
    return `${activeResetMethod().tableSource}:${state.grade}:${state.part}:${Math.round(state.itemLevel)}`;
  }

  function targetTypesForRow(targets, index, { includeProfileTargets = false } = {}) {
    const hasProfile = includeProfileTargets || Boolean(getPotentialProfile());
    if (!tables) return [];
    const prime = usesPrimeLowerTargets();
    const tableTypes = prime ? orderPotentialTargetTypes(getAvailablePotentialTargetTypes(
      tables.slice(1), { part: Number(state.part), system },
    ), { system }) : availableTargetTypes;
    return getPotentialTargetTypesForRow({
      availableTargetTypes: tableTypes,
      targets,
      index,
      hasProfile,
      system,
      part: state.part,
      bossTargetType: bossTargetType(),
      firstTargetIndex: prime ? 1 : 0,
    }).filter((type) => !isBossPotentialTarget(type) || includeProfileTargets || isBossProfileReady());
  }

  function normalizeTargetSet(targetSet) {
    let changed = false;
    for (let index = 0; index < targetSet.targets.length; index += 1) {
      const target = targetSet.targets[index];
      if (usesPrimeLowerTargets() && index === 0) continue;
      if (target.type === "") {
        if (target.value !== "") {
          target.value = "";
          changed = true;
        }
        continue;
      }
      const allowedTypes = targetTypesForRow(targetSet.targets, index);
      if (!allowedTypes.includes(target.type)) {
        target.type = "";
        target.value = "";
        changed = true;
      }
    }
    return changed;
  }

  function normalizeTargetSets() {
    if (availableTargetTypes.length === 0) return false;
    return state.targetSets.reduce(
      (changed, targetSet) => normalizeTargetSet(targetSet) || changed,
      false,
    );
  }

  async function ensureTables({ normalizeTargets = false } = {}) {
    const key = tableKey();
    if (key === loadedKey && (tables || tableState === "missing")) return;
    const thisRequest = ++requestId;
    loadedKey = key;
    tables = null;
    availableTargetTypes = [];
    tableState = "loading";
    tableMessage = "확률표를 읽는 중입니다…";
    render();
    try {
      const tableSource = activeResetMethod().tableSource;
      const next = await loadPotentialTables({
        system: tableSource,
        grade: state.grade,
        part: Number(state.part),
        itemLevel: Math.round(state.itemLevel),
      });
      if (disposed || thisRequest !== requestId) return;
      tables = next;
      tableState = next ? "ready" : "missing";
      availableTargetTypes = next
        ? orderPotentialTargetTypes(
            getAvailablePotentialTargetTypes(next, {
              part: Number(state.part),
              system,
            }),
            { system },
          )
        : [];
      const normalizedTarget = normalizeTargets && normalizeTargetSets();
      if (normalizedTarget) persist();
      tableMessage = next
        ? ""
        : "이 부위·등급·레벨 조합은 공식 확률표에 없습니다.";
    } catch (error) {
      if (disposed || thisRequest !== requestId) return;
      tables = null;
      tableState = "error";
      tableMessage = error?.message || "확률표를 읽지 못했습니다.";
    }
    render();
  }

  function targetControl(target, index, targetSet, { keyPrefix, groupLabel }) {
    const targets = targetSet.targets;
    const allowedTypes = targetTypesForRow(targets, index);
    // 캐릭터 환산 목표도 목록에 표시하되, 정보가 없으면 선택할 수 없게 한다.
    const visibleTypes = targetTypesForRow(targets, index, { includeProfileTargets: true });
    const targetOptions = [
      { value: "", label: "없음" },
      ...visibleTypes
        .filter((value) => getPotentialTargetInfo(value))
        .map((value) => ({
          value,
          label: getPotentialTargetInfo(value).label,
          disabled: !allowedTypes.includes(value),
          selectedOnly: isSavedAttackGearStatGrade(value, state.part),
          disabledReason: (value === "stat-equivalent" || isBossPotentialTarget(value)) && !allowedTypes.includes(value)
            ? "내 캐릭터 정보를 불러오면 사용할 수 있습니다."
            : "",
        })),
    ];
    if (target.type && !targetOptions.some((option) => option.value === target.type)) {
      targetOptions.push({
        value: target.type,
        label: getPotentialTargetInfo(target.type)?.label ?? target.type,
        selectedOnly: isSavedAttackGearStatGrade(target.type, state.part),
        disabled: true,
        disabledReason: "현재 재설정 방식에서는 사용할 수 없습니다.",
      });
    }
    const select = searchableSelect(targetOptions, target.type, (value) => {
      if (value && !allowedTypes.includes(value)) return;
      update(() => {
        target.type = value;
        target.value = "";
        normalizeTargetSet(targetSet);
      });
    }, {
      key: `${keyPrefix}target-${index}-type`,
      ariaLabel: `${groupLabel}의 ${index + 1}번째 옵션`,
      matchInOrder: true,
      placeholder: "옵션 검색",
      clearable: true,
    });
    select.disabled = allowedTypes.length === 0;
    const targetInfo = getPotentialTargetInfo(target.type);
    select.title = targetInfo?.label ?? `${groupLabel}의 ${index + 1}번째 옵션`;
    const value = numberControl(
      `${keyPrefix}target-${index}-value`,
      target.value,
      (next) => {
        target.value = next;
      },
      {
        min: targetInfo?.exact ? "1" : "0",
        max: targetInfo?.exact ? "3" : "999",
        step: targetInfo?.unit.endsWith("급") ? "any" : "1",
        allowEmpty: true,
        allowDecimalDraft: targetInfo?.unit.endsWith("급"),
      },
    );
    value.disabled = !allowedTypes.includes(target.type);
    value.setAttribute("aria-label", `${groupLabel}의 ${index + 1}번째 최소 수치`);
    return potentialTargetItem({ select, value, unit: targetInfo?.unit ?? "" });
  }

  function primeFirstTargetControl() {
    const firstLineNames = [...new Set(tables?.[0]?.map(({ name }) => name))];
    const names = isAdditional
      ? orderAdditionalFirstLineOptions(firstLineNames, availableTargetTypes)
      : firstLineNames;
    const select = searchableSelect([
      { value: "", label: "현재 첫 줄 선택" },
      ...names.map((name) => ({ value: name, label: name })),
    ], names.includes(state.primeFirstOption) ? state.primeFirstOption : "", (value) => update(() => {
      state.primeFirstOption = value;
    }), { key: "prime-first-option", matchInOrder: true, ariaLabel: "현재 첫 줄", disabled: !names.length, clearable: true });
    const item = element("div", "target-item potential-prime-first");
    item.append(select);
    return item;
  }

  function optionSetControl(targetSet, setIndex) {
    const targets = targetSet.targets;
    const label = `옵션 세트 ${setIndex + 1}`;
    const keyPrefix = `set-${setIndex}-`;
    const targetControls = targets.flatMap((target, index) =>
      usesPrimeLowerTargets() && index === 0
        ? setIndex === 0 ? [primeFirstTargetControl()] : []
        : [targetControl(target, index, targetSet, { keyPrefix, groupLabel: label })]);
    const set = potentialOptionSet({
      label,
      targets: targetControls,
      onRemove: state.targetSets.length > 1 ? () => update(() => {
        state.targetSets.splice(setIndex, 1);
      }) : null,
    });
    const equivalenceText = state.showEquivalence && getPotentialProfile()
      ? targetSetEquivalenceText(targets)
      : "";
    if (equivalenceText) {
      set.append(element("p", "option-set__equivalence", equivalenceText));
    }
    return set;
  }

  function formatGrade(value) {
    return Number(value).toLocaleString("ko-KR", {
      maximumFractionDigits: 2,
    });
  }

  function targetSetEquivalenceText(targets) {
    if (!isBossProfileReady()) return "";
    return formatPotentialBossGoal(
      completeTargets(targets),
      getPotentialProfile(),
      state.part,
      state.includePotentialIgnoreDefense,
      usesPrimeLowerTargets() ? state.primeFirstOption : null,
    );
  }

  function equipmentCard() {
    const partOptions = Object.entries(POTENTIAL_PARTS)
      .map(([value, label]) => ({ value, label }))
      .sort((left, right) =>
        Number(left.label === "한벌옷") - Number(right.label === "한벌옷")
      );
    const part = searchableSelect(partOptions, state.part, (value) => {
      update(() => {
        if (Number(value) !== state.part) state.primeFirstOption = "";
        state.part = Number(value);
      }, { reload: true, normalizeTargets: true });
    }, { key: "part", matchInOrder: true, ariaLabel: "장비 부위", placeholder: "부위 검색" });
    const level = numberControl("item-level", state.itemLevel, (value) => {
      const itemLevel = Math.max(0, Math.min(250, Math.round(value)));
      if (itemLevel !== state.itemLevel) state.primeFirstOption = "";
      state.itemLevel = itemLevel;
    }, { min: "0", max: "250", update: { reload: true, normalizeTargets: true } });
    const systemPicker = chipRow(
      chip("윗잠", system === "regular", () => {
        if (system !== "regular") switchPotentialSystem("regular");
      }),
      chip("아랫잠", system === "additional", () => {
        if (system !== "additional") switchPotentialSystem("additional");
      }),
      chip("통합", false, () => onSystemChange("combined")),
    );
    systemPicker.classList.add("potential-system-switch");
    systemPicker.setAttribute("role", "group");
    systemPicker.setAttribute("aria-label", "잠재능력 종류");
    const gradeChips = Object.keys(POTENTIAL_GRADES).map((grade) =>
      chip(gradeButtonLabel(grade), state.grade === grade, () => {
        update(() => {
          if (state.grade !== grade) preferredResetMethod = null;
          state.grade = grade;
          state.rankTargetGrade = "";
          if (!displayedResetMethods(system, grade).some(
            (method) => method.id === state.resetMethod,
          )) {
            state.resetMethod = "meso";
          }
          if (!getPotentialRankUpInfo({
            system,
            method: state.resetMethod,
            grade,
          }).canRankUp) {
            state.calculationMode = "options";
          }
        }, { reload: true, normalizeTargets: true });
      }),
    );
    const gradePicker = chipRow(gradeChips);
    gradePicker.classList.add("potential-grade-picker");
    const gradePickerGroup = potentialSelectorGroup("현재 등급", gradePicker);
    const availableMethods = displayedResetMethods(system, state.grade);
    const methodChips = availableMethods.map((method) => {
      const control = chip(
        method.shortLabel,
        state.resetMethod === method.id,
        () => {
          preferredResetMethod = null;
          if (state.resetMethod === method.id) return;
          update(() => {
            state.resetMethod = method.id;
            state.rankProgressByGrade = { rare: 0, epic: 0, unique: 0 };
            if (!getPotentialRankUpInfo({
              system,
              method: method.id,
              grade: state.grade,
            }).canRankUp) {
              state.calculationMode = "options";
            }
          }, { reload: true });
        },
      );
      control.title = method.id === "meso"
        ? `${method.shortLabel} · 옵션 등장 확률은 같으며 등급 상승과 비용은 메소 재설정 기준`
        : `${method.label} 공식 옵션 등장 확률`;
      return control;
    });
    const methodPicker = element("div", "potential-reset-method");
    methodPicker.append(
      element("p", "potential-reset-method__label", "재설정 방식"),
      chipRow(methodChips),
    );

    const rankInfo = getPotentialRankUpInfo({
      system,
      method: state.resetMethod,
      grade: state.grade,
      miracle: state.miracle,
    });
    const calculationModePicker = chipRow(
      chip("옵션뽑기", state.calculationMode === "options", () => {
        if (state.calculationMode !== "options") {
          update(() => { state.calculationMode = "options"; });
        }
      }),
      chip("등급업", state.calculationMode === "rank-up", () => {
        if (state.calculationMode !== "rank-up" && rankInfo.canRankUp) {
          update(() => { state.calculationMode = "rank-up"; });
        }
      }, !rankInfo.canRankUp),
    );
    calculationModePicker.classList.add("potential-calculation-mode");
    calculationModePicker.setAttribute("role", "group");
    calculationModePicker.setAttribute("aria-label", "잠재능력 계산 종류");
    const calculationModeGroup = potentialSelectorGroup("목표", calculationModePicker, "target");
    if (!rankInfo.canRankUp) {
      calculationModePicker.lastElementChild.title = state.grade === "legendary"
        ? "레전드리는 최고 등급입니다."
        : `${activeResetMethod().label}으로 더 높은 등급에 올릴 수 없습니다.`;
    }

    const methodInfo = activeResetMethod();
    let resetCost = null;
    if (methodInfo.usesMeso) {
      try {
        resetCost = getPotentialResetCost(state.itemLevel, state.grade, system, state.resetMethod);
      } catch {
        // 입력 중 범위를 벗어난 순간에는 표지만 유지한다.
      }
    }
    const section = card(
      "장비/등급",
      row(field("부위", part)),
      row(field("장비 레벨", level)),
      systemPicker,
      gradePickerGroup,
      methodPicker,
      calculationModeGroup,
    );
    if (resetCost !== null) {
      calculationModeGroup.after(potentialResetCostPanel([{
        label: system === "regular" ? "윗잠" : "아랫잠",
        cost: resetCost,
      }]));
    }
    return section;
  }

  function rankUpTargetCard() {
    const { rankInfo, targetGrades, targetGrade, plan } = rankUpContext();
    if (!rankInfo.canRankUp || !plan) {
      return card(
        "등급업 목표",
        note(
          state.grade === "legendary"
            ? "레전드리는 최고 등급입니다."
            : `${activeResetMethod().label}으로 더 높은 등급에 올릴 수 없습니다.`,
        ),
      );
    }

    const resetProgress = resetAction("천장 초기화", () => update(() => {
      state.rankProgressByGrade = { rare: 0, epic: 0, unique: 0 };
    }), {
      className: "button--compact",
      title: "모든 등급의 현재 천장 진행을 0으로 되돌립니다.",
      key: "reset-rank-progress",
    });
    const chancePicker = chipRow(
      chip("일반 확률", !state.miracle, () => update(() => {
        state.miracle = false;
      })),
      chip("미라클 타임", state.miracle, () => update(() => {
        state.miracle = true;
      })),
    );
    chancePicker.setAttribute("role", "group");
    chancePicker.setAttribute("aria-label", "등급 상승 확률 적용 방식");
    const targetGradePicker = chipRow(
      Object.keys(POTENTIAL_GRADES).slice(1).map((grade) =>
        chip(gradeButtonLabel(grade), targetGrade === grade, () => {
          update(() => { state.rankTargetGrade = grade; });
        }, !targetGrades.includes(grade)),
      ),
    );
    targetGradePicker.setAttribute("role", "group");
    targetGradePicker.setAttribute("aria-label", "등급 상승 목표 등급");
    const progressFields = plan.stages
      .filter((stage) => stage.pity !== null)
      .map((stage) => {
        const maxProgress = stage.pity - 1;
        const control = numberControl(
          `rank-progress-${stage.fromGrade}`,
          stage.progress,
          (value) => {
            state.rankProgressByGrade[stage.fromGrade] = Math.max(
              0,
              Math.min(maxProgress, Math.round(value)),
            );
          },
          { min: "0", max: String(maxProgress) },
        );
        const progressField = field(
          `${GRADE_NAMES[stage.fromGrade]} → ${GRADE_NAMES[stage.toGrade]} 스택 (최대 ${maxProgress})`,
          control,
        );
        progressField.title = `${GRADE_NAMES[stage.fromGrade]}에서 ${GRADE_NAMES[stage.toGrade]}로 상승하는 현재 스택`;
        return progressField;
      });
    const progressRow = progressFields.length ? row(progressFields) : null;
    progressRow?.classList.add("potential-rank-progress");

    return cardWithHead(
      "등급업 목표",
      resetProgress,
      row(field("확률 적용", chancePicker)),
      row(field("목표 등급", targetGradePicker)),
      progressRow,
      plan.maximumAttempts === null
        ? note("이 재설정 방식은 등급 상승 보장 횟수가 없습니다.")
        : null,
    );
  }

  function targetCard() {
    if (state.calculationMode === "rank-up") {
      return rankUpTargetCard();
    }
    const profile = getPotentialProfile();
    const prime = usesPrimeLowerTargets();
    const targetSets = state.targetSets.map(({ targets }) => completeTargets(targets))
      .filter((targets) => targets.length);
    const showIgnoreDefenseToggle = tableState === "ready" && shouldShowPotentialIgnoreDefense({
      part: state.part, profile, targetSets,
      availableTargetTypes,
      showEquivalence: state.showEquivalence,
      fixedFirstOption: prime ? state.primeFirstOption : null,
      compareByGrade: prime && primeBasis() === "boss-attack-equivalent",
      changesResult: () => {
        if (prime && !tables[0].some(({ name }) => name === state.primeFirstOption)) return false;
        const calculationProfile = targetProfile();
        return ignoreDefenseChangesResult((enabled) => prime
          ? primeComparisonResults(targetSets, calculationProfile, primeBasis(), enabled)
          : calculateTargetSets(targetSets, calculationProfile, enabled));
      },
    });
    const ignoreDefenseToggle = showIgnoreDefenseToggle
      ? potentialIgnoreDefenseSwitch(state.includePotentialIgnoreDefense, () => update(() => {
        state.includePotentialIgnoreDefense = !state.includePotentialIgnoreDefense;
      }))
      : null;
    const setList = element("div", "option-sets");
    state.targetSets.forEach((targetSet, setIndex) => {
      if (setIndex > 0) {
        const separator = element("div", "option-set-or", "또는");
        separator.setAttribute("aria-hidden", "true");
        setList.append(separator);
      }
      setList.append(optionSetControl(targetSet, setIndex));
    });
    const addSet = element("button", "button option-set-add", "+ 옵션 세트 추가");
    addSet.type = "button";
    addSet.disabled =
      state.targetSets.length >= MAX_TARGET_SETS ||
      tableState !== "ready" ||
      availableTargetTypes.length === 0;
    addSet.title = state.targetSets.length >= MAX_TARGET_SETS
      ? `옵션 세트는 최대 ${MAX_TARGET_SETS}개까지 만들 수 있습니다.`
      : "다른 성공 조건을 추가합니다.";
    addSet.addEventListener("click", () => update(() => {
      if (state.targetSets.length >= MAX_TARGET_SETS) return;
      const targetSet = { targets: structuredClone(defaultTargets) };
      state.targetSets.push(targetSet);
      normalizeTargetSet(targetSet);
    }));
    const canShowEquivalence = isBossProfileReady();
    const equivalenceToggle = potentialEquivalenceSwitch(
      canShowEquivalence, state.showEquivalence,
      () => update(() => {
        if (!canShowEquivalence) return;
        state.showEquivalence = !state.showEquivalence;
      }),
    );
    const resetTargets = resetAction("목표 초기화", () => update(() => {
      state.targetSets = [{ targets: structuredClone(defaultTargets) }];
    }), {
      className: "button--compact",
      title: "모든 옵션 세트를 지우고 빈 세트 하나로 되돌립니다.",
      key: "reset-targets",
    });
    const targetActions = chipRow(resetTargets, equivalenceToggle, ignoreDefenseToggle);

    let presetAction = null;
    const supportsPreset = !activeResetMethod().fixedFirstLine && supportsRegularOptimalPreset({
      system,
      part: state.part,
      grade: state.grade,
    });
    if (supportsPreset) {
      const presetAttackType = profile?.attackType ?? state.attackType;
      const preset = tableState === "ready"
        ? getRegularOptimalPreset({
            system,
            part: state.part,
            grade: state.grade,
            tables,
            attackType: presetAttackType,
            includeIgnoreDefense: Boolean(state.presetIncludeIgnoreDefense),
            includePpyogong: Boolean(state.presetIncludePpyogong),
            includeNearOptimal: Boolean(state.presetIncludeNearOptimal),
            includeDropMeso: state.presetIncludeDropMeso !== false,
          })
        : null;
      const presetTargetSets = materializePresetTargetSets(preset, {
        maxTargets: MAX_TARGETS,
        maxSets: MAX_TARGET_SETS,
        availableTypes: availableTargetTypes,
      });
      const presetIsValid = Boolean(
        preset && presetTargetSets.length === preset.targetSets.length,
      );
      const isApplied = presetIsValid &&
        targetSetsEqual(state.targetSets, presetTargetSets);
      const presetName = POTENTIAL_PARTS[state.part];
      const presetAttackLabel = preset?.kind === "accessory"
        ? ""
        : presetAttackType === "magic" ? "마력 " : "공격력 ";
      const compactPresetLabel = preset
        ? `${
            preset.kind === "accessory" && preset.includesNearOptimal
              ? "정옵션 -3% "
              : `${presetAttackLabel}정옵션 `
          }${preset.targetSets.length}세트 ${isApplied ? "적용됨" : "적용"}`
        : `${presetName} 정옵션 적용`;
      const applyPreset = element(
        "button",
        "button option-preset-apply",
        compactPresetLabel,
      );
      applyPreset.type = "button";
      applyPreset.dataset.key = "regular-optimal-preset";
      applyPreset.disabled = !presetIsValid || isApplied;
      applyPreset.title = presetIsValid
        ? preset.description
        : "선택한 공식 확률표에서 정옵션을 만들 수 없습니다.";
      applyPreset.addEventListener("click", () => {
        if (!presetIsValid || isApplied) return;
        const hasConfiguredTargets = state.targetSets.some(
          (targetSet) => targetSet.targets.some((target) =>
            target.type || target.value !== ""
          ),
        );
        if (
          hasConfiguredTargets &&
          !window.confirm(
            `현재 목표 옵션을 모두 지우고 ${preset.name} ${
              preset.kind === "accessory" && preset.includesNearOptimal
                ? "정옵션 -3%"
                : "정옵션"
            } ${preset.targetSets.length}세트로 바꿀까요?`,
          )
        ) return;
        update(() => {
          state.targetSets = structuredClone(presetTargetSets);
          normalizeTargetSets();
        });
      });
      presetAction = element("div", "target-preset-actions");
      presetAction.append(applyPreset);
      if (preset?.kind === "accessory") {
        const presetOptions = element("div", "target-preset-options");
        const includeNearOptimal = toggleChip(
          "-3% 포함",
          Boolean(state.presetIncludeNearOptimal),
          () => update(() => {
            state.presetIncludeNearOptimal = !state.presetIncludeNearOptimal;
          }),
          false,
          { key: "preset-include-near-optimal" },
        );
        includeNearOptimal.title =
          "장신구 STR·DEX·INT·LUK 목표에 정옵션 -3%까지 포함합니다. Lv.250은 30%, Lv.200은 27% 이상입니다.";
        const includeDropMeso = toggleChip(
          "드메 포함",
          state.presetIncludeDropMeso !== false,
          () => update(() => {
            state.presetIncludeDropMeso = state.presetIncludeDropMeso === false;
          }),
          false,
          { key: "preset-include-drop-meso" },
        );
        includeDropMeso.title =
          "아이템 드롭률, 메소 획득량, 드롭·메획 혼합 목표를 정옵션 세트에 포함합니다.";
        presetOptions.append(includeNearOptimal, includeDropMeso);
        presetAction.append(presetOptions);
      } else if (preset?.kind === "weapon" || preset?.kind === "emblem") {
        const canToggleIgnoreDefense = Boolean(preset?.canIncludeIgnoreDefense);
        const includeIgnoreDefense = toggleChip(
          "방무 1줄 포함",
          Boolean(state.presetIncludeIgnoreDefense),
          () => update(() => {
            if (!canToggleIgnoreDefense) return;
            state.presetIncludeIgnoreDefense = !state.presetIncludeIgnoreDefense;
          }),
          !canToggleIgnoreDefense,
          { key: "preset-include-ignore-defense" },
        );
        includeIgnoreDefense.title = canToggleIgnoreDefense
          ? "방무는 최대 한 줄만 정옵션에 포함합니다."
          : "선택한 공식 확률표에서는 방무 옵션을 사용할 수 없습니다.";
        const presetOptions = element("div", "target-preset-options");
        if (preset?.canIncludePpyogong) {
          const includePpyogong = toggleChip(
            "뾰공 포함",
            Boolean(state.presetIncludePpyogong),
            () => update(() => {
              state.presetIncludePpyogong = !state.presetIncludePpyogong;
            }),
            false,
            { key: "preset-include-ppyogong" },
          );
          includePpyogong.title =
            "공/마 18% + 보공 35%, 보공 95%처럼 첫 줄의 낮은 보공 수치가 들어간 세트를 포함합니다.";
          presetOptions.append(includePpyogong);
        }
        presetOptions.append(includeIgnoreDefense);
        presetAction.append(presetOptions);
      }
    }

    return cardWithHead(
      "목표 옵션",
      targetActions,
      presetAction,
      setList,
      addSet,
    );
  }

  function manualCharacterSettings() {
    if (getPotentialProfile()) return null;
    const settings = row(
      field(
        "주스탯",
        searchableSelect(STATS, state.mainStat, (value) => update(() => {
          state.mainStat = value;
          state.attackType = value === "INT" ? "magic" : "attack";
        }), { key: "main-stat", matchInOrder: true, ariaLabel: "주스탯" }),
      ),
      field(
        "부스탯",
        searchableSelect([...STATS, { value: "none", label: "없음" }], state.subStat, (value) =>
          update(() => { state.subStat = value; }), { key: "sub-stat", matchInOrder: true }),
      ),
      field(
        "공/마 선택",
        searchableSelect(
          [{ value: "attack", label: "공격력" }, { value: "magic", label: "마력" }],
          state.attackType,
          (value) => update(() => { state.attackType = value; }),
          { key: "attack-type", matchInOrder: true, ariaLabel: "공격력 또는 마력" },
        ),
      ),
      field(
        "캐릭터 레벨",
        numberControl("character-level", state.characterLevel, (value) => {
          state.characterLevel = Math.max(1, Math.min(300, Math.round(value)));
        }, { min: "1", max: "300" }),
      ),
    );
    settings.classList.add("profile-manual-settings");
    return settings;
  }

  function completeTargets(targets, prime = usesPrimeLowerTargets()) {
    return mergePotentialTargets(targets.flatMap((target, index) =>
      isCompletePotentialTarget(target) && (!prime || index > 0)
        ? [{ type: target.type, value: target.value }] : []));
  }

  function targetSetsEqual(left, right) {
    const signature = (targetSets) => targetSets
      .map((targetSet) => completeTargets(targetSet.targets)
        .map((target) => `${target.type}:${Number(target.value)}`)
        .sort()
        .join("|"))
      .filter(Boolean)
      .sort();
    return JSON.stringify(signature(left)) === JSON.stringify(signature(right));
  }

  function targetSetSummary(targets) {
    return targets.map(targetSummary).join(" + ");
  }

  function normalizedPresetTargetSets(rawSets) {
    if (!Array.isArray(rawSets)) return [];
    return rawSets.slice(0, MAX_TARGET_SETS).map((rawSet) => {
      const rawTargets = Array.isArray(rawSet)
        ? rawSet
        : Array.isArray(rawSet?.targets)
          ? rawSet.targets
          : [];
      const targets = rawTargets.slice(0, MAX_TARGETS).map((target) => ({
        type: typeof target?.type === "string" ? target.type : "",
        value: target?.value ?? "",
      }));
      while (targets.length < MAX_TARGETS) {
        targets.push({ type: "", value: "" });
      }
      return { targets };
    });
  }

  function presetTargetSummary(targetSets, prime) {
    return normalizedPresetTargetSets(targetSets)
      .map((targetSet) => completeTargets(targetSet.targets, prime))
      .filter((targets) => targets.length > 0)
      .map(targetSetSummary)
      .join(" 또는 ");
  }

  function currentExpectationSnapshot(targetSets) {
    if (tableState !== "ready" || !tables || targetSets.length === 0) return null;
    const profile = targetProfile();
    try {
      const result = usesPrimeLowerTargets()
        ? primeComparisonResults(targetSets, profile, primeBasis()).prime
        : calculateTargetSets(targetSets, profile);
      const expectedCost = result.expectedCost;
      if (!Number.isFinite(result?.expectedResets) && !result?.dependsOnFirstLine) return null;
      return {
        expectedResetsRange: result.dependsOnFirstLine ? result.expectedResetsRange : null,
        expectedCostRange: result.dependsOnFirstLine ? result.expectedCostRange : null,
        expectedCost: Number.isFinite(expectedCost) ? expectedCost : null,
        expectedResets: result.expectedResets,
        probability: Number.isFinite(result.probability)
          ? result.probability
          : null,
        savedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

  function savedExpectationText(expectation, method) {
    if (expectation?.expectedResetsRange) {
      const cost = method.usesMeso && expectation.expectedCostRange
        ? ` · ${formatRange(expectation.expectedCostRange.map((value) => value ?? Infinity), formatMeso)}`
        : "";
      return `저장 당시 평균 큐브 · ${formatRange(expectation.expectedResetsRange.map((value) => value ?? Infinity), formatAttempts)}${cost}`;
    }
    if (method.usesMeso && Number.isFinite(expectation?.expectedCost)) {
      return `저장 당시 기댓값 · ${formatMeso(expectation.expectedCost)}`;
    }
    if (Number.isFinite(expectation?.expectedResets)) {
      return `저장 당시 평균 ${method.usesMeso ? "재설정" : "큐브"} · ${formatAttempts(expectation.expectedResets)}`;
    }
    return "저장 당시 기댓값 미저장";
  }

  function savedTargetPresetCard() {
    const currentTargetSets = state.targetSets
      .map((targetSet) => completeTargets(targetSet.targets))
      .filter((targets) => targets.length > 0);
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.maxLength = 32;
    nameInput.placeholder = "프리셋 이름 (선택)";
    nameInput.dataset.key = "target-preset-name";
    nameInput.setAttribute("aria-label", "저장할 목표 프리셋 이름");

    const saveButton = element("button", "button target-preset-library__save", "현재 목표 저장");
    saveButton.type = "button";
    saveButton.disabled =
      currentTargetSets.length === 0 ||
      tableState !== "ready" ||
      savedTargetPresets.length >= MAX_SAVED_TARGET_PRESETS;
    saveButton.title = currentTargetSets.length === 0
      ? "수치를 입력한 목표 옵션이 필요합니다."
      : tableState !== "ready"
        ? "확률표를 불러온 뒤 저장할 수 있습니다."
        : savedTargetPresets.length >= MAX_SAVED_TARGET_PRESETS
          ? `목표 프리셋은 최대 ${MAX_SAVED_TARGET_PRESETS}개까지 저장할 수 있습니다.`
          : "현재 장비·등급·재설정 방식과 목표 옵션 및 기댓값을 브라우저에 저장합니다.";

    const saveCurrent = () => {
      if (saveButton.disabled) return;
      const summary = currentTargetSets.map(targetSetSummary).join(" 또는 ");
      const requestedName = nameInput.value.trim();
      const expectation = currentExpectationSnapshot(currentTargetSets);
      savedTargetPresets.unshift({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: requestedName || `${POTENTIAL_PARTS[state.part]} · ${summary}`,
        part: Number(state.part),
        itemLevel: Math.round(state.itemLevel),
        grade: state.grade,
        resetMethod: state.resetMethod,
        ...(activeResetMethod().fixedFirstLine ? {
          primeTargetMode: "sum",
          primeFirstOption: state.primeFirstOption,
        } : {}),
        mainStat: state.mainStat,
        subStat: state.subStat,
        attackType: state.attackType,
        characterLevel: Math.round(state.characterLevel),
        includePotentialIgnoreDefense: state.includePotentialIgnoreDefense,
        primeBasis: state.primeBasis,
        targetSets: structuredClone(state.targetSets),
        expectation,
        savedAt: new Date().toISOString(),
      });
      savedTargetPresets = savedTargetPresets.slice(0, MAX_SAVED_TARGET_PRESETS);
      persistTargetPresets();
      render();
    };
    saveButton.addEventListener("click", saveCurrent);
    nameInput.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      saveCurrent();
    });

    const form = element("div", "target-preset-library__form");
    form.append(nameInput, saveButton);
    const list = element("div", "target-preset-library__list");
    if (savedTargetPresets.length === 0) {
      list.append(
        element(
          "p",
          "target-preset-library__empty",
          "저장된 목표 프리셋이 없습니다.",
        ),
      );
    } else {
      savedTargetPresets.forEach((preset) => {
        const method = (() => {
          try {
            return getPotentialResetMethod(system, preset.resetMethod ?? "meso");
          } catch {
            return getPotentialResetMethod(system, "meso");
          }
        })();
        const summary = presetTargetSummary(preset.targetSets, Boolean(method.fixedFirstLine));
        const item = element("article", "target-preset-library__item");
        const copy = element("div", "target-preset-library__copy");
        copy.append(
          element("strong", "target-preset-library__name", preset.name),
          element(
            "span",
            "target-preset-library__meta",
            `${POTENTIAL_PARTS[preset.part] ?? "장비"} · Lv.${preset.itemLevel} · ${GRADE_NAMES[preset.grade] ?? preset.grade} · ${method.label}`,
          ),
          element(
            "span",
            "target-preset-library__targets",
            summary || "목표 옵션 없음",
          ),
          element(
            "span",
            "target-preset-library__expectation",
            savedExpectationText(preset.expectation, method),
          ),
        );
        const loadButton = element("button", "button target-preset-library__load", "불러오기");
        loadButton.type = "button";
        loadButton.addEventListener("click", () => {
          const targetSets = normalizedPresetTargetSets(preset.targetSets);
          if (targetSets.length === 0) return;
          update(() => {
            preferredResetMethod = null;
            const part = Number(preset.part);
            const itemLevel = Math.max(0, Math.min(250, Math.round(preset.itemLevel)));
            if (part !== state.part || itemLevel !== state.itemLevel) state.primeFirstOption = "";
            state.part = part;
            state.itemLevel = itemLevel;
            state.grade = Object.hasOwn(POTENTIAL_GRADES, preset.grade)
              ? preset.grade
              : "legendary";
            const presetMethod = preset.resetMethod ?? "meso";
            state.resetMethod = displayedResetMethods(system, state.grade)
              .some((candidate) => candidate.id === presetMethod)
                ? presetMethod
                : "meso";
            if (state.resetMethod === "prime") {
              state.primeFirstOption = preset.primeFirstOption ?? "";
            }
            state.mainStat = preset.mainStat ?? state.mainStat;
            state.subStat = preset.subStat ?? state.subStat;
            state.attackType = preset.attackType ?? state.attackType;
            state.characterLevel = preset.characterLevel ?? state.characterLevel;
            state.includePotentialIgnoreDefense = preset.includePotentialIgnoreDefense ?? true;
            state.primeBasis = preset.primeBasis ?? "options";
            state.rankProgressByGrade = { rare: 0, epic: 0, unique: 0 };
            state.rankTargetGrade = "";
            state.targetSets = targetSets;
          }, { reload: true });
        });
        const removeButton = element("button", "icon-button target-preset-library__remove", "×");
        removeButton.type = "button";
        removeButton.title = `${preset.name} 삭제`;
        removeButton.setAttribute("aria-label", `${preset.name} 삭제`);
        removeButton.addEventListener("click", () => {
          savedTargetPresets = savedTargetPresets.filter(
            (saved) => saved.id !== preset.id,
          );
          persistTargetPresets();
          render();
        });
        const actions = element("div", "target-preset-library__actions");
        actions.append(loadButton, removeButton);
        item.append(copy, actions);
        list.append(item);
      });
    }

    const section = card("저장된 목표 프리셋", form, list);
    section.classList.add("target-preset-library");
    return section;
  }

  function targetProfile() {
    return getCalculationProfile({
      mainStat: state.mainStat,
      subStat: state.subStat,
      attackType: state.attackType,
      characterLevel: state.characterLevel,
    }, { capability: "potentialEquivalence" });
  }

  function targetCalculationOptions(targetSets, profile, includeDefense = state.includePotentialIgnoreDefense) {
    return {
      system,
      grade: state.grade,
      resetMethod: state.resetMethod,
      itemLevel: Math.round(state.itemLevel),
      targetSets: targetSets.map((targets) =>
        targets.map((target) => ({
          targetType: target.type,
          target: Number(target.value),
        })),
      ),
      ...potentialBossCalculationOptions(profile, state.part, includeDefense),
    };
  }

  function calculateTargetSets(targetSets, profile, includeDefense) {
    return calculateExpected(targetCalculationOptions(targetSets, profile, includeDefense), { tables });
  }

  function primeComparisonResults(targetSets, profile, basis, includeDefense) {
    return comparePrime({
      ...targetCalculationOptions(targetSets, profile, includeDefense),
      fixedFirstOption: state.primeFirstOption,
      basis,
    }, { tables });
  }

  function primeReachChanceSection(prime, label) {
    const formatCubeCount = (count) => Number.isFinite(count)
      ? count.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "개"
      : "도달 불가";
    const comparison = createReachComparison([
      { label: label + " 사용량", average: formatCubeCount(prime.expectedResets) },
    ]);
    return createReachChanceControl({
      id: toolId + "-prime-target-chance-range",
      value: state.targetChancePercent,
      min: MIN_TARGET_CHANCE, max: MAX_TARGET_CHANCE,
      average: state.targetChanceAverage,
      averageValue: calculateGeometricMeanChance(prime.probability) * 100,
      resetTitle: "평균 큐브 사용량 기준으로 봅니다.",
      rangeKey: "target-chance-range", numberKey: "target-chance-number",
      comparison: comparison.node,
      normalize: normalizePotentialTargetChance,
      onChange: (value, { average }) => {
        state.targetChanceAverage = average;
        if (average) {
          comparison.update(null);
          return;
        }
        state.targetChancePercent = value;
        comparison.update(value, formatCubeCount(calculateResetsForChance(prime.probability, value / 100)));
      },
      onCommit: persist,
    });
  }

  function appendPrimeComparison(section, activeTargetSets, profile, equipment) {
    if (!tables[0].some(({ name }) => name === state.primeFirstOption)) {
      section.append(element("div", "result-empty", "목표 옵션에서 현재 첫 줄을 선택해 주세요."));
      return;
    }
    const basis = primeBasis();
    const picker = chipRow(
      chip("선택한 옵션", basis === "options", () => update(() => { state.primeBasis = "options"; })),
      chip(getPotentialTargetInfo(bossTargetType()).label, basis !== "options",
        () => update(() => { state.primeBasis = "boss-equivalent"; }), !isBossProfileReady(),
        { key: "prime-basis-boss-equivalent" }),
    );
    picker.lastElementChild.title = isBossProfileReady()
      ? "현재 캐릭터의 능력치로 목표 옵션을 환산해 비교합니다."
      : "내 캐릭터 정보를 불러오면 사용할 수 있습니다.";
    picker.setAttribute("role", "group");
    picker.classList.add("prime-comparison-basis");
    picker.setAttribute("aria-label", "적정가 비교 기준");
    const targetSets = activeTargetSets.map(({ targets }) => targets);
    const { meso, prime, breakEvenPrice, equivalentTargetSets, ignoreFirstLine } =
      primeComparisonResults(targetSets, profile, basis);
    const label = activeResetMethod().shortLabel;
    const reachable = Number.isFinite(prime.expectedResets);
    const price = breakEvenPrice === null ? "계산 불가"
      : breakEvenPrice < 0 ? "메소 재설정이 유리"
        : `약 ${formatMesoPreciseMan(breakEvenPrice)}`;
    section.append(
      ...(reachable ? [primeReachChanceSection(prime, label)] : []),
      picker,
      metricGrid(metric(label + " 1개 적정가", price)),
    );
    if (equivalentTargetSets) {
      for (const [index, conditions] of equivalentTargetSets.entries()) {
        const targetNumber = activeTargetSets[index].number;
        const summary = conditions.map(({ targetType, target }) => targetSummary({
          type: targetType, value: Number(target.toFixed(4)),
        })).join(" + ");
        const comparisonTarget = element("details", "prime-comparison-target");
        comparisonTarget.dataset.detailsKey = `prime-comparison-target-${targetNumber}`;
        const heading = element("summary", "result__line");
        const value = element("span", "prime-comparison-target__value", summary);
        const info = element("span", "prime-comparison-target__info", "i");
        info.setAttribute("aria-hidden", "true");
        value.append(info);
        heading.append(element("span", "", `세트 ${targetNumber} 환산 목표`), value);
        comparisonTarget.append(heading, note(
          `메소 재설정은 세 줄을 모두 다시 뽑아 이 목표를 달성하는 평균 비용을 계산합니다. ${label}의 평균 비용은 현재 첫 줄을 고정한 상태에서 같은 목표를 계산합니다.`,
          "prime-comparison-target__note",
        ));
        section.append(comparisonTarget);
      }
    }
    section.append(resultLine("메소 재설정 평균 비용", Number.isFinite(meso.expectedCost)
      ? formatMeso(meso.expectedCost) : "도달 불가"));
    if (!reachable) {
      section.append(note(`${label}로 현재 첫 줄을 유지하면 선택한 목표에 도달할 수 없습니다.`));
    }
    const successSets = equivalentTargetSets
      ? activeTargetSets.map(({ number }, index) => ({
        number,
        targets: equivalentTargetSets[index].map(({ targetType, target }) => ({
          type: targetType, value: target,
        })),
      }))
      : activeTargetSets;
    section.append(
      successConditions(successSets, profile, { fixedFirstOption: state.primeFirstOption, ignoreFirstLine }),
      resultLine("장비", equipment),
    );
    if (basis === "options") {
      section.append(note(
        "메소 재설정도 현재 첫 줄과 같은 옵션·수치 이상, 그리고 아래 두 줄 목표를 기준으로 비교합니다.",
        "fine-print",
      ));
    }
  }

  function formatOptionGrade(value) {
    return Number(value).toLocaleString("ko-KR", {
      maximumFractionDigits: 4,
    });
  }

  function targetSuccessCondition(targets, profile, setNumber, primeOptions) {
    const statEquivalent = targets.length === 1 && targets[0].type === "stat-equivalent";
    const bossGrade = targets.find(({ type }) => isBossPotentialTarget(type));
    const threshold = Number(targets[0].value);
    const title = statEquivalent
      ? `주스탯 ${formatGrade(threshold)}%급 이상 조합`
      : `${targetSetSummary(targets)} 이상 조합`;
    const combinationOptions = {
      tables,
      limit: MAX_STAT_EQUIVALENT_COMBINATIONS,
      sortDirection: state.statEquivalentSortDirection,
    };
    const result = statEquivalent && !primeOptions.fixedFirstOption
      ? getStatEquivalentSuccessCombinations({
        ...combinationOptions,
        target: threshold,
        profile,
      })
      : getPotentialSuccessCombinations({
        ...combinationOptions,
        ...primeOptions,
        ...potentialBossCalculationOptions(profile, state.part, state.includePotentialIgnoreDefense),
        targets: targets.map(({ type, value }) => ({ targetType: type, target: Number(value) })),
      });
    return potentialSuccessCombinationList({
      title,
      setNumber,
      result,
      fixedFirstOption: primeOptions.fixedFirstOption,
      combinationProbabilities: getPotentialCombinationProbabilities({
        tables,
        fixedFirstOption: primeOptions.fixedFirstOption,
        combinations: result.combinations,
      }),
      ...(statEquivalent ? {
        formatTotal: ({ score, scores }) => `${formatOptionGrade(score ?? scores[0])}%급`,
        emptyMessage: `현재 확률표에는 ${formatGrade(threshold)}%급 이상이 되는 옵션 조합이 없습니다.`,
      } : bossGrade ? {
        formatTotal: ({ scores }) => targetSummary({
          type: bossGrade.type,
          value: formatOptionGrade(scores[result.conditions.findIndex(({ targetType }) => targetType === bossGrade.type)]),
        }),
      } : {}),
    });
  }

  function successConditions(targetSets, profile, primeOptions = {}) {
    const list = element("div", "success-conditions");
    targetSets.forEach((targetSet, index) => {
      if (index > 0) list.append(element("span", "success-conditions__or", "또는"));
      const item = element("div", "success-condition");
      item.classList.add("success-condition--stat-equivalent");
      item.append(targetSuccessCondition(targetSet.targets, profile, targetSet.number, primeOptions));
      list.append(item);
    });
    const node = details("성공 조건 보기", list);
    node.dataset.detailsKey = "success-conditions";
    node.open = state.successConditionsOpen;
    node.addEventListener("toggle", () => {
      state.successConditionsOpen = node.open;
      persist();
    });

    const sortControls = chipRow(
      chip(
        "오름차순",
        state.statEquivalentSortDirection === "asc",
        () => update(() => {
          state.statEquivalentSortDirection = "asc";
        }),
        false,
        { key: "stat-equivalent-sort-asc" },
      ),
      chip(
        "내림차순",
        state.statEquivalentSortDirection === "desc",
        () => update(() => {
          state.statEquivalentSortDirection = "desc";
        }),
        false,
        { key: "stat-equivalent-sort-desc" },
      ),
    );
    sortControls.classList.add("success-condition-sort");
    sortControls.setAttribute("role", "group");
    sortControls.setAttribute("aria-label", "성공 조건 정렬");

    const panel = element("div", "success-conditions-panel");
    panel.append(node, sortControls);
    return panel;
  }

  function formatRange(values, format) {
    const min = Math.min(...values);
    const max = Math.max(...values);
    return min === max ? format(min) : `${format(min)} ~ ${format(max)}`;
  }

  function reachChanceSection(result, methodInfo) {
    const hasCost = methodInfo.usesMeso && result.resetCost !== null;
    const expectedCounts = result.dependsOnFirstLine ? result.expectedResetsRange : [result.expectedResets];
    const comparison = createReachComparison([
      { label: methodInfo.usesMeso ? "재설정 횟수" : "큐브 사용량", average: formatRange(expectedCounts, formatAttempts) },
      ...(hasCost ? [{ label: "비용", average: formatRange(
        result.dependsOnFirstLine ? result.expectedCostRange : [result.expectedCost], formatMeso,
      ) }] : []),
    ]);
    const averageChance = result.dependsOnFirstLine ? null : calculateGeometricMeanChance(result.probability);
    const control = createReachChanceControl({
      id: `${toolId}-target-chance-range`,
      value: state.targetChancePercent,
      min: MIN_TARGET_CHANCE, max: MAX_TARGET_CHANCE,
      average: state.targetChanceAverage,
      averageValue: averageChance === null ? null : averageChance * 100,
      averagePlaceholder: result.dependsOnFirstLine ? "범위" : "—",
      resetTitle: methodInfo.usesMeso
        ? "평균 재설정 횟수와 비용 기준으로 봅니다."
        : "평균 큐브 사용 횟수 기준으로 봅니다.",
      rangeKey: "target-chance-range", numberKey: "target-chance-number",
      comparison: comparison.node,
      normalize: normalizePotentialTargetChance,
      onChange: (value, { average }) => {
        state.targetChanceAverage = average;
        if (average) {
          comparison.update(null);
          return;
        }
        state.targetChancePercent = value;
        const probabilities = result.dependsOnFirstLine ? result.probabilityRange : [result.probability];
        const counts = probabilities.map((p) => calculateResetsForChance(p, value / 100));
        comparison.update(value, formatRange(counts, formatAttempts), hasCost
          ? formatRange(counts, (count) => Number.isFinite(count)
            ? formatMeso(count * result.resetCost) : "도달 불가")
          : null);
      },
      onCommit: persist,
    });
    if (result.dependsOnFirstLine) control.append(note(
      methodInfo.usesMeso
        ? "첫 줄에 따라 평균이 달라 하나의 평균 도달 확률로 표시할 수 없습니다. 확률을 직접 입력하면 횟수·비용 범위를 확인할 수 있습니다."
        : "첫 줄에 따라 평균 도달 확률이 달라집니다. 확률을 직접 입력하면 큐브 사용 횟수 범위를 확인할 수 있습니다.",
    ));
    return control;
  }

  function rankUpReachChanceSection(plan, methodInfo, onSelectionChange) {
    const hasCost = methodInfo.usesMeso && plan.expectedCost !== null;
    const comparison = createReachComparison([
      { label: methodInfo.usesMeso ? "재설정 횟수" : "큐브 사용량", average: formatAttempts(plan.expectedAttempts) },
      ...(hasCost ? [{ label: "비용", average: formatMeso(plan.expectedCost) }] : []),
    ]);
    const averageChance = calculatePotentialRankUpChanceWithinBudget(plan,
      hasCost ? plan.expectedCost : plan.expectedAttempts, { attempts: !hasCost }) * 100;
    return createReachChanceControl({
      id: `${toolId}-rank-up-target-chance-range`,
      value: state.targetChancePercent,
      min: MIN_TARGET_CHANCE, max: MAX_TARGET_CHANCE,
      average: state.targetChanceAverage,
      averageValue: averageChance,
      resetTitle: methodInfo.usesMeso
        ? "평균 재설정 횟수와 비용 기준으로 봅니다."
        : "평균 큐브 사용 횟수 기준으로 봅니다.",
      rangeKey: "rank-up-target-chance-range", numberKey: "rank-up-target-chance-number",
      comparison: comparison.node,
      normalize: normalizePotentialTargetChance,
      onChange: (value, { average }) => {
        state.targetChanceAverage = average;
        if (average) comparison.update(null);
        else {
          state.targetChancePercent = value;
          const reach = calculatePotentialRankUpReachForChance(plan, value / 100);
          comparison.update(value, formatAttempts(reach.attempts), hasCost ? formatMeso(reach.cost) : null);
        }
        const label = average ? "평균" : formatReachChanceHeading(value);
        onSelectionChange({ chance: value / 100, average, label });
      },
      onCommit: persist,
    });
  }

  function resultCard() {
    if (state.calculationMode === "rank-up") {
      const section = createResultCard("기댓값");
      const { rankInfo, targetGrade, plan } = rankUpContext();
      if (!rankInfo.canRankUp || !plan) {
        section.append(
          element(
            "div",
            "result-empty",
            state.grade === "legendary"
              ? "레전드리는 최고 등급입니다."
              : "선택한 방식으로 더 높은 등급에 올릴 수 없습니다.",
          ),
        );
        return section;
      }
      const methodInfo = activeResetMethod();
      const stageDetails = details("단계별 기댓값");
      stageDetails.dataset.detailsKey = "rank-up";
      const stageRows = plan.stages.map((stage) => {
        const line = resultLine(`${GRADE_NAMES[stage.fromGrade]} → ${GRADE_NAMES[stage.toGrade]}`, "-");
        stageDetails.append(line);
        return { stage, line };
      });
      const stageNote = note(methodInfo.usesMeso
        ? "각 단계에 선택한 확률을 각각 적용합니다. 단계별 비용의 합은 전체 목표 도달 비용과 다를 수 있습니다."
        : "각 단계에 선택한 확률을 따로 적용합니다.");
      stageDetails.append(stageNote);
      const updateStages = ({ chance, average, label }) => {
        for (const { stage, line } of stageRows) {
          const reach = average ? { attempts: stage.expectedAttempts, cost: stage.expectedCost }
            : calculatePotentialRankUpReachForChance({ stages: [stage] }, chance);
          line.lastElementChild.textContent = [label, formatAttempts(reach.attempts),
            methodInfo.usesMeso && reach.cost !== null ? formatMeso(reach.cost) : null,
          ].filter(Boolean).join(" · ");
        }
        stageNote.hidden = average;
      };
      section.append(
        rankUpReachChanceSection(plan, methodInfo, updateStages),
        resultLine(
          "목표 등급",
          `${GRADE_NAMES[state.grade]} → ${GRADE_NAMES[targetGrade]}`,
          true,
        ),
        resultLine("재설정 방식", methodInfo.label),
        resultLine("확률 적용", state.miracle ? "미라클 타임" : "일반 확률"),
      );
      if (plan.maximumAttempts !== null) {
        section.append(
          resultLine("목표까지 천장 상한", `${plan.maximumAttempts}회`),
        );
      }
      section.append(
        stageDetails,
        note(
          methodInfo.usesMeso
            ? "각 등급의 현재 천장 진행과 등급별 재설정 비용을 따로 반영한 합산 기댓값입니다."
            : "각 등급의 현재 천장 진행을 반영한 합산 기댓값입니다.",
          "fine-print",
        ),
      );
      return section;
    }
    const section = createResultCard("기댓값");
    const activeTargetSets = state.targetSets
      .map((targetSet, index) => ({
        number: index + 1,
        targets: completeTargets(targetSet.targets),
      }))
      .filter((targetSet) => targetSet.targets.length > 0);
    const targetSets = activeTargetSets.map((targetSet) => targetSet.targets);
    if (targetSets.length === 0) {
      section.append(emptyTargetPrompt());
      return section;
    }
    if (tableState !== "ready" || !tables) {
      const empty = element("div", "result-empty", tableMessage);
      empty.dataset.tone = tableState === "error" ? "error" : "";
      section.append(empty);
      return section;
    }

    const incompatibleTarget = state.targetSets.some(({ targets }) => targets.some((target, index) =>
      target.type && !(usesPrimeLowerTargets() && index === 0) &&
      !targetTypesForRow(targets, index).includes(target.type)
    ));
    if (incompatibleTarget) {
      section.append(element("div", "result-empty", "현재 재설정 방식에서 사용할 수 없는 목표 옵션이 있습니다. 목표 옵션을 변경해 주세요."));
      return section;
    }

    const profile = targetProfile();
    const equipment = `${POTENTIAL_PARTS[state.part]} · Lv.${state.itemLevel} · ${GRADE_NAMES[state.grade]}`;
    const usesStatConversion = targetSets.some((targets) =>
      targets.some((target) => target.type === "stat-equivalent"),
    );

    let result;
    try {
      if (usesPrimeLowerTargets()) {
        appendPrimeComparison(section, activeTargetSets, profile, equipment);
        return section;
      }
      result = calculateTargetSets(targetSets, profile);
    } catch (error) {
      section.append(element("div", "result-empty", error?.message || "계산할 수 없습니다."));
      return section;
    }
    const methodInfo = activeResetMethod();
    section.append(
      reachChanceSection(result, methodInfo),
      successConditions(activeTargetSets, profile),
      resultLine("장비", equipment),
    );
    if (usesStatConversion) {
      section.append(
        resultLine("환산 기준", profile.source === "character" ? `${profile.character?.name ?? "내 캐릭터"}` : "기본 환산값"),
      );
    }

    return section;
  }

  function render() {
    const equipment = equipmentCard();
    const targets = targetCard();
    const profile = characterProfileCard({
      extraContent: manualCharacterSettings(),
      collapseReferenceDetails: true,
      equipmentMetric: system,
    });
    profile.classList.add("calculator-profile");
    const results = [resultCard()];
    if (state.calculationMode === "options") results.push(savedTargetPresetCard());
    const grid = potentialCalculatorLayout({
      equipment, targets, extraControls: [profile], results,
    });
    renderWithFocus(root, [grid]);
  }

  render();
  ensureTables();
  return () => {
    disposed = true;
    requestId += 1;
    profileUnsubscribe();
  };
}

export function mountPotentialCalculator({ system: initialSystem = "regular" } = {}) {
  let cleanup = null;
  const switchSystem = (requestedSystem, switchedSettings) => {
    const system = ["additional", "combined"].includes(requestedSystem)
      ? requestedSystem
      : "regular";
    cleanup?.();
    const canonical = new URL("../potential/", window.location.href);
    if (system !== "regular") canonical.searchParams.set("system", system);
    canonical.hash = window.location.hash;
    window.history.replaceState(window.history.state, "", canonical);
    cleanup = system === "combined"
      ? mountCombinedPotentialSystem({ onSystemChange: switchSystem })
      : mountPotentialSystem({ system, onSystemChange: switchSystem, switchedSettings });
  };

  renderToolNav(document.querySelector("#toolnav"), "potential");
  switchSystem(initialSystem);
  window.addEventListener("pagehide", () => cleanup?.(), { once: true });
}
