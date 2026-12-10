import { createPetMeanChanceRequest } from "../shared/pet-mean-chance-request.js";
import { calculatorStorage, registerResultShare } from "../shared/result-share-state.js";
import {
  PET_PROBABILITIES,
  calculatePetExpectation,
  getPetiteRouteProbability,
} from "maple-core/pet";
import { renderToolNav } from "../shared/shell.js";
import { chip, field, numberInput } from "../shared/ui.js";
import {
  card,
  cardWithHead,
  chipRow,
  createReachChanceControl,
  element,
  metric,
  metricGrid,
  renderWithFocus,
  resetAction,
  resultCard as createResultCard,
  resultLine,
  row,
} from "../shared/calculator-ui.js";
import {
  DEFAULT_PET_TARGET_CHANCE_PERCENT,
  MAX_PET_TARGET_CHANCE_PERCENT,
  MIN_PET_TARGET_CHANCE_PERCENT,
  calculatePetTargetChanceProjection,
  normalizePetTargetChance,
} from "../shared/pet-target-chance.js";

renderToolNav(document.querySelector("#toolnav"), "pet");

const STORAGE_KEY = "maplestarforce:pet:v3";
const LEGACY_STORAGE_KEY = "maplestarforce:pet:v2";
const MESO = 100_000_000;
const WONDER_BERRY_BUNDLE_SIZE = 11;
const TARGET_CHANCE_DEBOUNCE_MS = 220;
const PERCENTILE_VIEW_CACHE_LIMIT = 32;
const percentileViewCache = new Map();
let percentileWorker = null;
let percentilePendingKey = "";
let percentileErrorKey = "";
let percentileErrorMessage = "";
let percentileRequestId = 0;
const meanChanceRequest = createPetMeanChanceRequest(() => refreshResult());
const defaults = {
  targetCount: 1,
  wonderBlackEvent: false,
  wonderBlackEventIncreasePercent: 20,
  wonderBerryCashPurchaseAllowed: false,
  outputTradeability: "untradeable",
  wonderBerryBundleMaplePoints: 54_000,
  wonderBerryAuctionBundleEokPrice: "",
  lunaCrystalMaplePoints: 3_900,
  wonderBlackEokPrice: "",
  lunaSweetEokPrice: "",
  mesoMarketMaplePointsPerEok: 2_000,
  cashWonPerEok: "",
  lunaDreamEokPrice: "",
  lunaKeyEokPrice: "",
  auctionFeeRate: 0.05,
  resultUnit: "won",
  resultMode: "average",
  targetChancePercent: DEFAULT_PET_TARGET_CHANCE_PERCENT,
};

function normalizeTargetCount(value) {
  const numeric = Math.round(Number(value));
  return Number.isInteger(numeric) && numeric >= 1 && numeric <= 3
    ? numeric
    : 1;
}

function normalizeOutputTradeability(value) {
  return value === "tradeable" ? "tradeable" : "untradeable";
}

function loadState() {
  try {
    const current = JSON.parse(calculatorStorage.getItem(STORAGE_KEY));
    const legacy = current && typeof current === "object"
      ? null
      : JSON.parse(calculatorStorage.getItem(LEGACY_STORAGE_KEY));
    const saved = current && typeof current === "object"
      ? current
      : legacy && typeof legacy === "object"
        ? {
            ...legacy,
            wonderBerryBundleMaplePoints:
              legacy.wonderBerryBundlePrice ??
              defaults.wonderBerryBundleMaplePoints,
            lunaCrystalMaplePoints:
              legacy.lunaCrystalPrice ?? defaults.lunaCrystalMaplePoints,
            mesoMarketMaplePointsPerEok:
              legacy.maplePointsPerEok ??
              defaults.mesoMarketMaplePointsPerEok,
            cashWonPerEok: "",
            resultUnit:
              legacy.resultUnit === "meso" ? "meso" : "won",
          }
        : null;
    const loaded = saved && typeof saved === "object"
      ? { ...defaults, ...saved }
      : { ...defaults };
    loaded.targetChancePercent = normalizePetTargetChance(
      loaded.targetChancePercent,
    );
    loaded.targetCount = normalizeTargetCount(loaded.targetCount);
    loaded.resultUnit = ["won", "maple-point", "meso"].includes(
        loaded.resultUnit,
      )
      ? loaded.resultUnit
      : defaults.resultUnit;
    loaded.resultMode = loaded.resultMode === "chance"
      ? "chance"
      : "average";
    loaded.outputTradeability = saved &&
        Object.hasOwn(saved, "outputTradeability")
      ? normalizeOutputTradeability(saved.outputTradeability)
      : saved && Number(saved.wonderBerryAuctionBundleEokPrice) > 0
        ? "tradeable"
        : defaults.outputTradeability;
    return Object.fromEntries(
      Object.keys(defaults).map((key) => [key, loaded[key]]),
    );
  } catch {
    return { ...defaults };
  }
}

const state = loadState();
const root = document.querySelector("#tool");

function save() {
  try {
    calculatorStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // 저장을 막은 브라우저에서도 현재 계산은 계속한다.
  }
}

function update(mutator) {
  mutator();
  save();
  render();
}

function refreshResult() {
  const eventDescription = root.querySelector(".pet-black-event__description");
  if (eventDescription) eventDescription.textContent = state.wonderBlackEvent
    ? `ON ${(9.96 * (1 + state.wonderBlackEventIncreasePercent / 100)).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`
    : "OFF 9.96%";

  const result = root.querySelector(".calculator-result");
  if (!result) return;
  renderWithFocus(result, [resultCard()]);
  placePurchaseGuide();
}

function refreshResultContent() {
  const content = root.querySelector(".pet-result-content");
  if (!content) {
    refreshResult();
    return;
  }
  const freshCard = resultCard();
  const freshContent = freshCard.querySelector(".pet-result-content");
  if (!freshContent) {
    refreshResult();
    return;
  }
  renderWithFocus(content, [...freshContent.childNodes]);
  placePurchaseGuide();
}

function placePurchaseGuide() {
  const slot = root.querySelector(".pet-purchase-guide-slot");
  if (!slot) return;
  const guide = root.querySelector(
    ".calculator-result .pet-purchase-threshold",
  );
  slot.replaceChildren(...(guide ? [guide] : []));
}

function num(key, options = {}) {
  const input = numberInput(
    state[key],
    (value) => {
      state[key] = value;
      save();
      // 숫자를 입력할 때 왼쪽 입력칸까지 다시 만들면 `0.` 단계가 `0`으로
      // 정규화되어 0.8 같은 소수를 끝까지 입력할 수 없다. 결과만 갱신해
      // 브라우저가 사용자가 입력 중인 문자열과 커서를 그대로 유지하게 한다.
      refreshResult();
    },
    options,
  );
  input.dataset.key = key;
  return input;
}

function setChoice(key, value) {
  update(() => {
    state[key] = value;
  });
}

function resetButton() {
  return resetAction("초기화", () => update(() => {
    for (const key of [
      "wonderBerryBundleMaplePoints", "wonderBerryAuctionBundleEokPrice",
      "lunaCrystalMaplePoints", "wonderBlackEokPrice", "lunaSweetEokPrice",
      "mesoMarketMaplePointsPerEok", "cashWonPerEok", "lunaDreamEokPrice",
      "lunaKeyEokPrice", "auctionFeeRate",
    ]) state[key] = defaults[key];
  }), { key: "reset-pet-costs", title: "시세와 판매 수수료만 기본값으로 되돌립니다." });
}

