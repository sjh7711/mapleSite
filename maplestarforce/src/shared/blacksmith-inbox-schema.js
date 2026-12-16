import { getMaxStarforceStar, SUPPORTED_STARFORCE_LEVELS } from "maple-core/starforce";
import { EQUIPMENT_PRESETS, minimumStarforceStartStar } from "./starforce-equipment-presets.js";
import { starforceStatGrowthMode, starforceStatGrowthModes } from "./starforce-stat-gains.js";

export const INBOX_STATUSES = { waiting: "대기중", working: "진행중", done: "완료" };
export const INBOX_EDIT_LIMIT = 5;
export const INBOX_ROOM_LIMIT = 100;
export const INBOX_ACTIVE_LIMIT = 50;
export const INBOX_HISTORY_LIMIT = 300;
export const INBOX_PROMOTION_LIMIT = 120;
export const INBOX_REPORT_REASONS = {
  scam: "사기·피싱 의심",
  spam: "도배·무관한 광고",
  abuse: "욕설·혐오·음란 표현",
  privacy: "개인정보 노출",
  other: "기타 부적절한 홍보",
};

// Only listing the room publicly requires an invite. Validate any supplied link.
export function inboxDetails(value, requireInvite = false) {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("대장장이 설정을 확인해 주세요.");
  const link = typeof value.discord === "string" ? value.discord.trim() : "";
  const invite = /^(?:https:\/\/)?(?:www\.)?(?:discord\.gg\/|discord\.com\/invite\/)([a-z0-9_-]{1,64})\/?$/iu.exec(link);
  if (!invite && (requireInvite || link || (value.discord != null && typeof value.discord !== "string")))
    throw new Error("디스코드 초대 링크를 확인해 주세요. 예) https://discord.gg/초대코드");
  const text = value.promotion === undefined ? "" : value.promotion;
  if (typeof text !== "string" || text.length > INBOX_PROMOTION_LIMIT || /[\p{Cc}\p{Cf}]/u.test(text.replace(/\n/g, ""))) {
    throw new Error(`홍보 문구는 ${INBOX_PROMOTION_LIMIT}자 이내로 입력해 주세요.`);
  }
  const terms = inboxTerms(value);
  return { discord: invite ? `https://discord.gg/${invite[1]}` : "", promotion: text.trim().normalize("NFC"), ...terms };
}

export function inboxListing(value) {
  return inboxDetails(value, true);
}

export function publicInboxListing(value) {
  const listing = inboxListing(value);
  if (listing && !applicationWorlds(listing).length) throw new Error("공개하려면 진행 월드를 한 곳 이상 선택해 주세요.");
  return listing;
}

export function inboxLabel(value, max = 32) {
  if (typeof value !== "string") throw new Error("이름을 입력해 주세요.");
  const label = value.trim().normalize("NFC");
  if (!label || label.length > max || /[\p{Cc}\p{Cf}]/u.test(label)) throw new Error(`이름은 ${max}자 이내로 입력해 주세요.`);
  return label;
}

// Explicit allowlist: applicant prices, settings, URLs and arbitrary object keys
// never cross the application boundary.
export function inboxItems(source) {
  if (!Array.isArray(source) || !source.length || source.length > 100) throw new Error("장비를 1~100개 선택해 주세요.");
  let total = 0;
  return source.map((raw) => {
    if (!raw || typeof raw !== "object") throw new Error("장비 정보를 확인해 주세요.");
    const preset = EQUIPMENT_PRESETS.find((entry) => entry.id === raw.presetId);
    const level = raw.itemLevel;
    if (!SUPPORTED_STARFORCE_LEVELS.includes(level) || (preset ? level !== preset.level : raw.presetId !== `equipped-level-${level}`)) {
      throw new Error("지원하지 않는 장비입니다.");
    }
    const start = raw.startStar, target = raw.targetStar, quantity = raw.quantity ?? 1;
    const name = preset?.name ?? inboxLabel(raw.displayName, 80);
    if (!Number.isInteger(start) || !Number.isInteger(target) || start < minimumStarforceStartStar({ ...preset, name }) ||
        start >= target || target > getMaxStarforceStar(level)) throw new Error(`${name}의 시작·목표 성수를 확인해 주세요.`);
    if (!Number.isInteger(quantity) || quantity < 1 || (total += quantity) > 100) throw new Error("장비는 최대 100개까지 신청할 수 있습니다.");
    const item = { presetId: raw.presetId, itemLevel: level, startStar: start, targetStar: target, quantity };
    if (!preset) item.displayName = name;
    if (preset && starforceStatGrowthModes(preset).length) {
      item.statGrowthMode = starforceStatGrowthMode(raw, preset);
    }
    return item;
  });
}

export const WORLDS = ["스카니아", "루나", "엘리시움", "크로아", "베라", "오로라", "레드", "유니온", "제니스", "이노시스", "아케인", "노바", "에오스", "핼리오스", "챌린저스1", "챌린저스2", "챌린저스3", "챌린저스4"];
export const QUOTE_EVENTS = { none: "없음", discount30: "30%", destroy30: "파감", shining: "샤타" };
export const QUOTE_MVP = { none: "없음", silver: "실버", gold: "골드", diamond: "다이아" };