function formatCount(value, unit = "회", fractionDigits = null) {
  if (!Number.isFinite(value)) return "계산 불가";
  const digits = fractionDigits ?? (value < 10 ? 2 : 1);
  return `${value.toLocaleString("ko-KR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}${unit}`;
}

function formatWon(value) {
  if (!Number.isFinite(value)) return "계산 불가";
  if (Math.abs(value) >= 10_000) {
    return `${(value / 10_000).toLocaleString("ko-KR", {
      maximumFractionDigits: 1,
    })}만 원`;
  }
  return `${Math.round(value).toLocaleString("ko-KR")}원`;
}

function formatMaplePoints(value) {
  if (!Number.isFinite(value)) return "계산 불가";
  if (Math.abs(value) >= 10_000) {
    return `${(value / 10_000).toLocaleString("ko-KR", {
      maximumFractionDigits: 1,
    })}만 메포`;
  }
  return `${Math.round(value).toLocaleString("ko-KR")}메포`;
}

function formatMeso(value) {
  if (!Number.isFinite(value)) return "계산 불가";
  return `${(value / MESO).toLocaleString("ko-KR", {
    maximumFractionDigits: 2,
  })}억 메소`;
}

function hasCashWonRate() {
  const cashWonPerEok = Number(state.cashWonPerEok);
  return (
    String(state.cashWonPerEok ?? "").trim() !== "" &&
    Number.isFinite(cashWonPerEok) &&
    cashWonPerEok > 0
  );
}

function formatResultCost(mesoEquivalent) {
  if (state.resultUnit === "meso") return formatMeso(mesoEquivalent);
  if (state.resultUnit === "maple-point") {
    return formatMaplePoints(
      mesoEquivalent / MESO * Number(state.mesoMarketMaplePointsPerEok),
    );
  }
  if (!hasCashWonRate()) return "원 환산 불가";
  return formatWon(
    mesoEquivalent / MESO * Number(state.cashWonPerEok),
  );
}

function formatProbability(value, digits = 4) {
  return `${(value * 100).toLocaleString("ko-KR", {
    maximumFractionDigits: digits,
  })}%`;
}

function formatTargetChance(value) {
  return Number(value).toLocaleString("ko-KR", {
    maximumFractionDigits: 2,
  });
}

function formatFinalSynthesisLimit(count) {
  return `최종합성 ${count.toLocaleString("ko-KR")}회 이내`;
}

function petReachChanceControl(result, meanEstimate) {
  let viewFrame = 0;
  let calculationTimer = 0;

  const flushPendingCalculation = (control) => {
    clearTimeout(calculationTimer);
    if (viewFrame) cancelAnimationFrame(viewFrame);
    viewFrame = requestAnimationFrame(() => {
      viewFrame = 0;
      if (control.isConnected) refreshResultContent();
    });
  };

  return createReachChanceControl({
    id: "pet-target-chance-range",
    label: `목표 도달 확률 · 자석펫 ${result.targetCount}마리`,
    className: "pet-reach-control",
    rangeKey: "pet-target-chance-range",
    numberKey: "pet-target-chance-number",
    value: state.targetChancePercent,
    min: MIN_PET_TARGET_CHANCE_PERCENT,
    max: MAX_PET_TARGET_CHANCE_PERCENT,
    average: state.resultMode !== "chance",
    averageValue: meanEstimate?.chance == null ? null : meanEstimate.chance * 100,
    averagePlaceholder: meanEstimate?.error ? "—" : "계산 중",
    resetTitle: "장기 평균 기댓값으로 돌아갑니다.",
    normalize: (value, fallback) => normalizePetTargetChance(value, fallback),
    onChange: (value, { average, phase, control }) => {
      if (value !== null) state.targetChancePercent = value;
      state.resultMode = average ? "average" : "chance";
      if (phase === "initial") return;
      if (phase === "input") {
        clearTimeout(calculationTimer);
        calculationTimer = setTimeout(
          () => flushPendingCalculation(control),
          TARGET_CHANCE_DEBOUNCE_MS,
        );
      } else {
        flushPendingCalculation(control);
      }
    },
    onCommit: (_value, { source, control }) => {
      if (source === "range") flushPendingCalculation(control);
      save();
    },
  });
}

function requiresTradeableOutput() {
  return state.outputTradeability === "tradeable";
}

function makeTable(headers, rows, className = "source-table") {
  const table = element("table", className);
  const thead = document.createElement("thead");
  const head = document.createElement("tr");
  head.append(...headers.map((label) => element("th", "", label)));
  thead.append(head);
  const tbody = document.createElement("tbody");
  for (const values of rows) {
    const tableRow = document.createElement("tr");
    tableRow.append(...values.map((value) => element("td", "", value)));
    tbody.append(tableRow);
  }
  table.append(thead, tbody);
  return table;
}

function eventControl() {
  const box = element("div", "pet-draw-setting pet-black-event");
  const copy = element("div", "pet-black-event__copy");
  copy.append(
    element("span", "pet-black-event__title", "원더 블랙 이벤트"),
    element(
      "span",
      "pet-black-event__description",
      state.wonderBlackEvent
        ? `ON ${(9.96 * (1 + state.wonderBlackEventIncreasePercent / 100)).toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`
        : "OFF 9.96%",
    ),
  );
  const controls = element("div", "pet-black-event__controls");
  controls.append(
    chip("OFF", !state.wonderBlackEvent, () => setChoice("wonderBlackEvent", false)),
    chip("ON", state.wonderBlackEvent, () => setChoice("wonderBlackEvent", true)),
  );
  box.append(copy, controls);
  return box;
}

function targetCard() {
  const targetCount = element("div", "pet-draw-setting");
  targetCount.append(
    element("p", "pet-field-label", "목표 마릿수"),
    chipRow(
      ...[1, 2, 3].map((count) =>
        chip(`${count}마리`, state.targetCount === count, () =>
          setChoice("targetCount", count)),
      ),
    ),
  );

  const outputTradeability = element("div", "pet-draw-setting");
  outputTradeability.append(
    element("p", "pet-field-label", "완성 결과"),
    chipRow(
      chip(
        "교불",
        state.outputTradeability === "untradeable",
        () => setChoice("outputTradeability", "untradeable"),
      ),
      chip(
        "교가",
        state.outputTradeability === "tradeable",
        () => setChoice("outputTradeability", "tradeable"),
      ),
    ),
  );

  const cashPurchase = element("div", "pet-draw-setting pet-black-event");
  const cashPurchaseCopy = element("div", "pet-black-event__copy");
  cashPurchaseCopy.append(
    element(
      "span",
      "pet-black-event__title",
      "원더베리 캐시 구매 허용",
    ),
  );
  const cashPurchaseControls = element(
    "div",
    "pet-black-event__controls",
  );
  cashPurchaseControls.append(
    chip(
      "OFF",
      !state.wonderBerryCashPurchaseAllowed,
      () => setChoice("wonderBerryCashPurchaseAllowed", false),
    ),
    chip(
      "ON",
      state.wonderBerryCashPurchaseAllowed,
      () => setChoice("wonderBerryCashPurchaseAllowed", true),
    ),
  );
  cashPurchase.append(cashPurchaseCopy, cashPurchaseControls);

  const settings = element("div", "pet-draw-settings");
  settings.append(
    targetCount,
    eventControl(),
    cashPurchase,
    outputTradeability,
  );

  return cardWithHead("뽑기 설정", resetAction("초기화", () => update(() => {
    for (const key of ["targetCount", "wonderBlackEvent", "wonderBlackEventIncreasePercent",
      "wonderBerryCashPurchaseAllowed", "outputTradeability"]) state[key] = defaults[key];
  }), { key: "reset-pet-draw", title: "목표 마릿수·이벤트·구매 허용·완성 결과를 기본값으로 되돌립니다." }), settings);
}

function costCard() {
  const price = (label, key, extra = {}) => field(label, num(key, {
    min: "0", step: "0.1", allowEmpty: true, placeholder: "경매장 시세", ...extra,
  }));
  const exchangeRates = row(
    field("메소마켓 1억 메소 (메포)", num("mesoMarketMaplePointsPerEok", { min: "1", step: "1" })),
    field("1억 메소 시세 (원)", num("cashWonPerEok", { min: "1", step: "1", allowEmpty: true, placeholder: "현금 시세 입력" })),
    field("판매 수수료", chipRow(
      chip("5%", state.auctionFeeRate === 0.05, () => setChoice("auctionFeeRate", 0.05)),
      chip("3%", state.auctionFeeRate === 0.03, () => setChoice("auctionFeeRate", 0.03)),
    )),
    field("이벤트 확률 증가%", num("wonderBlackEventIncreasePercent", { min: "0", max: "600", step: "1", disabled: !state.wonderBlackEvent })),
  );
  exchangeRates.classList.add("pet-cost-grid", "pet-cost-grid--rates");
  const purchasePrices = row(
    field("원더베리 11개 (캐시)", num("wonderBerryBundleMaplePoints", { min: "0", step: "100" })),
    price("원더베리 11개 경매장 (억 메소)", "wonderBerryAuctionBundleEokPrice", { step: "0.01" }),
    field("루나 크리스탈 1개 (메포)", num("lunaCrystalMaplePoints", { min: "0", step: "100" })),
  );
  purchasePrices.classList.add("pet-cost-grid", "pet-cost-grid--purchase");
  const auctionPrices = row(
    price("원더 블랙 (억 메소)", "wonderBlackEokPrice"),
    price("루나 스윗 (억 메소)", "lunaSweetEokPrice"),
    price("루나 드림 (억 메소)", "lunaDreamEokPrice"),
    price("루크키 (억 메소)", "lunaKeyEokPrice"),
  );
  auctionPrices.classList.add("pet-cost-grid", "pet-cost-grid--auction");
  const purchaseGuideSlot = element("div", "pet-purchase-guide-slot");
  return cardWithHead("비용 설정", resetButton(), exchangeRates, purchasePrices, auctionPrices, purchaseGuideSlot);
}

function termGuide() {
  const entries = [
    [
      "교가 베이스·교불 재료",
      "합성 결과는 베이스 펫의 교환 가능 여부를 따릅니다. 팔 수 있는 교가 펫을 베이스 칸에, 팔 수 없는 교불 펫을 재료 칸에 놓는다는 뜻입니다.",
    ],
    [
      "회수 반영 비용",
      "드림·키·남은 교가 블랙의 판매금과 원더 펫 페이백처럼 되찾는 금액을 총지출에서 뺀 비용입니다.",
    ],
    [
      "보관",
      "남은 교불 원더 블랙을 다음 합성 재료로 남겨두는 상태입니다. 팔거나 페이백하지 않으므로 현재 비용에서 가치를 차감하지 않습니다.",
    ],
    [
      "구매 기준",
      "표시된 기준가는 해당 방식으로 원더베리를 개봉해 블랙·스윗을 마련하는 데 드는 비용입니다.",
    ],
  ];
  const list = element("dl", "pet-term-guide__list");
  for (const [term, description] of entries) {
    const item = element("div", "pet-term-guide__item");
    item.append(
      element("dt", "pet-term-guide__term", term),
      element("dd", "pet-term-guide__description", description),
    );
    list.append(item);
  }
  const guide = element("section", "pet-term-guide");
  guide.setAttribute("aria-labelledby", "pet-term-guide-title");
  const title = element(
    "h3",
    "pet-term-guide__title",
    "용어 정리",
  );
  title.id = "pet-term-guide-title";
  guide.append(title, list);
  return guide;
}

function probabilityCard() {
  const first = PET_PROBABILITIES.sweetSynthesis;
  const second = PET_PROBABILITIES.dreamSynthesis;
  return card(
    "공식 확률",
    makeTable(
      ["합성", "자석펫", "다음 단계", "종료"],
      [
        [
          "블랙 + 블랙",
          formatProbability(first.petite),
          `스윗 ${formatProbability(first.sweet, 2)}`,
          `키 ${formatProbability(first.key, 2)}`,
        ],
        [
          "스윗 + 블랙",
          formatProbability(second.petite, 1),
          "-",
          `드림 ${formatProbability(second.dream, 1)} · 키 ${formatProbability(second.key, 0)}`,
        ],
      ],
      "source-table pet-probability-table",
    ),
    resultLine("종합 자석펫 확률", formatProbability(getPetiteRouteProbability())),
    termGuide(),
  );
}

function marketMeso(value) {
  if (String(value ?? "").trim() === "") return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number * MESO : null;
}