// Old listings used one value for all four Challenger worlds.
export function selectedWorlds(worlds = []) {
  if (worlds.includes("전체")) return [...WORLDS];
  return WORLDS.filter(w => worlds.includes(w) || (w.startsWith("챌린저스") && worlds.includes("챌린저스")));
}

function normalizedWorlds(worlds) {
  if (!Array.isArray(worlds) || worlds.length > WORLDS.length ||
      worlds.some(w => !WORLDS.includes(w) && w !== "전체" && w !== "챌린저스") ||
      (worlds.includes("전체") && worlds.length > 1)) throw new Error("진행 월드를 확인해 주세요.");
  return selectedWorlds(worlds);
}

function validRate(rate) {
  if (!Number.isInteger(rate) || rate < 80 || rate > 120)
    throw new Error("배율은 0.80~1.20 사이로 입력해 주세요.");
  return rate;
}

// Expand both older listing formats for editing, filtering and quoting.
export function rateGroups(terms) {
  if (terms?.rateGroups) return terms.rateGroups;
  const worlds = selectedWorlds(terms?.worlds);
  const groups = [{ worlds, rate: terms?.rate ?? null }];
  if (terms?.otherRate != null) groups.push({worlds: WORLDS.filter(w => !worlds.includes(w)), rate: terms.otherRate});
  return groups;
}

export const MAX_TARGET = Math.max(...SUPPORTED_STARFORCE_LEVELS.map(level => getMaxStarforceStar(level)));
export const SERVICE_ITEMS = [
  ...EQUIPMENT_PRESETS.filter(item => !item.folded),
  ...EQUIPMENT_PRESETS.filter(item => item.folded).sort((a,b) => a.level - b.level),
  { id:"unlisted", name:"목록 외 장비" }
];
const itemName = id => SERVICE_ITEMS.find(item => item.id === id)?.name;

function serviceLimits(value) {
  const {maxTarget, excluded = []} = value ?? {};
  if (maxTarget != null && (!Number.isInteger(maxTarget) || maxTarget < 1 || maxTarget > MAX_TARGET))
    throw new Error("최대 목표 성수를 확인해 주세요.");
  if (!Array.isArray(excluded) || excluded.length > SERVICE_ITEMS.length || excluded.some(id => !itemName(id)))
    throw new Error("진행 불가 장비를 확인해 주세요.");
  return {
    ...(maxTarget != null && {maxTarget}),
    ...(excluded.length && {excluded:SERVICE_ITEMS.filter(p=>excluded.includes(p.id)).map(p=>p.id)})
  };
}

// Share one eligibility rule across the picker, character equipment, paste and submission.
export function createServiceItemCheck(excluded = []) {
  if (!excluded.length) return null;
  const blocked = new Set(excluded);
  return (presetId, displayName) => {
    const preset = EQUIPMENT_PRESETS.find(p => p.id === presetId);
    const name = preset?.name ?? displayName;
    if (blocked.has(preset?.id ?? "unlisted") || blocked.has(preset?.groupId) ||
        (!preset && SERVICE_ITEMS.some(p => blocked.has(p.id) && p.name === name)))
      return name + " 장비는 진행할 수 없습니다.";
    if (preset && SERVICE_ITEMS.some(p => p.groupId === preset.id && blocked.has(p.id)))
      return name + " 장비는 진행할 수 없습니다. 가능한 세부 부위를 선택해 주세요.";
    return "";
  };
}

export function checkServiceItems(terms, items) {
  if (!terms?.maxTarget && !terms?.excluded?.length) return;
  const check = createServiceItemCheck(terms.excluded);
  for (const item of items) {
    if (terms.maxTarget && item.targetStar > terms.maxTarget)
      throw new Error((itemName(item.presetId) ?? item.displayName) + " 장비는 최대 " + terms.maxTarget + "성까지 신청할 수 있습니다.");
    const reason = check?.(item.presetId, item.displayName);
    if (reason) throw new Error(reason);
  }
}

function validateBands(bands = [], max = MAX_TARGET) {
  if (!Array.isArray(bands) || bands.length > max) throw new Error("강화 구간을 확인해 주세요.");
  const sorted = bands.map(b => {
    const to = b?.to;
    // Older single-target rules may omit the starting star.
    const from = b?.from === undefined && Number.isInteger(to) ? to - 1 : b?.from;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > max || from >= to)
      throw new Error("강화 구간과 최대 목표를 확인해 주세요.");
    return {from, to, rate:validRate(b.rate)};
  }).sort((a,b)=>a.from-b.from);
  if (sorted.some((b,i)=>i && b.from < sorted[i-1].to)) throw new Error("강화 구간이 겹칩니다.");
  return sorted;
}

export function inboxTerms(value) {
  const limits = serviceLimits(value);
  const pricing = pricingTerms(value, limits.maxTarget);
  return pricing || Object.keys(limits).length ? {...pricing, ...limits} : null;
}