function optionalMeso(value) {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

function purchaseRoute(coreRoute, fallbackMeso) {
  const effectiveMeso = optionalMeso(
    coreRoute?.effectiveMeso ?? fallbackMeso,
  );
  return {
    ...coreRoute,
    available: coreRoute?.available ?? effectiveMeso !== null,
    effectiveMeso,
  };
}

function purchaseRouteLine({
  key,
  label,
  route,
  missingText,
}) {
  const line = element("div", "pet-purchase-decision__line");
  line.dataset.route = key;
  line.dataset.available = String(
    route.available && route.effectiveMeso !== null,
  );
  const head = element("span", "pet-purchase-decision__route-name");
  head.append(element("span", "", label));
  line.append(
    head,
    element(
      "strong",
      "",
      route.available && route.effectiveMeso !== null
        ? formatMeso(route.effectiveMeso)
        : missingText,
    ),
  );
  return line;
}

function markPurchaseRecommendation(line, roles) {
  if (!line || !roles?.size) return;
  const label = roles.has("base") && roles.has("material")
    ? "베이스·재료 추천"
    : roles.has("base")
      ? "베이스 추천"
      : "재료 추천";
  line.classList.add("pet-purchase-decision__line--recommended");
  line.querySelector(".pet-purchase-decision__route-name")?.append(
    element("small", "pet-purchase-decision__badge", label),
  );
}

function purchaseDecision({
  title,
  comparison,
  auctionComparison,
  cashComparison,
  maplePointMeso,
  auctionBundleMeso,
  cashBundleMeso,
  cashPurchaseAllowed,
  currentMarketMeso,
  currentMarketLabel,
  currentMarketMissingText,
  kind,
  selectedBlackSource,
  directBaseMaterialSource,
  tradeableBaseSource,
  tradeableMaterialSource,
  outputTradeability,
}) {
  const item = element("article", "pet-purchase-decision");
  const routes = [
    {
      key: "maplePointWonderBerry",
      label: "메포 원더베리",
      route: purchaseRoute(
        comparison?.maplePointWonderBerry,
        maplePointMeso,
      ),
      missingText: "계산 불가",
    },
    ...(cashPurchaseAllowed
      ? [{
          key: "cashWonderBerryBundle",
          label: kind === "sweet"
            ? "캐시 원더베리 구매 상한"
            : "캐시 원더베리 평균 조달비",
          route: purchaseRoute(
            cashComparison?.auctionWonderBerryBundle,
            cashBundleMeso,
          ),
          missingText: "현금 시세 입력 필요",
        }]
      : []),
    {
      key: "auctionWonderBerryBundle",
      label: "경매장 원더베리",
      route: purchaseRoute(
        auctionComparison?.auctionWonderBerryBundle,
        auctionBundleMeso,
      ),
      missingText: "묶음 시세 입력 필요",
    },
    {
      key: "directAuctionPurchase",
      label: currentMarketLabel,
      route: purchaseRoute(
        comparison?.directAuctionPurchase,
        currentMarketMeso,
      ),
      missingText: currentMarketMissingText,
    },
  ];
  const values = element("div", "pet-purchase-decision__values");
  const lines = routes.map((route) => purchaseRouteLine(route));
  values.append(...lines);
  const status = element("p", "pet-purchase-decision__status");
  status.setAttribute("aria-live", "polite");
  const availableRoutes = routes.filter(
    ({ route }) =>
      route.available &&
      route.effectiveMeso !== null &&
      (outputTradeability === "tradeable" || route.tradeability !== "tradeable"),
  );
  if (availableRoutes.length === 0) {
    item.dataset.recommendation = "missing";
    status.dataset.tone = "missing";
    status.textContent = "비용 설정을 입력하면 세 경로를 비교합니다.";
  } else if (outputTradeability === "tradeable") {
    item.dataset.recommendation = "tradeable-base-required";
    const tradeableRoutes = availableRoutes.filter(
      ({ route }) => route.tradeability === "tradeable",
    );
    const base = kind === "black"
      ? tradeableRoutes.find(({ key }) => key === tradeableBaseSource)
      : tradeableRoutes.reduce((best, candidate) =>
        !best || candidate.route.effectiveMeso < best.route.effectiveMeso
          ? candidate
          : best, null);
    const material = availableRoutes.find(({ key }) => key === tradeableMaterialSource);
    const recommendations = new Map();
    const addRole = (route, role) => {
      if (!route) return;
      const roles = recommendations.get(route.key) ?? new Set();
      roles.add(role);
      recommendations.set(route.key, roles);
    };
    addRole(base, "base");
    if (kind === "black") addRole(material, "material");
    recommendations.forEach((roles, key) => {
      markPurchaseRecommendation(lines[routes.findIndex(
        (route) => route.key === key,
      )], roles);
    });
    if (base) {
      status.hidden = true;
    } else {
      status.dataset.tone = "missing";
      status.textContent = "캐시 구매용 현금 시세 또는 경매장 원더베리 묶음 시세를 입력하면 베이스 추천을 표시합니다.";
    }
  } else if (kind === "black") {
    const baseKey = selectedBlackSource === "auction" || directBaseMaterialSource
      ? "directAuctionPurchase"
      : "maplePointWonderBerry";
    const materialKey = directBaseMaterialSource ??
      (selectedBlackSource === "mixed" ? "directAuctionPurchase" : baseKey);
    const baseLine = lines[routes.findIndex(({ key }) => key === baseKey)];
    if (materialKey !== baseKey) {
      const materialLine = lines[routes.findIndex(({ key }) => key === materialKey)];
      item.dataset.recommendation = "mixed";
      markPurchaseRecommendation(baseLine, new Set(["base"]));
      markPurchaseRecommendation(materialLine, new Set(["material"]));
    } else {
      item.dataset.recommendation = baseKey;
      markPurchaseRecommendation(baseLine, new Set(["base", "material"]));
    }
    status.hidden = true;
  } else {
    const direct = routes.find(
      ({ key }) => key === "directAuctionPurchase",
    );
    const selfProductionRoutes = availableRoutes.filter(
      ({ key }) => key !== "directAuctionPurchase",
    );
    if (!direct.route.available || direct.route.effectiveMeso === null) {
      item.dataset.recommendation = "missing";
      status.dataset.tone = "missing";
      status.textContent = "현재 스윗 시세를 입력하면 구매 여부를 판단합니다.";
    } else if (selfProductionRoutes.length === 0) {
      item.dataset.recommendation = "missing";
      status.dataset.tone = "missing";
      status.textContent = "원더베리 기준을 계산할 수 없습니다.";
    } else {
      const bestSelfProduction = selfProductionRoutes.reduce(
        (best, candidate) =>
          Number(candidate.route.petiteTargetNetMeso) <
              Number(best.route.petiteTargetNetMeso)
            ? candidate
            : best,
      );
      const recommended = direct.route.effectiveMeso <=
          bestSelfProduction.route.effectiveMeso
        ? direct
        : bestSelfProduction;
      const recommendedIndex = routes.indexOf(recommended);
      item.dataset.recommendation = recommended.key;
      markPurchaseRecommendation(
        lines[recommendedIndex],
        new Set(["base"]),
      );
      status.hidden = true;
    }
  }
  item.append(
    element("h4", "pet-purchase-decision__title", title),
    values,
    status,
  );
  return item;
}

function purchaseGuide({
  mesoMarketResult,
  auctionMarketResult,
  cashMarketResult,
  result,
  activeProcurement,
  cashTradeableBundleSelected,
}) {
  const bundleSource = cashTradeableBundleSelected
    ? "cashWonderBerryBundle"
    : "auctionWonderBerryBundle";
  const tradeableMaterialSource = result.bundlePurchase.policy.directPurchaseMaterial
    ? "directAuctionPurchase"
    : activeProcurement?.selectedProcurement === "hybrid-bundle"
      ? "maplePointWonderBerry"
      : bundleSource;
  const panel = element("section", "pet-purchase-threshold");
  const decisions = element("div", "pet-purchase-threshold__grid");
  const thresholds = mesoMarketResult.purchaseThresholds;
  const comparisons = mesoMarketResult.purchaseComparisons ?? {};
  const auctionThresholds = auctionMarketResult?.purchaseThresholds ?? {};
  const auctionComparisons = auctionMarketResult?.purchaseComparisons ?? {};
  const cashThresholds = cashMarketResult?.purchaseThresholds ?? {};
  const cashComparisons = cashMarketResult?.purchaseComparisons ?? {};
  decisions.append(
    purchaseDecision({
      title: "구매 방식별 원더 블랙 1마리 예상 금액",
      comparison: comparisons.wonderBlack,
      auctionComparison: auctionComparisons.wonderBlack,
      cashComparison: cashComparisons.wonderBlack,
      maplePointMeso: thresholds.wonderBlackMeso,
      auctionBundleMeso:
        auctionThresholds.auctionWonderBerryBundleWonderBlackMeso,
      cashBundleMeso:
        cashThresholds.auctionWonderBerryBundleWonderBlackMeso,
      cashPurchaseAllowed: state.wonderBerryCashPurchaseAllowed,
      currentMarketMeso: marketMeso(state.wonderBlackEokPrice),
      currentMarketLabel: "경매장 원더블랙",
      currentMarketMissingText: "블랙 시세 입력 필요",
      kind: "black",
      selectedBlackSource: result.selectedSource,
      directBaseMaterialSource: result.bundlePurchase.policy.directPurchaseBase ? bundleSource : null,
      tradeableBaseSource: bundleSource,
      tradeableMaterialSource,
      outputTradeability: state.outputTradeability,
    }),
    purchaseDecision({
      title: "구매 방식별 루나 스윗 1마리 예상 금액",
      comparison: comparisons.lunaSweet,
      auctionComparison: auctionComparisons.lunaSweet,
      cashComparison: cashComparisons.lunaSweet,
      maplePointMeso: thresholds.lunaSweetMeso,
      auctionBundleMeso:
        auctionThresholds.auctionWonderBerryBundleLunaSweetMeso,
      cashBundleMeso:
        cashThresholds.auctionWonderBerryBundleLunaSweetMeso,
      cashPurchaseAllowed: state.wonderBerryCashPurchaseAllowed,
      currentMarketMeso: marketMeso(state.lunaSweetEokPrice),
      currentMarketLabel: "경매장 루나 스윗",
      currentMarketMissingText: "스윗 시세 입력 필요",
      kind: "sweet",
      outputTradeability: state.outputTradeability,
    }),
  );
  panel.append(
    element(
      "h3",
      "pet-purchase-threshold__title",
      "블랙·스윗 구매 기준",
    ),
    decisions,
  );
  return panel;
}

function resultUnitControl() {
  const control = element("div", "pet-result-unit");
  control.append(
    chip("원", state.resultUnit === "won", () =>
      setChoice("resultUnit", "won")),
    chip("메포", state.resultUnit === "maple-point", () =>
      setChoice("resultUnit", "maple-point")),
    chip("메소", state.resultUnit === "meso", () =>
      setChoice("resultUnit", "meso")),
  );
  return control;
}

function calculateResultContext() {
  const cashWonPerEok = Number(state.cashWonPerEok);
  const hasCashRate =
    String(state.cashWonPerEok ?? "").trim() !== "" &&
    Number.isFinite(cashWonPerEok) &&
    cashWonPerEok > 0;
  const tradeableOutputRequired = requiresTradeableOutput();
  const auctionBundleMeso =
    Number(state.wonderBerryAuctionBundleEokPrice) * MESO;
  const cashBundleWon = Number(state.wonderBerryBundleMaplePoints);
  const cashBundleMeso = state.wonderBerryCashPurchaseAllowed &&
      hasCashRate &&
      Number.isFinite(cashBundleWon) &&
      cashBundleWon > 0
    ? cashBundleWon / cashWonPerEok * MESO
    : 0;
  const cashTradeableBundleSelected = cashBundleMeso > 0 &&
    (!(auctionBundleMeso > 0) || cashBundleMeso <= auctionBundleMeso);
  const tradeableBundleMeso = cashTradeableBundleSelected
    ? cashBundleMeso
    : auctionBundleMeso;
  const commonOptions = {
    targetCount: Number(state.targetCount),
    wonderBlackEvent: state.wonderBlackEvent,
    wonderBlackEventIncreasePercent: state.wonderBlackEventIncreasePercent,
    sourceMode: "cheapest",
    wonderBerryBundleMaplePoints: Number(
      state.wonderBerryBundleMaplePoints,
    ),
    wonderBerryBundleSize: WONDER_BERRY_BUNDLE_SIZE,
    wonderBerryAuctionBundleMesoPrice:
      tradeableBundleMeso,
    wonderBerryProcurementMode: tradeableOutputRequired
      ? "cheapest"
      : "maple-point-bundle",
    tradeableOutputRequired,
    lunaCrystalMaplePoints: Number(state.lunaCrystalMaplePoints),
    wonderBlackMesoPrice: Number(state.wonderBlackEokPrice) * MESO,
    maplePointsPer100MillionMeso: Number(
      state.mesoMarketMaplePointsPerEok,
    ),
    lunaDreamAuctionMesoPrice: Number(state.lunaDreamEokPrice) * MESO,
    lunaSweetAuctionMesoPrice: Number(state.lunaSweetEokPrice) * MESO,
    lunaKeyAuctionMesoPrice: Number(state.lunaKeyEokPrice) * MESO,
    auctionFeeRate: Number(state.auctionFeeRate),
  };
  const mesoMarketResult = calculatePetExpectation({
    ...commonOptions,
    costConversionBasis: "maple-point",
  });
  let result = mesoMarketResult;
  let resultOptions = commonOptions;
  let directPurchasePlan = null;
  if (tradeableBundleMeso > 0 && commonOptions.wonderBlackMesoPrice > 0) {
    const directPurchaseOptions = {
      ...commonOptions,
      wonderBerryProcurementMode: "auction-bundle",
      ...(tradeableOutputRequired
        ? { directPurchaseMaterial: true }
        : { directPurchaseBase: true }),
      costConversionBasis: "maple-point",
    };
    const directPurchaseResult = calculatePetExpectation(directPurchaseOptions);
    directPurchasePlan = { options: directPurchaseOptions, result: directPurchaseResult };
    const currentCosts = result.bundlePurchase.applicable
      ? result.bundlePurchase.costs
      : result.costs;
    const currentNetMeso = currentCosts.netMesoEquivalentAfterRemainingInventoryRecovery ??
      currentCosts.netMesoEquivalent;
    if (directPurchaseResult.bundlePurchase.costs.netMesoEquivalentAfterRemainingInventoryRecovery < currentNetMeso) {
      result = directPurchaseResult;
      resultOptions = directPurchaseOptions;
    }
  }
  const purchaseComparisonOptions = {
    ...commonOptions,
    tradeableOutputRequired: false,
    wonderBerryProcurementMode: "maple-point-bundle",
  };
  const auctionMarketResult = auctionBundleMeso > 0
    ? calculatePetExpectation({
        ...purchaseComparisonOptions,
        wonderBerryAuctionBundleMesoPrice: auctionBundleMeso,
        costConversionBasis: "maple-point",
      })
    : null;
  const cashMarketResult = cashBundleMeso > 0
    ? calculatePetExpectation({
        ...purchaseComparisonOptions,
        wonderBerryAuctionBundleMesoPrice: cashBundleMeso,
        costConversionBasis: "maple-point",
      })
    : null;
  return {
    auctionBundleMeso,
    auctionMarketResult,
    cashBundleMeso,
    cashBundleWon,
    cashMarketResult,
    cashTradeableBundleSelected,
    cashWonPerEok,
    commonOptions: resultOptions,
    standardOptions: { ...commonOptions, costConversionBasis: "maple-point" },
    directPurchasePlan,
    hasCashRate,
    mesoMarketResult,
    result,
  };
}

const ROUTE_CUMULATIVE_COST_KEYS = Object.freeze([
  "berryMaplePoints",
  "crystalMaplePoints",
  "grossMaplePoints",
  "wonderPetPaybackMaplePoints",
  "totalPetPaybackMaplePoints",
  "dreamPaybackMaplePoints",
  "dreamPaybackMesoEquivalent",
  "remainingBlackPaybackMaplePoints",
  "remainingBlackPaybackMesoEquivalent",
  "remainingSweetPaybackMaplePoints",
  "remainingSweetPaybackMesoEquivalent",
  "berryRecoveryMaplePoints",
  "berryCash",
  "crystalCash",
  "blackMeso",
  "grossCash",
  "wonderPetPaybackCash",
  "berryRecoveryCash",
  "dreamRecoveryMeso",
  "dreamAuctionRecoveryMeso",
  "keyRecoveryMeso",
  "keyAuctionRecoveryMeso",
  "totalAuctionRecoveryMeso",
  "remainingBlackAuctionRecoveryMeso",
  "remainingWonderBlackRecoveryMeso",
  "remainingSweetAuctionRecoveryMeso",
  "remainingSweetRecoveryMeso",
  "resultRecoveryMeso",
  "recoveryMesoEquivalent",
  "grossMesoEquivalent",
  "netMesoEquivalent",
]);

function scaleExpectedRecord(expected, scale) {
  return Object.fromEntries(
    Object.entries(expected).map(([key, value]) => [
      key,
      typeof value === "number" ? value * scale : value,
    ]),
  );
}

function scaleRouteCosts(costs, scale) {
  const scaled = { ...costs };
  for (const key of ROUTE_CUMULATIVE_COST_KEYS) {
    if (Number.isFinite(costs[key])) scaled[key] = costs[key] * scale;
  }
  return scaled;
}

function percentileCostOptions(context) {
  return {
    ...context.commonOptions,
    costConversionBasis: "maple-point",
  };
}

function percentileViewCacheKey(options, chancePercent) {
  return JSON.stringify([
    normalizePetTargetChance(chancePercent),
    Object.entries(options).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  ]);
}

function stopPercentileWorker() {
  percentileWorker?.terminate();
  percentileWorker = null;
  percentilePendingKey = "";
}

function cachePercentileView(key, result) {
  if (percentileViewCache.has(key)) percentileViewCache.delete(key);
  percentileViewCache.set(key, result);
  if (percentileViewCache.size > PERCENTILE_VIEW_CACHE_LIMIT) {
    percentileViewCache.delete(percentileViewCache.keys().next().value);
  }
}

function requestPercentileView(options, chancePercent, { keepPending = false } = {}) {
  const key = percentileViewCacheKey(options, chancePercent);
  const cached = percentileViewCache.get(key);
  if (cached) {
    cachePercentileView(key, cached);
    if (!keepPending && percentilePendingKey !== key) stopPercentileWorker();
    return { status: "ready", result: cached };
  }
  if (key === percentileErrorKey) {
    if (percentilePendingKey !== key) stopPercentileWorker();
    return { status: "error", message: percentileErrorMessage };
  }
  if (key === percentilePendingKey && percentileWorker) {
    return { status: "loading" };
  }

  stopPercentileWorker();
  const requestId = ++percentileRequestId;
  let worker;
  try {
    worker = new Worker(
      new URL("../workers/pet-percentile.worker.js", import.meta.url),
      { type: "module", name: "pet-percentile" },
    );
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  percentileWorker = worker;
  percentilePendingKey = key;
  percentileErrorKey = "";
  percentileErrorMessage = "";
  worker.onmessage = ({ data }) => {
    if (
      worker !== percentileWorker ||
      data?.requestId !== requestId ||
      data?.key !== key
    ) return;
    stopPercentileWorker();
    if (data.error) {
      percentileErrorKey = key;
      percentileErrorMessage = data.error;
    } else {
      cachePercentileView(key, data.result);
    }
    refreshResult();
  };
  worker.onerror = (event) => {
    if (worker !== percentileWorker) return;
    event.preventDefault();
    stopPercentileWorker();
    percentileErrorKey = key;
    percentileErrorMessage = event.message || "목표 도달 확률을 계산하지 못했습니다.";
    refreshResult();
  };
  worker.postMessage({ requestId, key, options, chancePercent });
  return { status: "loading" };
}

function calculateChanceView(context, chancePercent) {
  const { mesoMarketResult, standardOptions, directPurchasePlan } = context;
  const projection = calculatePetTargetChanceProjection(mesoMarketResult, chancePercent);
  const standard = projection.mode === "bundles"
    ? requestPercentileView(standardOptions, chancePercent, { keepPending: !!directPurchasePlan })
    : { status: "ready", result: { projection } };
  if (standard.status !== "ready") return standard;
  const standardView = {
    status: "ready",
    result: { ...standard.result, baseResult: mesoMarketResult },
  };
  if (!directPurchasePlan) return standardView;

  const mixed = requestPercentileView(directPurchasePlan.options, chancePercent);
  if (mixed.status === "loading") return mixed;
  if (mixed.status !== "ready") return standardView;
  const standardCosts = standard.result.percentileCompletion?.costs ?? standard.result.projection.costs;
  const standardNetMeso = standardCosts.netMesoEquivalentAfterRemainingInventoryRecovery ??
    standardCosts.netMesoEquivalent;
  const mixedNetMeso = mixed.result.percentileCompletion.costs.netMesoEquivalentAfterRemainingInventoryRecovery;
  return mixedNetMeso < standardNetMeso
    ? { status: "ready", result: { ...mixed.result, baseResult: directPurchasePlan.result } }
    : standardView;
}

function resultView(context) {
  if (state.resultMode !== "chance") {
    stopPercentileWorker();
    return {
      chanceMode: false,
      displayResult: context.result,
      projection: null,
    };
  }

  const chanceRequest = calculateChanceView(
    context,
    state.targetChancePercent,
  );
  if (chanceRequest.status !== "ready") {
    return {
      chanceMode: true,
      displayResult: context.result,
      pending: chanceRequest.status === "loading",
      error: chanceRequest.status === "error" ? chanceRequest.message : "",
      projection: null,
    };
  }
  const chanceView = chanceRequest.result;
  const { baseResult, projection } = chanceView;
  if (projection.mode === "bundles") {
    return {
      chanceMode: true,
      displayResult: baseResult,
      percentileCompletion: chanceView.percentileCompletion,
      projection,
    };
  }

  const scale = projection.scale;
  const expected = scaleExpectedRecord(baseResult.expected, scale);
  const costs = scaleRouteCosts(baseResult.costs, scale);
  return {
    chanceMode: true,
    displayResult: {
      ...baseResult,
      bundlePurchase: {
        ...baseResult.bundlePurchase,
        applicable: false,
      },
      costs,
      expected,
    },
    projection,
  };
}

function resultMetricGroup(title, metrics) {
  const group = element("section", "pet-result-metric-group");
  group.append(
    element("h3", "pet-result-metric-group__title", title),
    metricGrid(...metrics),
  );
  return group;
}

function resultCard() {
  let context;
  try {
    context = calculateResultContext();
  } catch (error) {
    return createResultCard(
      "기댓값",
      element("div", "result-empty", error.message),
    );
  }
  const {
    auctionMarketResult,
    cashBundleWon,
    cashMarketResult,
    cashTradeableBundleSelected,
    cashWonPerEok,
    hasCashRate,
    mesoMarketResult,
    result: baseResult,
  } = context;
  const meanEstimate = meanChanceRequest.request(percentileCostOptions(context));
  const view = resultView(context);
  if (view.pending || view.error) {
    return createResultCard(
      "기댓값",
      petReachChanceControl(baseResult, meanEstimate),
      element(
        "div",
        "result-empty",
        view.error || "원더베리 묶음 기준을 계산하는 중…",
      ),
    );
  }
  const result = view.displayResult;

  const percentileBundle =
    view.chanceMode && view.projection.mode === "bundles";
  const bundlePurchase = !percentileBundle && result.bundlePurchase?.applicable
    ? result.bundlePurchase
    : null;
  const percentileCompletion = percentileBundle
    ? view.percentileCompletion
    : null;
  const activeExpected =
    percentileCompletion?.expected ??
    bundlePurchase?.expected ??
    result.expected;
  const activeCosts =
    percentileCompletion?.costs ?? bundlePurchase?.costs ?? result.costs;
  const activeRecovery =
    percentileCompletion?.recovery ??
    bundlePurchase?.recovery ??
    result.recovery;
  const activeProcurement = percentileBundle
    ? percentileCompletion?.procurement ?? null
    : bundlePurchase?.procurement ?? null;
  const metricPrefix = view.chanceMode ? "예상" : "평균";
  const chanceLimitLabel = view.chanceMode
    ? view.projection.mode === "bundles"
      ? `원더베리 ${(view.projection.completionBundles ?? view.projection.bundles).toLocaleString("ko-KR")}묶음 이내`
      : formatFinalSynthesisLimit(view.projection.routes)
    : "";
  const percentileFailure = view.chanceMode
    ? Math.max(0, 1 - view.projection.actualChance)
    : 0;
  const recoveryEntered = activeCosts.recoveryMesoEquivalent > 0;
  const berryMaplePoints =
    activeCosts.berryMaplePoints ?? activeCosts.berryCash;
  const crystalMaplePoints =
    activeCosts.crystalMaplePoints ?? activeCosts.crystalCash;
  const wonderPetPaybackMaplePoints =
    activeCosts.wonderPetPaybackMaplePoints ??
    activeCosts.wonderPetPaybackCash;
  const hybridProcurement =
    activeProcurement?.selectedProcurement === "hybrid-bundle";
  const activeCashBundleCount = cashTradeableBundleSelected
    ? Number(
        hybridProcurement
          ? activeProcurement?.sourceBreakdown?.auctionBase
              ?.purchasedBundles ?? 0
          : activeExpected.purchasedAuctionWonderBerryBundles ?? 0,
      )
    : 0;
  const activeCashBundleWon = activeCashBundleCount * cashBundleWon;
  const heroValue = recoveryEntered
    ? percentileCompletion || bundlePurchase
      ? activeCosts.netMesoEquivalentAfterRemainingInventoryRecovery ??
        activeCosts.netMesoEquivalentAfterRemainingBlackSale ??
        activeCosts.netMesoEquivalent
      : activeCosts.netMesoEquivalent
    : activeCosts.grossMesoEquivalent;
  const hero = element("div", "result-hero result-hero--pet");
  const heroHead = element("div", "pet-result-hero__head");
  heroHead.append(
    element(
      "span",
      "result-hero__label",
      view.chanceMode
        ? `${formatTargetChance(state.targetChancePercent)}% · ${recoveryEntered ? "회수 반영 " : ""}예상 총지출`
        : bundlePurchase
          ? recoveryEntered
            ? `자석펫 ${result.targetCount}마리 · 회수 반영 실제 구매 평균 비용`
            : `자석펫 ${result.targetCount}마리 · 실제 구매 평균 비용`
          : recoveryEntered
            ? `자석펫 ${result.targetCount}마리 · 회수 반영 평균 비용`
            : `자석펫 ${result.targetCount}마리 · 평균 환산 비용`,
    ),
    resultUnitControl(),
  );
  hero.append(
    heroHead,
    element(
      "strong",
      "",
      formatResultCost(heroValue),
    ),
    element(
      "span",
      "pet-result-basis",
      view.chanceMode
        ? `${chanceLimitLabel} · 이후 미획득 ${formatProbability(percentileFailure)}`
        : state.resultUnit === "won"
          ? hasCashRate
            ? `1억 메소 ${cashWonPerEok.toLocaleString("ko-KR")}원 기준`
            : "1억 메소 시세(원)를 입력하면 원으로 환산합니다."
          : state.resultUnit === "maple-point"
            ? `1억 메소 ${Number(state.mesoMarketMaplePointsPerEok).toLocaleString("ko-KR")}메포 기준`
            : `메포 비용은 메소마켓 1억 ${Number(state.mesoMarketMaplePointsPerEok).toLocaleString("ko-KR")}메포로 환산`,
    ),
  );

  const purchasedBundles = percentileBundle
    ? view.projection.purchaseBundles
    : bundlePurchase
    ? activeExpected.purchasedUnits ?? activeExpected.purchasedBundles
    : activeExpected.wonderBerries / WONDER_BERRY_BUNDLE_SIZE;
  const auctionBlackCount = activeExpected.wonderBlacksFromAuction ?? 0;
  const totalBlackMetric = metric(
    "총 원더 블랙 개수",
    formatCount(activeExpected.wonderBlacksConsumed ?? activeExpected.wonderBlacks, "마리"),
    `원더베리 ${formatCount(purchasedBundles, "묶음", Number.isInteger(purchasedBundles) ? 0 : 2)}`,
  );
  if (auctionBlackCount > 0) {
    totalBlackMetric.append(
      element("small", "", `경매장 원더 블랙 ${formatCount(auctionBlackCount, "마리")}`),
    );
  }

  const materialMetrics = percentileBundle
    ? [
        metric(
          `${formatTargetChance(state.targetChancePercent)}%`,
          chanceLimitLabel,
        ),
        metric(
          "구매 원더베리",
          `${view.projection.preparation.suppliedWonderBerries.toLocaleString("ko-KR")}개`,
        ),
        view.projection.preparation.unopenedWonderBerries > 0
          ? metric(
              "미개봉 원더베리",
              `${view.projection.preparation.unopenedWonderBerries.toLocaleString("ko-KR")}개`,
            )
          : null,
        metric(
          "원더베리 조달비",
          formatResultCost(activeCosts.berryProcurementMesoEquivalent),
        ),
        metric(
          "예상 원더 블랙",
          formatCount(activeExpected.wonderBlacksPulled, "마리"),
        ),
        metric(
          "루나 크리스탈 개수",
          formatCount(activeExpected.lunaCrystals, "개"),
        ),
      ]
    : bundlePurchase
    ? [
        metric(
          `${metricPrefix} 뽑은 원더 블랙`,
          formatCount(activeExpected.wonderBlacksPulled, "마리"),
        ),
        metric(
          `${metricPrefix} 루나 크리스탈`,
          formatCount(activeExpected.lunaCrystals, "개"),
        ),
      ]
    : [
        result.expected.wonderBerries > 0
          ? metric(
              `${metricPrefix} 원더베리`,
              formatCount(result.expected.wonderBerries, "개"),
            )
          : null,
        metric(
          "루나 크리스탈 개수",
          formatCount(result.expected.lunaCrystals, "개"),
        ),
      ];
  const outcomeMetrics = [
    percentileBundle || bundlePurchase
      ? metric(
          percentileBundle ? "예상 잔여 블랙" : "평균 남는 원더 블랙",
          formatCount(activeExpected.remainingWonderBlacks, "마리", 2),
        )
      : null,
    metric(
      bundlePurchase ? "평균 루나 드림" : "루나 드림",
      formatCount(activeExpected.lunaDreams, "마리"),
    ),
    metric(
      bundlePurchase ? "평균 크리스탈 키" : "루나 크리스탈 키",
      formatCount(activeExpected.lunaKeys, "개"),
    ),
    percentileBundle
      ? metric(`${(view.projection.completionBundles ?? view.projection.bundles).toLocaleString("ko-KR")}묶음 개봉 후 미획득`, formatProbability(percentileFailure))
      : null,
  ];
  const synthesisResultTradable =
    activeProcurement?.tradeability?.synthesisResultTradable === true;
  const remainingBlackLines = activeRecovery.remainingBlackMethod ===
      "source-specific"
    ? [
        activeRecovery.remainingTradeableBlackMethod === "auction" &&
          activeCosts.remainingTradeableBlackAuctionRecoveryMeso > 0
          ? resultLine(
              "남은 교가 원더 블랙 판매",
              `${formatCount(activeExpected.remainingTradeableWonderBlacks, "마리", 2)} · ${formatMeso(activeCosts.remainingTradeableBlackAuctionRecoveryMeso)}`,
            )
          : activeCosts.remainingTradeableBlackPaybackMaplePoints > 0
            ? resultLine(
                "남은 교가 원더 블랙 페이백",
                `${formatCount(activeExpected.remainingTradeableWonderBlacks, "마리", 2)} · ${formatMaplePoints(activeCosts.remainingTradeableBlackPaybackMaplePoints)}`,
              )
            : null,
        activeRecovery.remainingUntradeableBlackMethod === "keep" &&
          activeExpected.remainingUntradeableWonderBlacks > 0
          ? resultLine(
              "남은 교불 원더 블랙 보관",
              formatCount(
                activeExpected.remainingUntradeableWonderBlacks,
                "마리",
                2,
              ),
            )
          : null,
      ]
    : [
        activeRecovery.remainingBlackMethod === "auction" &&
          activeCosts.remainingBlackAuctionRecoveryMeso > 0
          ? resultLine(
              "남은 교가 원더 블랙 판매",
              `${formatCount(activeExpected.remainingWonderBlacks, "마리", 2)} · ${formatMeso(activeCosts.remainingBlackAuctionRecoveryMeso)}`,
            )
          : activeRecovery.remainingBlackMethod === "keep" &&
              activeExpected.remainingWonderBlacks > 0
            ? resultLine(
                "남은 교불 원더 블랙 보관",
                formatCount(
                  activeExpected.remainingWonderBlacks,
                  "마리",
                  2,
                ),
              )
            : null,
      ];
  const resultContent = element("div", "pet-result-content");
  const resultContentParts = [
    hero,
    resultMetricGroup("필요 재료", [totalBlackMetric, ...materialMetrics]),
    resultMetricGroup("예상 결과", outcomeMetrics),
    berryMaplePoints > 0
      ? resultLine(
          hybridProcurement
            ? `${metricPrefix} 메포 원더베리 묶음 (교불 재료)`
            : percentileBundle
            ? "예상 원더베리 결제"
            : bundlePurchase
            ? `${metricPrefix} 원더베리 실제 결제`
            : `${metricPrefix} 원더베리 비용`,
          formatMaplePoints(berryMaplePoints),
        )
      : null,
    activeCosts.wonderBerryAuctionBundleMeso > 0
      ? resultLine(
          cashTradeableBundleSelected
            ? hybridProcurement
              ? `${metricPrefix} 캐시 원더베리 묶음 (교가 베이스)`
              : `${metricPrefix} 캐시 원더베리 묶음 구매`
            : hybridProcurement
              ? `${metricPrefix} 경매장 원더베리 묶음 (교가 베이스)`
              : `${metricPrefix} 경매장 원더베리 묶음 구매`,
          cashTradeableBundleSelected
            ? formatWon(activeCashBundleWon)
            : formatMeso(activeCosts.wonderBerryAuctionBundleMeso),
        )
      : null,
    resultLine(
      `${metricPrefix} 루나 크리스탈 비용`,
      formatMaplePoints(crystalMaplePoints),
    ),
    activeCosts.blackMeso > 0
      ? resultLine(
          `${metricPrefix} 원더 블랙 구매 비용`,
          formatMeso(activeCosts.blackMeso),
        )
      : null,
    wonderPetPaybackMaplePoints > 0
      ? resultLine(
          "원더 펫 페이백",
          `${formatCount(activeExpected.wonderPetPaybacks, "마리")} · ${formatMaplePoints(wonderPetPaybackMaplePoints)}`,
        )
      : null,
    activeRecovery.dreamMethod === "auction" &&
      activeCosts.dreamAuctionRecoveryMeso > 0
      ? resultLine(
          "루나 드림 판매",
          `${formatCount(activeExpected.lunaDreams, "마리")} · ${formatMeso(activeCosts.dreamAuctionRecoveryMeso)}`,
        )
      : activeCosts.dreamPaybackMaplePoints > 0
        ? resultLine(
            synthesisResultTradable
              ? "교가 루나 드림 페이백"
              : "교불 루나 드림 페이백",
            `${formatCount(activeExpected.lunaDreams, "마리")} · ${formatMaplePoints(activeCosts.dreamPaybackMaplePoints)}`,
          )
        : null,
    activeCosts.keyAuctionRecoveryMeso > 0
      ? resultLine(
          "크리스탈 키 판매",
          `${formatCount(activeExpected.lunaKeys, "개")} · ${formatMeso(activeCosts.keyAuctionRecoveryMeso)}`,
        )
      : null,
    ...remainingBlackLines,
    activeRecovery.remainingSweetMethod === "auction" &&
      activeCosts.remainingSweetAuctionRecoveryMeso > 0
      ? resultLine(
          "남은 루나 스윗 판매",
          `${formatCount(activeExpected.remainingLunaSweets, "마리", 2)} · ${formatMeso(activeCosts.remainingSweetAuctionRecoveryMeso)}`,
        )
      : activeCosts.remainingSweetPaybackMaplePoints > 0
        ? resultLine(
            "남은 루나 스윗 페이백",
            `${formatCount(activeExpected.remainingLunaSweets, "마리", 2)} · ${formatMaplePoints(activeCosts.remainingSweetPaybackMaplePoints)}`,
          )
        : null,
    activeCosts.recoveryMesoEquivalent > 0
      ? resultLine(
          "부산물 총 회수 (메소 환산)",
          formatMeso(activeCosts.recoveryMesoEquivalent),
        )
      : null,
    purchaseGuide({
      auctionMarketResult,
      cashMarketResult,
      mesoMarketResult,
      result,
      activeProcurement,
      cashTradeableBundleSelected,
    }),
  ];
  resultContent.append(...resultContentParts.filter(Boolean));
  const cardNode = createResultCard(
    "기댓값",
    petReachChanceControl(baseResult, meanEstimate),
    resultContent,
  );
  return cardNode;
}

function render() {
  const grid = element("div", "calculator-grid");
  const left = element("div", "calculator-column");
  const probabilities = probabilityCard();
  probabilities.classList.add("pet-probabilities");
  left.append(targetCard(), costCard(), probabilities);
  const result = element("aside", "calculator-result");
  result.append(resultCard());
  grid.append(left, result);
  renderWithFocus(root, [grid]);
  placePurchaseGuide();
}

render();
window.addEventListener("pagehide", () => { stopPercentileWorker(); meanChanceRequest.stop(); }, { once: true });

registerResultShare(() => ({ local: { [STORAGE_KEY]: state } }));