function pricingTerms(value, maxTarget) {
  if (value?.rateGroups != null) {
    const rows = value.rateGroups;
    if (!Array.isArray(rows) || !rows.length || rows.length > WORLDS.length)
      throw new Error("배율과 진행 월드를 확인해 주세요.");
    const used = new Set(), rates = new Set();
    const groups = rows.map(row => {
      const worlds = normalizedWorlds(row?.worlds);
      const rate = validRate(row.rate);
      if (!worlds.length) throw new Error("각 배율에 적용할 월드를 선택해 주세요.");
      const bands = validateBands(row.bands, maxTarget);
      const key = JSON.stringify([rate,bands]);
      if (rates.has(key)) throw new Error("같은 배율의 월드는 한 항목에 모아 주세요.");
      rates.add(key);
      for (const world of worlds) {
        if (used.has(world)) throw new Error("같은 월드에 여러 배율을 적용할 수 없습니다.");
        used.add(world);
      }
      return {worlds,rate,...(bands.length && {bands})};
    });
    return { rateGroups:groups };
  }
  // Retain old listings that have only a world or only a rate.
  const worlds = normalizedWorlds(value?.worlds ?? []);
  const rate = value?.rate == null ? null : validRate(value.rate);
  if (value?.otherRate != null) return inboxTerms({ rateGroups:rateGroups(value) });
  return worlds.length || rate !== null ? { worlds: worlds.length === WORLDS.length ? ["전체"] : worlds, rate } : null;
}

export function worldRate(terms, world) {
  return rateGroups(terms).find(group => group.worlds.includes(world))?.rate ?? null;
}

export function applicationWorlds(terms) {
  const supported = new Set(rateGroups(terms).flatMap(group => group.worlds));
  return WORLDS.filter(world => supported.has(world));
}

export function applicationQuote(terms, version, world) {
  const choices = applicationWorlds(terms);
  if (!choices.length) {
    if (world != null) throw new Error("진행 월드를 다시 확인해 주세요.");
    return terms ? { ...terms, version, appliedRate: terms.rate ?? null } : null;
  }
  // Old single-world forms did not send a selection.
  if (world == null && choices.length === 1 && !terms.rateGroups) world = choices[0];
  if (!choices.includes(world)) throw new Error("진행 월드를 선택해 주세요.");
  return { ...terms, version, world, appliedRate: worldRate(terms, world) };
}
export function quoteConditions(raw) {
  if (raw == null) return null;
  const { event, mvp, pc } = raw;
  if (typeof event !== "string" || !Object.hasOwn(QUOTE_EVENTS, event) ||
      typeof mvp !== "string" || !Object.hasOwn(QUOTE_MVP, mvp) || typeof pc !== "boolean") {
    throw new Error("이벤트, MVP, PC방 설정을 확인해 주세요.");
  }
  return { event, mvp, pc };
}
export function conditionText(value) {
  if (!value) return "";
  const { event, mvp, pc } = typeof value === "string" ? JSON.parse(value) : value;
  return `이벤트 ${QUOTE_EVENTS[event]} · MVP ${QUOTE_MVP[mvp]} · PC방 ${pc ? "적용" : "미적용"}`;
}
export const rateText = rate => rate == null ? "배율 별도 문의" : "×" + (rate / 100).toFixed(2);
export function worldText(worlds) {
  const names = selectedWorlds(worlds);
  if (!names.length) return "월드 미지정";
  return names.length === WORLDS.length ? "전체 월드" : names.join(" · ");
}
export function groupLabel(groups, group) {
  const rest = groups.length > 1 && group === groups.at(-1) && group.worlds.length > 3 &&
    groups.reduce((n, entry) => n + entry.worlds.length, 0) === WORLDS.length;
  return rest ? "그 외" : worldText(group.worlds);
}

export function serviceText(terms) {
  return [terms?.maxTarget && terms.maxTarget !== MAX_TARGET && "최대 " + terms.maxTarget + "성",
    terms?.excluded?.length && "진행 불가 · " + terms.excluded.map(itemName).join(", ")].filter(Boolean).join(" / ");
}
export function firstTarget(band) {
  return band.from == null ? band.to : band.from + 1;
}
export function bandText(group) {
  return (group?.bands ?? []).map(b => {
    const first = firstTarget(b);
    const range = first === b.to ? b.to : first+" ~ "+b.to;
    return "목표 "+range+"성 "+rateText(b.rate);
  }).join(" · ");
}

export function termsText(value) {
  if (!value) return "";
  const terms = typeof value === "string" ? JSON.parse(value) : value;
  const groups = rateGroups(terms);
  const plans = terms.world ? [{...groups.find(g=>g.worlds.includes(terms.world)),rate:terms.appliedRate}] : groups;
  const prices = plans.map(group => [terms.world || groupLabel(groups,group),rateText(group.rate),bandText(group)].filter(Boolean).join(" · "));
  return [...prices,serviceText(terms)].filter(Boolean).join(" / ");
}
