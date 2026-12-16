import { buildTerms } from "./blacksmith-terms-ui.js";
import { planForQuote } from "./blacksmith-pricing.js";
import { loginErrors, profileAddress, profileTools } from "./blacksmith-profile.js";
import { switchButton, setSwitchState } from './ui.js';
import { WORLDS, groupLabel, rateGroups, applicationWorlds, worldRate, serviceText, bandText, createServiceItemCheck, checkServiceItems, inboxDetails, quoteConditions, conditionText, rateText, termsText, inboxItems, inboxLabel, inboxListing, publicInboxListing, INBOX_PROMOTION_LIMIT, INBOX_REPORT_REASONS, INBOX_STATUSES, INBOX_EDIT_LIMIT, INBOX_ACTIVE_LIMIT, INBOX_HISTORY_LIMIT } from "./blacksmith-inbox-schema.js";
import { canApply, directoryRoomsForView, inboxRequestsForView } from "./blacksmith-inbox-list.js";
import { listingPrefill, rememberListing } from "./blacksmith-inbox-prefill.js";
import { countSnapshot, nextCountDelay } from "./blacksmith-inbox-badge.js";
import { verificationButton } from "./blacksmith-verification.js";
import { MESO_PER_EOK } from "../calc.js";
import { formatEquipmentText } from "./starforce-equipment-text.js";
import { enableCalculatorStoragePersistence } from "./result-share-state.js";
import "./blacksmith-inbox.css";

const ACCOUNT_API = "/api/blacksmith-inboxes";
const API = (import.meta.env.VITE_INBOX_API_BASE ?? "") + ACCOUNT_API;
// This hint only selects a route. The HttpOnly session on Pages authorizes each request.
const PROFILE_HINT = "maplestarforce:smith-login:v1";
function rememberLogin(active) {
  try {
    if (active) localStorage.setItem(PROFILE_HINT, "true");
    else localStorage.removeItem(PROFILE_HINT);
  } catch { /* Storage is optional for the routing hint. */ }
}
if (location.hash === "#smith-login-ok") rememberLogin(true);
const ROOMS_KEY = "maplestarforce:blacksmith-inboxes:v1";
const APPLICANT_KEY = "maplestarforce:inbox-applicant:v1";
const OWNER_POLL_INTERVAL = 5000;
const OWNER_IDLE_INTERVAL = 30000;
const entryTabs = [["directory", "대장장이 찾기"], ["create", "대장장이 열기"]];
function applicationAddress(id) {
  const url = new URL("./", location.href);
  url.searchParams.set("inbox", id);
  return url.href;
}
const expectedCostFormat = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const draftKey = (room, id) => `maplestarforce:inbox-draft:${room}:${id}`;
const node = (tag, className = "", text = "") => Object.assign(document.createElement(tag), { className, textContent: text });
const button = (text, action, className = "inbox-button") => {
  const el = node("button", className, text); el.type = "button";
  el.addEventListener("click", action); return el;
};
const input = (label, placeholder = "", maxLength = 32) => {
  const el = node("input", "inbox-input"); el.setAttribute("aria-label", label);
  el.placeholder = placeholder; el.maxLength = maxLength; return el;
};
function readStored(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
async function clientToken() {
  const connect = () => {
    let token = localStorage.getItem(APPLICANT_KEY);
    if (!/^[a-f0-9]{64}$/u.test(token ?? "")) {
      token = [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(APPLICANT_KEY, token);
    }
    return token;
  };
  return navigator.locks ? navigator.locks.request(APPLICANT_KEY, connect) : connect();
}
function readRooms() {
  const stored = readStored(ROOMS_KEY, []);
  // Retain access to previously created inboxes while allowing only one new inbox.
  return Array.isArray(stored) ? stored.filter(r => /^[a-f0-9]{24}$/u.test(r?.id) &&
    (/^[a-f0-9]{64}$/u.test(r?.browserToken ?? r?.ownerKey) || r.managedByIp === true || r.managedByProfile === true))
    .slice(0, 10).map(r => ({ id: r.id, name: r.name,
      ...(/^[a-f0-9]{64}$/u.test(r.browserToken ?? r.ownerKey) ? { browserToken: r.browserToken ?? r.ownerKey } : r.managedByProfile ? { managedByProfile: true } : { managedByIp: true }) })) : [];
}
async function request(path, { method = "GET", body, room, applicantToken, signal, onCreated } = {}) {
  const timeout = AbortSignal.timeout(20000);
  const account = path.startsWith("/discord/") || room?.managedByProfile || body?.profileId ||
    (path.startsWith("/managed") && readStored(PROFILE_HINT, false));
  const response = await fetch(`${account ? ACCOUNT_API : API}${path}`, { method, cache: "no-store", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { Accept: "application/json", "X-Inbox-Client": await clientToken(), ...(body ? { "Content-Type": "application/json" } : {}),
      ...(room?.browserToken ? { Authorization: `Bearer ${room.browserToken}` } : {}),
      ...(applicantToken ? { "X-Inbox-Applicant": applicantToken } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const detail = typeof data?.error === "string" ? data.error : data?.error?.message;
    const error = new Error(typeof detail === "string" ? detail : "대장장이 서비스에 연결하지 못했습니다.");
    error.status = response.status; throw error;
  }
  if (path === "/discord/logout" || (path === "/discord/profile" && method === "DELETE")) rememberLogin(false);
  if (path === "/discord/profile" && method === "GET") rememberLogin(Boolean(data.profile));
  if (response.status === 201) onCreated?.();
  return data;
}
function modal(title, opener, compact = false) {
  const dialog = node("dialog", `inbox-dialog${compact ? " inbox-dialog--compact" : ""}`);
  const head = node("div", "inbox-head"), heading = node("h2", "", title);
  heading.id = `inbox-title-${crypto.randomUUID()}`; dialog.setAttribute("aria-labelledby", heading.id);
  head.append(heading, button("×", () => dialog.close(), "inbox-close"));
  head.lastChild.setAttribute("aria-label", "창 닫기");
  const content = node("div", "inbox-body"); dialog.append(head, content);
  const outside = (event) => {
    const bounds = dialog.getBoundingClientRect();
    return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
  };
  let pressedOutside = false;
  dialog.addEventListener("pointerdown", (event) => { pressedOutside = outside(event); });
  dialog.addEventListener("pointercancel", () => { pressedOutside = false; });
  dialog.addEventListener("click", (event) => { if (pressedOutside && outside(event)) dialog.close(); pressedOutside = false; });
  document.body.append(dialog); dialog.addEventListener("close", () => { dialog.remove(); opener?.focus(); }, { once: true });
  dialog.showModal(); return { dialog, content };
}
function selectBox(label, options) {
  const select = node("select", "inbox-input");
  select.setAttribute("aria-label",label);
  for (const [value,text] of options) select.append(new Option(text,value));
  return select;
}
function worldGrid(choices, choose, labels) {
  const grid = node("div","quote-world-grid");
  for (const world of choices) {
    const option = button(labels?.get(world) ?? world, () => choose(world));
    option.dataset.world = world;
    grid.append(option);
  }
  return grid;
}
function openWorldPicker(opener, choices, selected, onSelect, filters) {
  const { dialog, content } = modal(filters ? "월드 필터" : "월드 선택", opener, true);
  const choose = value => {
    onSelect(value);
    dialog.close();
  };
  // Keep directory filters separate from the real worlds offered to applicants.
  if (filters) content.append(worldGrid(filters.keys(), choose, filters));
  content.append(worldGrid(choices, choose));
  for (const option of content.querySelectorAll("[data-world]")) {
    option.setAttribute("aria-pressed", String(option.dataset.world === selected));
  }
  (content.querySelector('[aria-pressed="true"]') ?? content.querySelector("[data-world]"))?.focus();
}
function listingFields(current, multiplier, mode = "local", privateTerms = null) {
  const profile = mode === "profile";
  // Existing private rooms use their own saved fields, never a different room's browser defaults.
  const initial = mode === "local" || (mode === "local-edit" && current)
    ? listingPrefill(current) : current ?? privateTerms;
  const root = node("div", "inbox-listing-fields");
  const check = node("label", "inbox-listing-check"), enabled = node("input");
  enabled.type = "checkbox"; enabled.checked = mode !== "create" && Boolean(current);
  check.append(enabled, profile ? "개설 정보 기본값 저장" : "대장장이 목록 노출");
  const details = node("div", "inbox-listing-details");
  const discord = input("디스코드 초대 링크", "https://discord.gg/abc123", 120);
  discord.value = initial?.discord ?? ""; discord.autocomplete = "off"; discord.inputMode = "url"; discord.spellcheck = false;
  const discordLabel = node("label", "inbox-listing-label");
  const discordCaption = node("span");
  discordLabel.append(discordCaption, discord);
  const promotion = node("textarea", "inbox-input");
  promotion.maxLength = INBOX_PROMOTION_LIMIT; promotion.rows = 3;
  promotion.placeholder = "진행 시간이나 대장장이 배율을 소개해 주세요.";
  promotion.value = initial?.promotion ?? "";
  const promoLabel = node("label", "inbox-listing-label");
  const line = node("span", "inbox-listing-caption", "홍보 문구 (선택)");
  const count = node("span", "inbox-help");
  const update = () => { count.textContent = `${promotion.value.length}/${INBOX_PROMOTION_LIMIT}`; };
  promotion.addEventListener("input", update); update();
  line.append(count); promoLabel.append(line, promotion);
  const kit = {node,button,input,selectBox,worldGrid};
  const terms = buildTerms(initial, multiplier,kit);
  details.append(discordLabel,terms.root,promoLabel);
  root.append(check,details);
  const requiresLogin = mode === "local" || mode === "local-edit";
  const hint = node("span", "inbox-help", mode === "local-edit" ? "고유 프로필 연결 필요" : "디스코드 로그인 필요");
  if (requiresLogin) {
    enabled.disabled = true;
    enabled.checked = false;
    check.append(hint);
  }
  const sync = () => {
    details.hidden = profile && !enabled.checked;
    discord.required = !profile && enabled.checked;
    terms.setPublic(discord.required);
    discordCaption.replaceChildren("디스코드 초대 링크 ",
      discord.required ? node("strong", "inbox-required", "(필수)") : "(선택)");
  };
  enabled.addEventListener("change", sync); sync();
  if (current && mode !== "profile" && mode !== "create") {
    const warning = node("p", "inbox-help", mode==="edit" ? "목록과 고유 주소에서 내려갑니다. 프로필에 저장한 설정은 유지됩니다." : "비공개로 저장하면 목록에서 내려갑니다.");
    warning.hidden = true; root.append(warning);
    enabled.addEventListener("change", () => { warning.hidden = enabled.checked; });
  }
  const values = () => ({ discord: discord.value, promotion: promotion.value, ...terms.read() });
  return { root, unlock() { enabled.disabled = false; hint.remove(); }, readPrivate: () => enabled.checked ? null : inboxDetails(values()),
    read: () => enabled.checked ? values() : null };
}

function reportPromotion(item, opener) {
  const {dialog, content} = modal("홍보 신고", opener, true);
  const summary = node("div", "inbox-report-summary");
  summary.append(node("strong", "", item.name));
  summary.append(node("span","inbox-help",termsText(item)));
  if (item.promotion) summary.append(node("p", "inbox-promotion", item.promotion));
  summary.append(node("span", "inbox-help", item.discord));
  const field = node("label", "inbox-listing-label", "신고 사유");
  const reason = node("select", "inbox-input");
  reason.append(new Option("사유를 선택해 주세요", ""));
  for (const [value, label] of Object.entries(INBOX_REPORT_REASONS)) reason.append(new Option(label, value));
  field.append(reason);
  const feedback = node("p", "inbox-status is-error");
  feedback.setAttribute("role", "alert");
  const send = button("신고 보내기", async () => {
    send.disabled = true; reason.disabled = true;
    try {
      await request(`/${item.id}/report`, { method: "POST", body: {reason: reason.value, listingVersion: item.listingVersion} });
      opener.disabled = true; opener.textContent = "신고 완료";
      opener.setAttribute("aria-label", `${item.name} 신고 완료`);
      if (!dialog.open) return;
      const done = button("닫기", () => dialog.close());
      content.replaceChildren(node("strong", "", "신고가 접수되었습니다."), node("p", "inbox-help", "관리자가 홍보 내용을 검토합니다."), done);
      done.focus();
    } catch (error) {
      feedback.textContent = error.message;
      if (![404, 409, 410].includes(error.status)) { send.disabled = false; reason.disabled = false; }
    }
  }, "inbox-button is-primary");
  send.disabled = true;
  reason.addEventListener("change", () => { send.disabled = !reason.value; feedback.textContent = ""; });
  content.append(summary, field, node("p", "inbox-help", "신고 시 현재 공개 조건, 홍보 문구와 초대 링크가 관리자에게 전달됩니다."), feedback, send);
  reason.focus();
}

function inviteLink(discord, label = discord) {
  const link = node("a", "inbox-invite", label);
  link.href = inboxListing({discord}).discord;
  link.rel = "noopener noreferrer nofollow ugc";
  link.target = "_blank";
  return link;
}

function directoryCard(item, openForm, { filterWorld = "", showProfileLink = false } = {}) {
  const card = node("article", "inbox-directory-card");
  const header = node("div", "inbox-directory-head");
  const available = canApply(item);
  const state = node("span", "inbox-directory-state", item.full ? "정원 마감" : available ? "접수 중" : "일시정지");
  state.classList.toggle("is-open", available);
  const report = button("신고", event => reportPromotion(item, event.currentTarget), "inbox-button inbox-report");
  report.setAttribute("aria-label", `${item.name} 홍보 신고`);
  header.append(node("h3", "", item.name), state, report);
  const terms = node("div","quote-rates");
  const rateLine = (label, rate, selected) => {
    const line = node("div","quote-facts");
    line.classList.toggle("is-selected",selected);
    line.append(node("strong","",label),node("b","",rateText(rate)));
    terms.append(line);
  };
  const groups = rateGroups(item);
  for (const group of groups) {
    rateLine(groupLabel(groups,group),group.rate,group.worlds.includes(filterWorld));
    if (group.bands?.length) terms.append(node("p","inbox-help",bandText(group)));
  }
  if (serviceText(item)) terms.append(node("p","inbox-help",serviceText(item)));
  const counts = node("div","quote-counts");
  const used = item.waiting+item.working;
  counts.append(node("span","","대기 "+item.waiting+"건"),node("span","","진행 "+item.working+"건"),
    node("span","","접수 "+used+"/"+INBOX_ACTIVE_LIMIT));
  card.append(header,terms,counts);
  if (item.promotion) card.append(node("p", "inbox-promotion", item.promotion));
  const actions = node("div", "inbox-directory-actions");
  const link = inviteLink(item.discord);
  const contact = node("div", "inbox-contact");
  contact.append(node("span", "inbox-help", "디스코드"), link);
  const apply = node(available ? "a" : "button", "inbox-button", available ? "신청서 열기" : item.full ? "정원 마감" : "접수 중지");
  if (available) {
    if (openForm) apply.addEventListener("click", event=>{
      if (!event.ctrlKey && !event.shiftKey && !event.metaKey && !event.altKey) {event.preventDefault();openForm(item.id, filterWorld);}
    });
    apply.classList.add("is-primary"); apply.href = applicationAddress(item.id);
    apply.setAttribute("aria-label", `${item.name} 신청서 열기`);
  } else apply.disabled = true;
  if (showProfileLink && item.profileId) {
    const profile=node("a","inbox-help","고유 주소");
    profile.href=profileAddress(item.profileId);
    profile.rel="noopener";profile.target="_blank";
    contact.append(profile);
  }
  actions.append(contact, apply); card.append(actions);
  return card;
}

function quoteSummary(item) {
  const block = node("div","inbox-help quote-snapshot");
  if (item.conditions) block.append(node("span","","신청자 · "+conditionText(item.conditions)));
  if (item.quote) block.append(node("span","","접수 당시 · "+termsText(item.quote)));
  return block;
}

const RECENT_KEY = "maplestarforce:inbox-recent:v1";
const validId = id => /^[a-f0-9]{24}$/u.test(id);
function recentIds() {
  const ids=readStored(RECENT_KEY,[]);
  return Array.isArray(ids) ? ids.filter(validId).slice(0,20) : [];
}
function writeLocal(key,value) {
  try {localStorage.setItem(key,JSON.stringify(value));return true;} catch {return false;}
}
function rememberApplication(id,exists) {
  const ids=recentIds().filter(key=>key!==id);
  if(exists) ids.unshift(id);
  writeLocal(RECENT_KEY,ids.slice(0,20));
}
async function showApplications(opener) {
  const {content}=modal("내 신청",opener,true);
  const ids=recentIds();
  const empty=node("p","inbox-help","이 브라우저에서 신청한 내역이 없습니다.");
  if(!ids.length) {content.append(empty);return;}
  content.append(node("p","inbox-help","내 신청을 확인하고 있습니다…"));
  try {
    const {applications}=await request("/my-requests",{method:"POST",body:{ids},applicantToken:await clientToken()});
    content.replaceChildren();
    const present=new Set(applications.map(row=>row.id));
    writeLocal(RECENT_KEY,recentIds().filter(id=>!ids.includes(id)||present.has(id)));
    if(!applications.length) content.append(empty);
    for(const item of applications) {
      const card=node("article","inbox-directory-card");
      card.append(node("strong","",item.name+" · "+INBOX_STATUSES[item.status]),
        node("span","inbox-help",timeLabel(item.createdAt)+" · 장비 "+item.itemCount+"개"),quoteSummary(item));
      if(item.status!=="done") {
        const link=node("a","inbox-button",item.status==="waiting"?"신청 확인·수정·철회":"진행 확인");
        link.href=applicationAddress(item.id);card.append(link);
      }
      content.append(card);
    }
  } catch(e) { content.textContent=e.message; }
}

const timeLabel=ms=>new Date(ms).toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Seoul"});
function renderDirectory(content, onCount, getItems, openForm, renderLookup) {
  const bar=node("div","inbox-directory-bar");
  const summary=node("span","inbox-help","불러오는 중…");
  summary.setAttribute("role","status");
  const reload=button("새로고침",load);
  const mine=button("내 신청",event=>showApplications(event.currentTarget));
  const filter=node("div","quote-tools");
  const worldFilters = new Map([["", "전체 대장장이"]]);
  const world = button("", () => {
    openWorldPicker(world, WORLDS, world.value, value => {
      setWorld(value);
      changeFilter();
    }, worldFilters);
  }, "inbox-button inbox-world-trigger");
  world.setAttribute("aria-haspopup", "dialog");
  function setWorld(value) {
    world.value = value;
    world.textContent = worldFilters.get(value) ?? value;
    world.setAttribute("aria-label", "월드 필터 · " + world.textContent);
  }
  setWorld("");
  // The active slot is fixed while the directory dialog is open.
  let slotItems, equipmentHint = "현재 슬롯의 장비를 모두 목표 성수까지 맡길 수 있는 대장장이만 표시합니다.";
  try { slotItems = inboxItems(getItems?.()); }
  catch (error) { equipmentHint = error.message; }
  let equipmentOnly = false;
  const equipment = switchButton("현재 장비 신청 가능", false, () => {
    equipmentOnly = !equipmentOnly;
    setSwitchState(equipment, equipmentOnly);
    changeFilter();
  }, { disabled: !slotItems });
  equipment.title = equipmentHint;
  equipment.setAttribute("aria-description", equipmentHint);
  const order=selectBox("정렬",[["default","기본순"],["low","배율 낮은순"],["high","배율 높은순"]]);
  const dialog = content.closest("dialog");
  const results = node("div", "inbox-directory-results");
  const cards = node("div", "inbox-directory-cards");
  const unavailable = node("details", "inbox-directory-unavailable");
  const unavailableTitle = node("summary");
  const unavailableCards = node("div", "inbox-directory-cards");
  unavailable.append(unavailableTitle, unavailableCards);
  unavailable.addEventListener("toggle", () => {
    if (unavailable.open && unavailableCards.getBoundingClientRect().bottom >
        Math.min(results.getBoundingClientRect().bottom, dialog.getBoundingClientRect().bottom)) {
      unavailableTitle.scrollIntoView({ block: "start" });
    }
  });
  results.append(filter, cards, unavailable);
  results.hidden = true;
  const guide=node("a","inbox-help","예약 이용 방법");
  guide.href="./guide/starforce/#blacksmith";guide.target="_blank";guide.rel="noopener";
  bar.append(summary,mine,reload);filter.append(world,equipment,order);
  dialog.querySelector(".inbox-head .inbox-close").before(bar);
  // Keep the name and verification widget mounted across refreshes and filter changes.
  const disposeLookup = renderLookup?.(content);
  content.append(results, guide);
  let pending,timer,last,rooms=[];
  function draw() {
    results.hidden = false;
    cards.replaceChildren();
    unavailableCards.replaceChildren();
    unavailable.hidden = true;
    const matches = directoryRoomsForView(rooms, world.value, equipmentOnly ? slotItems : null);
    const available = matches.filter(canApply).length;
    const full = matches.filter(item => item.full).length;
    const paused = matches.length - available - full;
    summary.textContent = `신청 가능 ${available}명`;
    const extra = [full && `마감 ${full}명`, paused && `일시정지 ${paused}명`].filter(Boolean);
    if (extra.length) {
      const counts = node("span", "inbox-directory-extra");
      counts.append(...extra.map(text => node("span", "", text)));
      summary.append(counts);
    }
    if (!rooms.length) {
      cards.append(node("p", "inbox-directory-empty", "현재 공개된 대장장이가 없습니다."));
      return;
    }
    const selectedWorld = world.value;
    const sortRate = item => {
      if (selectedWorld) return worldRate(item,selectedWorld);
      const rates = rateGroups(item).map(group=>group.rate).filter(rate=>rate!=null);
      return !rates.length ? null : order.value === "low" ? Math.min(...rates) : Math.max(...rates);
    };
    if (order.value!=="default") matches.sort((a,b)=>{
      const left=sortRate(a), right=sortRate(b);
      return Number(left==null)-Number(right==null) ||
        (left-right)*(order.value==="low"?1:-1);
    });
    if (!matches.length) {
      const reason = equipmentOnly ? "현재 장비를 모두 맡길 수 있는 대장장이가 없습니다."
        : "선택한 월드의 대장장이가 없습니다.";
      cards.append(node("p", "inbox-help", reason), button("필터 초기화", () => {
        equipmentOnly = false;
        setSwitchState(equipment, false);
        setWorld(""); order.value = "default"; changeFilter();
      }));
      return;
    }
    for (const item of matches) {
      const card = directoryCard(item, openForm, { filterWorld: selectedWorld, showProfileLink: true });
      if (canApply(item)) cards.append(card);
      else unavailableCards.append(card);
    }
    if (full || paused) {
      unavailableTitle.textContent = [
        full && `정원 마감 ${full}명`,
        paused && `일시정지 ${paused}명`,
      ].filter(Boolean).join(" · ");
      unavailable.hidden = false;
      if (!cards.childElementCount) cards.append(node("p", "inbox-help", "지금 신청할 수 있는 대장장이가 없습니다."));
    }
  }
  function scrollToResults() {
    results.scrollTop = 0;
    const offset = results.getBoundingClientRect().top - dialog.getBoundingClientRect().top - dialog.clientTop;
    if (offset < 0) dialog.scrollTop += offset;
  }
  function changeFilter() {
    scrollToResults();
    draw();
  }
  order.onchange = changeFilter;
  async function load() {
    if(pending||document.hidden)return;
    clearTimeout(timer);
    const controller=new AbortController();pending=controller;reload.disabled=true;
    try {
      const data=await request("/directory",{signal:controller.signal});
      if(controller.signal.aborted)return;
      rooms=data.rooms;
      onCount({availableCount:rooms.filter(canApply).length});
      const snapshot=JSON.stringify(data);
      if(last!==snapshot){
        draw();last=snapshot;
      }
      reload.textContent="새로고침";
    } catch(e) {
      if(controller.signal.aborted)return;
      onCount(null); results.hidden = true; last = null;
      cards.replaceChildren(); unavailableCards.replaceChildren();
      summary.textContent=e.message;reload.textContent="다시 시도";
    } finally {
      if(!controller.signal.aborted){pending=null;reload.disabled=false;timer=setTimeout(load,15000);}
    }
  }
  document.addEventListener("visibilitychange",load);void load();
  return () => {
    clearTimeout(timer);
    pending?.abort();
    document.removeEventListener("visibilitychange", load);
    bar.remove();
    disposeLookup?.();
  };
}

let turnstilePromise;
async function botWidget(host, action, onState) {
  const { sitekey } = await request("/config");
  if (!sitekey) throw new Error("봇 확인 서비스가 준비되지 않았습니다.");
  turnstilePromise ??= new Promise((resolve, reject) => {
    if (window.turnstile) return resolve();
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    const timeout = setTimeout(fail, 20000);
    function fail() {
      clearTimeout(timeout);
      script.onload = script.onerror = null;
      script.remove();
      turnstilePromise = null;
      reject(new Error("봇 확인을 불러오지 못했습니다."));
    }
    script.async = true;
    script.onload = () => { clearTimeout(timeout); if (window.turnstile) resolve(); else fail(); };
    script.onerror = fail;
    document.head.append(script);
  });
  await turnstilePromise;
  if (!host.isConnected) return null;
  let token = "", interactive = false;
  function update(state, value = "") {
    token = value;
    interactive = state === "interactive";
    onState?.(state);
  }
  const id = window.turnstile.render(host, { sitekey, action, theme: "auto", language: "ko", size: host.clientWidth < 300 ? "compact" : "flexible",
    ...(onState && {
      appearance: "interaction-only", retry: "never",
      "before-interactive-callback": () => update("interactive"),
      "after-interactive-callback": () => { if (interactive) update("checking"); },
      "timeout-callback": () => update("checking"),
      "unsupported-callback": () => update("failed"),
    }),
    callback: value => update("ready", value),
    "expired-callback": () => update("checking"),
    "error-callback": () => { update("failed"); return Boolean(onState); },
  });
  return { token: () => token, reset() { token = ""; window.turnstile.reset(id); }, remove() { window.turnstile.remove(id); } };
}

function verifyAction(submit, host, action) {
  return verificationButton(submit, onState => {
    // Give each retry its own target so a late script cannot mount over the new widget.
    const target = node("div");
    host.replaceChildren(target);
    return botWidget(target, action, onState);
  });
}

export function installBlacksmithInbox(adapter) {
  if (!adapter) return;
  try {
    localStorage.removeItem("maplestarforce:inbox-alerts:v1");
    localStorage.removeItem("maplestarforce:inbox-opening:v1");
  } catch { /* Local storage may be disabled. */ }
  let rooms = readRooms();
  let room = rooms[0] ?? null, info = null, requests = [], revision = -1;
  let panel = null, list = null, status = null, controls = null, filters = null, requestFilter = null, pollTimer, controller, generation = 0, backoff = 0;
  let requestSearch = "";
  let history = { page: 0, pages: 1, total: 0 }, pagination = null, searchTimer;
  let panelCleanup = null;
  let entryMode = entryTabs[0][0];
  let connection = null;
  let countSample = null, countRequest = null, countTimer, countExpiry;
  let counts = { waiting: 0, working: 0, done: 0 };
  const expanded = new Set();
  let active = null, drafts = new Map();
  let useApplicant = false;
  const settingBox = document.querySelector(".card--settings");
  const applicantSwitch = switchButton("신청자 조건", false, () => {
    useApplicant = !useApplicant;
    setSwitchState(applicantSwitch,useApplicant);
    if (active) adapter.setConditions(useApplicant ? active.conditions : null);
    renderCosts();
  });
  applicantSwitch.title = "신청별 이벤트·MVP·PC방을 적용합니다. 월드별 배율은 접수 당시 기준으로 적용합니다.";
  applicantSwitch.classList.add("inbox-condition-switch");
  settingBox.append(applicantSwitch);
  function syncSwitch() {
    applicantSwitch.hidden = !room || Boolean(active && !active.conditions) || Boolean(new URL(location.href).searchParams.get("inbox"));
  }
  syncSwitch();
  const head = document.querySelector(".page__head");
  const launch = head.querySelector(".inbox-launch") ?? node("button", "result-share-button inbox-launch");
  launch.type = "button"; launch.disabled = false;
  launch.addEventListener("click", () => showInbox());
  launch.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 12-8.4 8.4a2.1 2.1 0 0 1-3-3L12 9"/><path d="m9 6 3-3 9 9-3 3z"/></svg>';
  const launchLabel = node("span"); launch.append(launchLabel); updateBadge();
  const actions = head.querySelector(".equipment-text-actions");
  if (actions) actions.before(launch);
  else (head.querySelector(".page__title-row") ?? head).append(launch);
  const workspace = node("div", "inbox-workspace"); workspace.hidden = true;
  document.querySelector(".enhance-toolbar").before(workspace);
  const persistRooms = () => { try { localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms)); } catch { throw new Error("브라우저에 대장장이 정보를 저장하지 못했습니다. 사이트 저장 공간을 확인해 주세요."); } };
  try { if (rooms.length) persistRooms(); } catch { /* Existing credentials remain available in this tab. */ }
  const message = (text, error = false) => {
    if (status) {
      status.textContent = text; status.hidden = !text; status.classList.toggle("is-error", error);
    }
  };
  function updateBadge() {
    const showCount = !room && countSample && countSample.expiresAt > Date.now();
    const text = room ? `대장장이 대기열${info ? ` · 대기 ${counts.waiting}` : ""}` : "대장장이 예약";
    if (showCount) launch.dataset.available = String(countSample.value);
    else delete launch.dataset.available;
    launchLabel.textContent = text;
    launch.dataset.short = room ? "대기열" : "예약";
    launch.title = showCount ? `${text} · 신청 가능 ${countSample.value}명${countSample.stale ? " (최근 확인 기준)" : ""}` : text;
    launch.setAttribute("aria-label", launch.title);
  }
  function setAvailableCount(data, requestedAt = Date.now()) {
    // The open directory is fresher than any in-flight header request.
    countRequest?.abort(); countRequest = null;
    clearTimeout(countExpiry);
    countSample = room ? null : countSnapshot(countSample, data, requestedAt);
    if (countSample) countExpiry = setTimeout(updateBadge, countSample.expiresAt - Date.now());
    updateBadge();
  }
  function scheduleCount() {
    clearTimeout(countTimer);
    if (room || launch.hidden || document.hidden) return;
    countTimer = setTimeout(refreshAvailableCount, nextCountDelay());
  }
  async function refreshAvailableCount() {
    if (room || launch.hidden || document.hidden) return;
    scheduleCount();
    updateBadge();
    if (connection || countRequest || document.querySelector("dialog[open] .inbox-directory-bar")) return;
    const pending = new AbortController();
    countRequest = pending;
    const requestedAt = Date.now();
    let data = null;
    try {
      data = await request("/directory?countOnly=1", {signal:pending.signal});
    } catch { /* Keep only an unexpired sample. Never infer zero from failure. */ }
    if (countRequest !== pending) return;
    countRequest = null;
    setAvailableCount(data, requestedAt);
  }
  async function copy(value, label, opener) {
    try {
      await navigator.clipboard.writeText(value);
      opener.querySelector(".inbox-copy-feedback")?.remove();
      const feedback = node("span", "inbox-copy-feedback", "복사완료"); feedback.setAttribute("role", "status");
      opener.classList.add("inbox-copy"); opener.append(feedback);
      setTimeout(() => feedback.remove(), 1800);
    }
    catch {
      const { content } = modal(label, opener, true);
      const field = input(label); field.value = value; field.readOnly = true;
      content.append(field, node("p", "inbox-help", "아래 내용을 선택해 복사하세요.")); field.select();
    }
  }
  function leave() {
    adapter.leaveRequest(); active = null; syncSwitch(); workspace.hidden = true; workspace.replaceChildren(); renderList();
  }
  function changeRoom(next) {
    if (active) leave();
    if (next?.id !== room?.id) {
      useApplicant = false;
      setSwitchState(applicantSwitch, false);
    }
    room = next; syncSwitch(); revision = -1; requests = []; info = null; requestFilter = null; requestSearch = ""; history = { page: 0, pages: 1, total: 0 }; counts = { waiting: 0, working: 0, done: 0 }; expanded.clear(); generation += 1; controller?.abort(); controller = null;
    backoff = 0;
    clearTimeout(countTimer);
    renderPanel(); setAvailableCount(null); void poll();
    if (!room) void refreshAvailableCount();
  }
  async function restoreManagedRoom(includeCount = false) {
    if (room) return;
    if (connection) return connection;
    const epoch = generation, requestedAt = Date.now();
    let legacy = false;
    connection = request(includeCount ? "/managed?includeCount=1" : "/managed").then(data => {
      if (generation !== epoch || room) return;
      if (!data.room && includeCount) {
        legacy = !Object.hasOwn(data, "count");
        if (!legacy) setAvailableCount(data.count, requestedAt);
      }
      if (!/^[a-f0-9]{24}$/u.test(data.room?.id ?? "")) return;
      if (data.room.managedByProfile) {
        profiles.restore(data.room);
        return;
      }
      // Legacy rooms only. The server rechecks the creation IP.
      const next = { id: data.room.id, name: data.room.name, managedByIp: true };
      rooms = [next, ...rooms];
      try { persistRooms(); } catch { /* The current tab can still manage the room. */ }
      changeRoom(next);
    }).catch(error => { message(error.message, true); }).finally(() => {
      connection = null;
      if (!room && panel?.querySelector(".inbox-connection")) renderPanel();
      if (!room && includeCount && generation === epoch) {
        if (legacy) void refreshAvailableCount();
        else scheduleCount();
      }
    });
    return connection;
  }
  function forgetRoom(id) {
    if (active?.roomId === id) leave();
    const prefix = draftKey(id, "");
    for (const key of drafts.keys()) if (key.startsWith(prefix)) drafts.delete(key);
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
    } catch { /* Server disposal still succeeds when browser storage is unavailable. */ }
    rooms = rooms.filter(r => r.id !== id);
    try { persistRooms(); } catch { /* A later visit will also remove the expired room. */ }
    if (room?.id === id) changeRoom(rooms[0] ?? null);
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!room || document.hidden || controller) return;
    const interval = panel?.open ? OWNER_POLL_INTERVAL : OWNER_IDLE_INTERVAL;
    pollTimer = setTimeout(() => void poll(), Math.max(backoff, interval));
  }
  async function poll() {
    clearTimeout(pollTimer);
    if (!room || document.hidden || controller) return;
    const selected = room, epoch = generation, pending = new AbortController(); controller = pending;
    try {
      const query = new URLSearchParams({ revision, includeItems: "1", historyPage: history.page, search: requestSearch });
      const data = await request(`/${selected.id}?${query}`, { room: selected, signal: pending.signal });
      if (epoch !== generation) return;
      // Pick up an already open listing only for the creating browser, never by IP alone.
      if (selected.browserToken && !data.room.profileId && data.room.listing && !info) {
        rememberListing(listingPrefill(data.room.listing));
      }
      info = data.room;
      if (!data.unchanged) {
        if (active && data.requests.some(item => item.id === active.id && (item.status === "blocked" || (item.version ?? 0) !== active.version))) leave();
        requests = data.requests; revision = info.revision;
        history = data.history ?? { page: 0, pages: 1, total: 0 };
        counts = data.counts ?? { waiting: requests.filter(item => item.status === "waiting").length, working: requests.filter(item => item.status === "working").length, done: history.total };
        renderList(); renderControls(); renderHeader(); updateBadge();
      }
      backoff = 0;
      message("");
    } catch (error) {
      if (error.name !== "AbortError" && epoch === generation) {
        if (error.status === 404 || error.status === 410 || (error.status === 401)) {
          forgetRoom(selected.id); message(error.message, true);
          void restoreManagedRoom();
        } else { backoff = Math.min((backoff || OWNER_POLL_INTERVAL) * 2, 60000); message(error.message, true); }
      }
    } finally {
      if (controller === pending) controller = null;
      if (epoch === generation) schedulePoll();
    }
  }
  let needsDiscovery = !room;
  function refreshHeader() {
    if (document.hidden) return;
    if (room) return poll();
    if (launch.hidden) return;
    if (!needsDiscovery) return refreshAvailableCount();
    needsDiscovery = false;
    return restoreManagedRoom(true);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { clearTimeout(pollTimer); clearTimeout(countTimer); }
    else void refreshHeader();
  });
  window.addEventListener("online", refreshHeader);
  window.addEventListener("storage", (event) => {
    if (event.key !== ROOMS_KEY && event.key !== null) return;
    const saved = readRooms(), previousId = room?.id;
    rooms = saved;
    if (previousId && !saved.some(r => r.id === previousId)) { forgetRoom(previousId); return; }
    const selected = saved.find(r => r.id === previousId) ?? saved[0] ?? null;
    if (selected?.id !== previousId) changeRoom(selected);
    else { room = selected; renderPanel(); }
  });
  function saveDraft(roomId, id, items, version) {
    const key = draftKey(roomId, id), value = { version, items }; drafts.set(key, value);
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { if (active?.id === id) workspace.querySelector(".inbox-workspace__name").textContent = `${active.nickname} · 작업 저장 공간 부족`; }
  }
  function requestDraft(roomId, id, version = 0) {
    const key = draftKey(roomId, id), saved = drafts.get(key) ?? readStored(key, null);
    const items = Array.isArray(saved) ? (version === 0 ? saved : null) : saved?.version === version ? saved.items : null;
    // Only trusted calculator drafts may restore edited prices and strategies.
    try { if (Array.isArray(items)) { inboxItems(items); return items; } } catch { /* stale draft */ }
    return null;
  }
  async function loadApplication(item, opener) {
    opener.disabled = true;
    const selected = room, epoch = generation;
    let complete;
    try {
      const data = await request(`/${selected.id}/requests/${item.id}`, { room: selected });
      if (generation !== epoch) return;
      // Claim the exact version before opening it, so an applicant edit or
      // withdrawal racing this load never opens stale equipment.
      if (data.status === "waiting") await request(`/${selected.id}/requests/${item.id}`, { method: "PATCH", room: selected, body: { status: "working", version: data.version } });
      if (generation !== epoch) return;
      const version = data.version ?? 0, draft = requestDraft(selected.id, item.id, version);
      enableCalculatorStoragePersistence();
      const conditions = quoteConditions(JSON.parse(data.conditions ?? "null"));
      active = { ...item, roomId: selected.id, version, conditions };
      adapter.openRequest(`${selected.id}:${item.id}`, inboxItems(data.items), draft,
        items => saveDraft(selected.id, item.id, items, version), useApplicant ? conditions : null, true, planForQuote(data.quote));
      syncSwitch();
      complete = button("완료", (event) => void completeApplication(event.currentTarget), "inbox-button is-primary");
      const error = node("p", "inbox-workspace__status inbox-status is-error"); error.hidden = true; error.setAttribute("role", "alert");
      workspace.replaceChildren(node("strong", "inbox-workspace__name", `${item.nickname} · 신청 장비 작업 중`),
        complete, button("대기열", () => showInbox()), button("내 슬롯으로 돌아가기", leave), error);
      if (conditions || data.quote) workspace.append(quoteSummary(data));
      workspace.hidden = false;
      panel?.close();
      revision = -1; void poll();
    } catch (error) { message(error.message, true); revision = -1; void poll(); }
    finally { opener.disabled = false; if (complete) complete.disabled = false; }
  }
  async function completeApplication(opener) {
    const current = active, selected = rooms.find(r => r.id === current?.roomId);
    if (!current || !selected) return;
    opener.disabled = true;
    const errorBox = workspace.querySelector(".inbox-workspace__status");
    errorBox.textContent = ""; errorBox.hidden = true;
    try {
      await request(`/${selected.id}/requests/${current.id}`, { method: "PATCH", room: selected, body: { status: "done" } });
      if (active === current) leave();
      if (room?.id === selected.id) {
        requests = requests.map(item => item.id === current.id ? { ...item, status: "done" } : item);
        revision = -1; renderList(); updateBadge(); void poll();
      }
      return true;
    } catch (error) {
      if (active === current) { errorBox.textContent = error.message; errorBox.hidden = false; }
      message(error.message, true);
      return false;
    } finally { opener.disabled = false; }
  }
  function renderList() {
    if (!list) return;
    const scrollTop = list.scrollTop;
    renderFilters();
    renderPagination();
    list.replaceChildren();
    if (!room || !requests.length) return;
    for (const item of inboxRequestsForView(requests, requestFilter, requestSearch)) {
      const row = node("article", "inbox-request");
      if (active?.id === item.id && active.roomId === room.id) row.classList.add("is-active");
      const text = node("div", "inbox-request__text");
      const heading = node("div", "inbox-request__heading");
      const time = node("time", "inbox-help inbox-request__time", new Date(item.createdAt).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }));
      time.dateTime = new Date(item.createdAt).toISOString();
      heading.append(node("strong", "", item.nickname), document.createTextNode(" "), time);
      const summary = node("span", "inbox-help inbox-request__summary"); summary.dataset.requestId = item.id;
      text.append(heading, summary);
      if (item.conditions || item.quote) text.append(quoteSummary(item));
      let details;
      if (Array.isArray(item.items)) {
        details = node("details", "inbox-request__equipment");
        const toggle = node("summary", "", "장비 보기");
        const preview = node("pre", "inbox-equipment", formatEquipmentText(inboxItems(item.items)));
        details.append(toggle, preview); details.open = expanded.has(item.id);
        details.addEventListener("toggle", () => { if (details.open) expanded.add(item.id); else expanded.delete(item.id); });
      }
      if (item.status === "blocked") {
        row.classList.add("is-blocked");
        heading.append(node("span", "inbox-request__blocked", "차단됨"));
        const unblock = button("차단 해제", async () => {
          if (!window.confirm(`${item.nickname}님의 차단을 해제할까요? 차단 기록은 목록에서 제거됩니다.`)) return;
          const selected = room;
          try {
            unblock.disabled = true;
            await request(`/${selected.id}/requests/${item.id}/block`, { method: "DELETE", room: selected, body: { blockedAt: item.blockedAt } });
            revision = -1; void poll();
          } catch (error) { message(error.message, true); unblock.disabled = false; }
        });
        row.append(text, unblock); if (details) row.append(details); list.append(row);
        continue;
      }
      const select = node("select", "inbox-input"); select.setAttribute("aria-label", `${item.nickname} 처리 상태`);
      Object.entries(INBOX_STATUSES).forEach(([value, label]) => { const option = node("option", "", label); option.value = value; select.append(option); });
      select.value = item.status;
      select.addEventListener("change", async () => {
        const selected = room;
        if(select.value === "done" && active?.id === item.id && active.roomId === selected.id) {
          if(!await completeApplication(select))select.value = item.status;
          return;
        }
        try {
          select.disabled = true;
          await request(`/${selected.id}/requests/${item.id}`, { room: selected, method: "PATCH", body: { status: select.value,version:item.version } });
          revision = -1; void poll();
        }
        catch (error) { message(error.message, true); select.value = item.status; }
        finally { select.disabled = false; }
      });
      const load = button("장비 불러오기", () => void loadApplication(item, load), "inbox-button is-primary");
      const remove = button("거절", async () => {
        if (!window.confirm(`${item.nickname}님의 신청을 거절할까요?`)) return;
        const selected = room;
        try {
          remove.disabled = true; await request(`/${selected.id}/requests/${item.id}`, { method: "DELETE", room: selected });
          if (active?.id === item.id) leave();
          localStorage.removeItem(draftKey(selected.id, item.id)); drafts.delete(draftKey(selected.id, item.id));
          revision = -1; void poll();
        } catch (error) { message(error.message, true); remove.disabled = false; }
      });
      const block = button("차단", async () => {
        if (!window.confirm(`${item.nickname}님의 신청을 거절하고 이번 대장장이의 재신청을 차단할까요?`)) return;
        const selected = room;
        try {
          block.disabled = true;
          await request(`/${selected.id}/requests/${item.id}/block`, { method: "POST", room: selected, body: {} });
          if (active?.id === item.id) leave();
          localStorage.removeItem(draftKey(selected.id, item.id)); drafts.delete(draftKey(selected.id, item.id));
          history.page = Number.MAX_SAFE_INTEGER; reloadView();
        } catch (error) { message(error.message, true); block.disabled = false; }
      }, "inbox-button is-danger");
      row.append(text, select, load, remove, block); if (details) row.append(details); list.append(row);
    }
    renderCosts();
    list.scrollTop = scrollTop;
  }
  function requestCost(item) {
    try {
      if (active?.roomId === room.id && active.id === item.id) return adapter.currentQuote();
      const draft = requestDraft(room.id,item.id,item.version ?? 0);
      const conditions = useApplicant && item.conditions ? JSON.parse(item.conditions) : null;
      return adapter.getExpectedCost(inboxItems(item.items),draft,conditions,planForQuote(item.quote));
    } catch { return null; }
  }
  function renderCosts() {
    if (!list || !room) return;
    const entries = new Map(requests.map(item => [item.id, item]));
    for (const summary of list.querySelectorAll(".inbox-request__summary")) {
      const item = entries.get(summary.dataset.requestId);
      if (!item) continue;
      const cost = requestCost(item);
      const amount = Number.isFinite(cost) ? `${expectedCostFormat.format(cost / MESO_PER_EOK)}억메소` : "계산 불가";
      summary.textContent = `장비 ${item.itemCount}개 · ${useApplicant && item.conditions ? "신청자 조건" : "견적"} ${amount}`;
    }
  }
  adapter.onCalculationChange(renderCosts);
  function renderFilters() {
    if (!filters) return;
    for (const filter of filters.children) {
      const value = filter.dataset.status, selected = value === requestFilter;
      const label = INBOX_STATUSES[value], limit = value === "done" ? INBOX_HISTORY_LIMIT : INBOX_ACTIVE_LIMIT;
      filter.textContent = `${label}·${counts[value] ?? 0}/${limit}`;
      filter.title = `${label} 신청만 보기 · 다시 누르면 전체 보기${value === "done" ? "" : ` · 대기·진행 합계 ${INBOX_ACTIVE_LIMIT}건`}`;
      filter.setAttribute("aria-pressed", String(selected));
      filter.classList.toggle("is-primary", selected);
      filter.disabled = !room;
    }
  }
  function reloadView() {
    revision = -1; generation += 1; controller?.abort(); controller = null; void poll();
  }
  function renderPagination() {
    if (!pagination) return;
    pagination.replaceChildren();
    pagination.hidden = !room || (["waiting", "working"].includes(requestFilter) && !counts.blocked) || history.pages < 2;
    if (pagination.hidden) return;
    const prev = button("이전", () => { history.page -= 1; reloadView(); }); prev.disabled = history.page === 0;
    const next = button("다음", () => { history.page += 1; reloadView(); }); next.disabled = history.page + 1 >= history.pages;
    pagination.append(node("span", "inbox-help", `${counts.blocked ? "완료·차단" : "완료"} ${history.total}건 · ${history.page + 1} / ${history.pages}`), prev, next);
  }
  const profiles = profileTools({
    node,input,button,request,modal,copy,listingFields,multiplier:adapter.multiplier,directoryCard,
    refresh:renderPanel,
    restore(next) {
      rooms=[next,...readRooms().filter(r=>r.id!==next.id && !r.managedByProfile)];
      try {persistRooms();} catch { /* Login can restore the current account again. */ }
      changeRoom(next);
    },
    signedOut() {
      for (const r of rooms.filter(r=>r.managedByProfile)) forgetRoom(r.id);
      if (!room) entryMode="create";
      renderPanel();
    },
  });
  function publicAddress() { return applicationAddress(room.id); }
  function showDirectory(opener) {
    const {dialog, content} = modal("열린 대장장이", opener);
    dialog.classList.add("inbox-dialog--directory");
    const dispose = renderDirectory(content, setAvailableCount, adapter.getItems);
    dialog.addEventListener("close", dispose, {once:true});
  }
  function editListing(opener) {
    const selected = room;
    const {dialog, content} = modal("목록 공개 설정", opener, true);
    const fields = listingFields(info.listing, adapter.multiplier,info.profileId ? "edit" : "local-edit",info.privateTerms);
    if (!info.profileId && info.primary) {
      content.append(button("고유 프로필 연결", () => {
        dialog.close();
        void profiles.settings(opener, selected);
      }));
    }
    if (info.listingHidden) {
      content.append(node("p", "inbox-help", "관리자가 이 대장장이를 목록에서 숨겼습니다. 내용을 수정해도 관리자가 숨김을 해제하기 전까지는 공개되지 않습니다."));
    }
    const error = node("p", "inbox-status is-error");
    error.setAttribute("role", "alert"); error.hidden = true;
    fields.root.addEventListener("input", () => { error.hidden = true; });
    const save = button("저장", async () => {
      save.disabled = true; error.hidden = true;
      try {
        const values = fields.read(), listing = publicInboxListing(values);
        const privateTerms = fields.readPrivate();
        await request(`/${selected.id}`, {room:selected, method:"PATCH", body:privateTerms ? {privateTerms} : {listing}});
        if (!info?.profileId) rememberListing(values);
        dialog.close();
        if (selected.id === room?.id) reloadView();
      } catch (e) {
        error.textContent = e.message; error.hidden = false;
      } finally { save.disabled = false; }
    }, "inbox-button is-primary");
    content.append(fields.root, error, save);
  }
  function renderControls() {
    if (!controls || !room) return;
    panelCleanup?.();
    controls.replaceChildren();
    const address = input("신청 접수 주소"); address.value = publicAddress(); address.readOnly = true;
    const updateFade = () => {
      const remaining = address.scrollWidth - address.clientWidth - address.scrollLeft;
      address.parentElement?.classList.toggle("has-address-overflow", remaining > 1);
    };
    const observer = new ResizeObserver(updateFade);
    observer.observe(address);
    address.addEventListener("scroll", updateFade);
    panelCleanup = () => {
      observer.disconnect();
      address.removeEventListener("scroll", updateFade);
    };
    const settings = button(info?.listingHidden ? "목록 설정 · 관리자 숨김" : info?.listing ? "목록 설정 · 공개" : "목록 설정 · 비공개", event => editListing(event.currentTarget));
    settings.disabled = !info;
    controls.append(address,
      button("접수 주소 복사", (event) => void copy(publicAddress(), "접수 주소", event.currentTarget)),
      button(info?.accepting === false ? "접수 재개" : "접수 일시 중지", async () => {
        try { await request(`/${room.id}`, { room, method: "PATCH", body: { accepting: info?.accepting === false } }); reloadView(); }
        catch (error) { message(error.message, true); }
      }),
      settings,
      button("대장장이 종료", async (event) => {
        const selected = room, trigger = event.currentTarget;
        if (!window.confirm(`${info?.name ?? selected.name} 대장장이를 종료할까요? 접수된 모든 신청과 이 브라우저의 작업이 삭제됩니다.`)) return;
        trigger.disabled = true;
        try {
          await request(`/${selected.id}`, { room: selected, method: "DELETE" });
          forgetRoom(selected.id); message("대장장이를 종료했습니다.");
        } catch (error) {
          if (error.status === 404 || error.status === 410) forgetRoom(selected.id);
          message(error.message, true); trigger.disabled = false;
        }
      }, "inbox-button is-danger"));
  }
  function renderHeader() {
    if (!panel?.open) return;
    const heading = panel.querySelector(".inbox-head h2");
    if (!heading.parentElement.classList.contains("inbox-heading-group")) {
      const group = node("div", "inbox-heading-group"); heading.before(group); group.append(heading);
    }
    heading.replaceChildren();
    if (room) heading.textContent = info?.name ?? room.name;
    else {
      const tabs = node("span", "inbox-entry-tabs");
      tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "대장장이 예약 메뉴");
      for (const [index, [mode, label]] of entryTabs.entries()) {
        const tab = button(label, () => {
          if (entryMode === mode) return;
          entryMode = mode; renderPanel();
          panel.querySelector('.inbox-entry-tabs [aria-selected="true"]')?.focus();
        }, `inbox-button${entryMode === mode ? " is-primary" : ""}`);
        tab.id = `${heading.id}-${mode}`;
        tab.setAttribute("role", "tab"); tab.setAttribute("aria-selected", String(entryMode === mode));
        tab.setAttribute("aria-controls", `${heading.id}-entry`); tab.tabIndex = entryMode === mode ? 0 : -1;
        tab.addEventListener("keydown", event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const step = event.key === "ArrowLeft" ? -1 : 1;
          const next = event.key === "Home" ? 0 : event.key === "End" ? entryTabs.length - 1 : (index + step + entryTabs.length) % entryTabs.length;
          entryMode = entryTabs[next][0];
          renderPanel(); panel.querySelector('.inbox-entry-tabs [aria-selected="true"]')?.focus();
        });
        tabs.append(tab);
      }
      heading.append(tabs);
    }
    panel.querySelector(".inbox-header-expiry")?.remove();
    panel.querySelector(".inbox-open-directory")?.remove();
    panel.querySelector(".smith-settings")?.remove();
    if (room && info?.primary) heading.parentElement.append(button("고유 프로필",e=>profiles.settings(e.currentTarget,room),"inbox-button smith-settings"));
    if (room) {
      heading.parentElement.append(button("열린 대장장이", event => showDirectory(event.currentTarget), "inbox-button inbox-open-directory"));
    }
    if (room && Number.isFinite(info?.expiresAt)) {
      const expiry = node("span", "inbox-header-expiry");
      const time = node("time", "", new Date(info.expiresAt).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
      }));
      time.dateTime = new Date(info.expiresAt).toISOString();
      expiry.append(document.createTextNode("자동 종료 예정 "), time); heading.after(expiry);
    }
  }
  function renderPanel() {
    if (!panel?.open) return;
    panel.classList.toggle("inbox-dialog--queue", Boolean(room));
    panel.classList.toggle("inbox-dialog--directory", !room);
    panel.classList.toggle("inbox-dialog--create", !room && entryMode === "create");
    panelCleanup?.(); panelCleanup = null;
    const body = panel.querySelector(".inbox-body"); body.replaceChildren();
    renderHeader();
    status = node("p", "inbox-status"); status.setAttribute("role", "status"); status.hidden = true; body.append(status);
    if (!room) {
      controls = list = filters = pagination = null;
      const empty = node("div", "inbox-empty-state");
      const heading = panel.querySelector(".inbox-head h2");
      empty.id = `${heading.id}-entry`; empty.setAttribute("role", "tabpanel");
      empty.setAttribute("aria-labelledby", `${heading.id}-${entryMode}`);
      body.append(empty);
      if (connection) {
        empty.append(node("p", "inbox-help inbox-connection", "대장장이 관리 정보를 확인하고 있습니다…"));
        return;
      }
      if (entryMode === "directory") {
        empty.classList.add("inbox-directory");
        panelCleanup = renderDirectory(empty, setAvailableCount, adapter.getItems, openForm, renderFindForm);
      } else void prepareCreateForm(empty);
      return;
    }
    if (rooms.length > 1) {
      const toolbar = node("div", "inbox-toolbar");
      const select = node("select", "inbox-input"); select.setAttribute("aria-label", "내 대장장이 선택");
      rooms.forEach(r => { const option = node("option", "", r.name); option.value = r.id; select.append(option); });
      select.value = room.id; select.onchange = () => changeRoom(rooms.find(r => r.id === select.value)); toolbar.append(select); body.append(toolbar);
    }
    controls = node("section", "inbox-controls"); list = node("section", "inbox-list"); list.setAttribute("aria-label", "받은 신청 목록"); body.append(controls);
    list.id = `inbox-list-${crypto.randomUUID()}`;
    const queue = node("div", "inbox-queue");
    filters = node("div", "inbox-filters"); filters.setAttribute("role", "group"); filters.setAttribute("aria-label", "신청 상태 필터");
    for (const [value, label] of Object.entries(INBOX_STATUSES)) {
      const filter = button(label, () => { requestFilter = requestFilter === value ? null : value; renderList(); });
      filter.dataset.status = value; filter.setAttribute("aria-controls", list.id);
      filters.append(filter);
    }
    controls.hidden = !room;
    const search = input("신청자 검색", "닉네임·초성 검색"); search.type = "search"; search.classList.add("inbox-search");
    search.value = requestSearch; search.disabled = !room; search.setAttribute("aria-controls", list.id);
    search.addEventListener("input", () => {
      requestSearch = search.value; history.page = 0; renderList(); clearTimeout(searchTimer);
      searchTimer = setTimeout(reloadView, 350);
    });
    const listToolbar = node("div", "inbox-list-toolbar"); listToolbar.append(filters, search);
    pagination = node("div", "inbox-pagination"); pagination.setAttribute("aria-label", "완료 내역 페이지");
    queue.append(listToolbar, list, pagination); body.append(queue); renderControls(); renderList();
  }
  function showInbox() {
    if (panel?.open) return;
    panel = modal("대장장이 대기열", launch).dialog;
    panel.addEventListener("close", () => { panelCleanup?.(); panelCleanup = null; panel = null; list = null; controls = null; filters = null; status = null; schedulePoll(); }, { once: true });
    const pending = restoreManagedRoom();
    renderPanel(); void pending; void poll();
  }
  function renderFindForm(content) {
    const dialog = panel, form = node("form", "inbox-find-form");
    const title = node("h3", "", "대장장이 이름 검색");
    title.append(" ", node("small", "", "(비공개 대장장이 포함)"));
    title.id = `${content.id}-lookup`;
    form.setAttribute("aria-labelledby", title.id);
    const name = input("신청할 대장장이 이름", "정확한 대장장이 이름"), bot = node("div", "inbox-bot");
    name.required = true; name.autocomplete = "off";
    const error = node("p", "inbox-status is-error"); error.hidden = true; error.setAttribute("role", "status");
    const submit = node("button", "inbox-button is-primary", "신청서 열기"); submit.type = "submit";
    const controller = new AbortController();
    const { signal } = controller;
    const verification = verifyAction(submit, bot, "inbox_lookup");
    name.addEventListener("focus", verification.start);
    name.addEventListener("input", () => { error.hidden = true; void verification.start(); });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (signal.aborted || !dialog.open || !verification.begin()) return;
      error.hidden = true;
      let token;
      try {
        const label = inboxLabel(name.value);
        token = verification.token();
        const result = await request("/lookup", { method: "POST", body: { name: label, token }, signal });
        if (!signal.aborted && dialog.open) openForm(result.room.id);
      } catch (e) {
        if (!signal.aborted) { error.textContent = e.message; error.hidden = false; }
      } finally {
        if (dialog.open) verification.finish(Boolean(token));
      }
    });
    form.append(title, name, submit, bot, error);
    content.append(form);
    return () => { controller.abort(); verification.remove(); };
  }
  async function prepareCreateForm(content) {
    content.append(node("p","inbox-help","진행자 설정 확인 중…"));
    let account;
    try { account = await request("/discord/profile"); }
    catch {
      if (!content.isConnected) return;
      content.replaceChildren(node("p","inbox-help","고유 대장장이 프로필을 확인하지 못했습니다."),
        button("다시 시도",renderPanel),button("로그인 없이 계속",()=>{
          content.replaceChildren();renderCreateForm(content,null);
        }));
      return;
    }
    if (!content.isConnected || room) return;
    if (account.room) {profiles.restore(account.room);return;}
    content.replaceChildren();
    renderCreateForm(content,account);
  }
  function renderCreateForm(content,account) {
    if (rooms.length) return;
    const dialog = panel;
    const name = input("대장장이 이름", "예: OO장이"), bot = node("div", "inbox-bot"), error = node("p", "inbox-status is-error");
    const nameLabel = node("label", "inbox-listing-label", "대장장이 이름");
    nameLabel.append(name);
    let profile = account?.profile;
    name.value = profile?.name ?? "";
    let fields = listingFields(profile?.listing ?? null, adapter.multiplier, profile ? "create" : "local");
    const clearError = () => { error.textContent = ""; };
    name.addEventListener("input", clearError);
    let listingEdited = false;
    fields.root.addEventListener("input", () => { listingEdited = true; });
    fields.root.addEventListener("click", event => {
      if (event.target.closest("button")) listingEdited = true;
    });
    fields.root.addEventListener("input", clearError);
    if (account) {
      const banner = profiles.banner(account, error, data => {
        if (data.room) { profiles.restore(data.room); return; }
        profile = data.profile;
        if (!name.value) name.value = profile.name ?? "";
        if (!listingEdited) {
          const previous = fields.root;
          fields = listingFields(profile.listing, adapter.multiplier, "create");
          fields.root.addEventListener("input", clearError);
          previous.replaceWith(fields.root);
        } else fields.unlock();
        clearError();
        banner.replaceWith(profiles.banner(data, error));
      });
      content.append(banner);
    }
    error.setAttribute("role", "status"); let disposed = false;
    const submit = button("대장장이 열기", async () => {
      if (!verification.begin()) return;
      clearError();
      let token;
      try {
        const label = inboxLabel(name.value), values = fields.read(), listing = publicInboxListing(values), privateTerms = fields.readPrivate();
        const create = async () => {
          if (!dialog.open || disposed) return;
          const existing = readRooms();
          if (existing.length) { rooms = existing; changeRoom(rooms[0]); return; }
          await restoreManagedRoom();
          if (room || !dialog.open || disposed) return;
          // Do not create an inbox this browser cannot remember.
          const storageProbe = `${ROOMS_KEY}:probe`;
          try { localStorage.setItem(storageProbe, "0".repeat(512)); localStorage.removeItem(storageProbe); }
          catch { throw new Error("브라우저에 대장장이 정보를 저장할 수 없습니다. 사이트 저장 공간을 확인해 주세요."); }
          // The challenge can expire while another tab holds the creation lock.
          token = verification.token();
          if (!token) return;
          // A 200 recovers an existing room without applying the submitted listing.
          const next = await request("", { method: "POST", body: { name: label, listing, ...(privateTerms && {privateTerms}), token, ...(profile && {profileId:profile.id}) },
            onCreated: () => {if (!profile) rememberListing(values);} });
          const previous = rooms; rooms = [next, ...rooms];
          try { persistRooms(); } catch (e) {
            if(next.managedByProfile){changeRoom(next);message(e.message,true);return;}
            try { await request(`/${next.id}`, { room: next, method: "DELETE" }); rooms = previous; }
            catch { changeRoom(next); message(e.message, true); return; }
            throw e;
          }
          changeRoom(next);
        };
        // Serialize creation across tabs belonging to this browser.
        if (navigator.locks) await navigator.locks.request(ROOMS_KEY, create);
        else await create();
      } catch (e) { error.textContent = e.message; }
      finally { verification.finish(Boolean(token)); }
    }, "inbox-button is-primary");
    content.append(node("p", "inbox-help inbox-create-help", "12시간 동안 새 신청이 없으면 자동 종료됩니다."), nameLabel, fields.root, bot, error, submit);
    const verification = verifyAction(submit, bot, "inbox_create");
    panelCleanup = () => { disposed = true; verification.remove(); };
    void verification.start();
  }
  if (room) void poll();

  const applicantId = new URL(location.href).searchParams.get("inbox");
  const publicProfile = new URL(location.href).searchParams.get("smith");
  if (!applicantId && validId(publicProfile)) profiles.showPublic(publicProfile,launch,room ? null : openForm);
  const loginResult = location.hash.match(/^#smith-login-(ok|error|expired|cancel|blocked)$/u)?.[1];
  if (!applicantId && loginResult) {
    window.history.replaceState(null,"",location.pathname+location.search);
    entryMode="create";
    void (async()=>{
      await restoreManagedRoom();
      showInbox();
      if(loginResult==="ok" && room && !room.managedByProfile) {
        const selected=room;
        try {
          const account=await request("/discord/profile");
          if (account.room) profiles.restore(account.room);
          else if(selected===room && !selected.managedByProfile) await profiles.settings(launch,selected);
        } catch(e){message(e.message,true);}
      } else if (loginResult!=="ok") {
        const help = loginErrors;
        const notice=node("div","inbox-application quote-alert");
        notice.append(node("strong","",help[loginResult]),button("닫기",()=>notice.remove()));
        head.after(notice);message(help[loginResult],true);
      }
    })();
  }
  if (!/^[a-f0-9]{24}$/u.test(applicantId ?? "")) {
    if (!room) void refreshHeader();
  }
  if (validId(applicantId)) mountApplicant(applicantId);
  function openForm(id, world) {
    if (!validId(id)) return;
    panel?.close();
    window.history.pushState(null,"",applicationAddress(id));
    window.addEventListener("popstate",()=>location.reload(),{once:true});
    mountApplicant(id, world);
    window.scrollTo(0,0);
  }
  function mountApplicant(applicantId, preferredWorld = "") {
    clearTimeout(countTimer); syncSwitch();
    launch.hidden = true;
    adapter.setEquipmentRestriction(); // Wait for this room's rules before accepting picks.
    const banner = node("section", "inbox-application");
    const label = node("strong", "", "대장장이 정보를 확인하고 있습니다…");
    const help = node("p", "inbox-help", "장비와 목표를 설정한 후 신청 버튼을 누르세요.");
    const feedback = node("p", "inbox-application__status inbox-status is-error"); feedback.hidden = true; feedback.setAttribute("role", "status");
    let applicantToken, targetRoom = null, mine = null, completed = null, completionTimer, ipRestricted = false, ipRestriction = null, banned = false, blocked = false, editing = null, refreshing = null, applicationTimer, busy = false, unavailable = false;
    help.setAttribute("role", "status"); help.setAttribute("aria-live", "polite");
    const submit = button("신청", () => void act(), "inbox-button is-primary"); submit.disabled = true;
    const cancel = button("수정 취소", () => { stopEditing(); void refreshApplication(); }); cancel.hidden = true;
    const withdraw = button("신청 철회", () => void withdrawApplication()); withdraw.hidden = true;
    const view = button("신청 장비 보기", async () => {
      if (!await refreshApplication() || !mine) return;
      const { content } = modal(`${mine.nickname} · 신청 장비`, view, true);
      content.append(quoteSummary(mine),node("pre", "inbox-equipment", formatEquipmentText(inboxItems(mine.items))));
    }); view.hidden = true;
    const actions = node("div", "inbox-application__actions"); actions.append(view, submit, cancel, withdraw);
    const restrictions = node("p","inbox-application__status inbox-help");
    restrictions.hidden=true;
    const description = node("div", "inbox-application__copy");
    const conflict = node("p", "inbox-application__status inbox-status is-error");
    conflict.hidden = true;
    conflict.setAttribute("role", "status");
    const contact = node("div","inbox-application__contact");
    contact.hidden = true;
    let previousContact;
    description.append(label, help, contact, restrictions, conflict, feedback);
    banner.append(description, actions);
    document.querySelector("[data-startup-application]")?.remove();
    head.after(banner);
    if (import.meta.env.VITE_INBOX_API_BASE) {
      const credit = node("a", "inbox-geo-credit", "IP Geolocation by DB-IP");
      credit.href = "https://db-ip.com/"; credit.target = "_blank"; credit.rel = "noopener noreferrer";
      const nexonCredit = document.querySelector('.site-footer a[href="https://openapi.nexon.com/ko/"]');
      if (nexonCredit) nexonCredit.after(document.createTextNode(" · "), credit);
      else (document.querySelector(".site-footer") ?? banner.parentElement).append(credit);
    }
    const showError = (error) => { feedback.textContent = error?.message ?? ""; feedback.hidden = !error; };
    let exclusionKey, checkItem = null, canSubmit = false;
    // A restored calculator slot may contain an excluded item. Preserve the slot.
    function syncSelection() {
      const invalid = checkItem && (!mine || editing) && adapter.getItems().find(item => checkItem(item.presetId, item.displayName));
      const notice = invalid ? checkItem(invalid.presetId, invalid.displayName) + " 목록에서 제외해 주세요." : "";
      if (conflict.textContent !== notice) conflict.textContent = notice;
      conflict.hidden = !invalid;
      submit.disabled = !canSubmit || Boolean(invalid);
    }
    adapter.onCalculationChange(syncSelection);
    function showRate(terms) {
      const groups = rateGroups(terms);
      const plan = mine ? planForQuote(terms) : groups.find(g=>g.worlds.includes(preferredWorld)) ?? groups[0];
      adapter.setApplicationPlan(plan?.rate != null ? plan : null);
    }
    function renderApplication() {
      clearTimeout(completionTimer);
      const completionRemaining = !mine && Number.isFinite(completed?.completedAt) ? (completed.localExpiresAt ?? completed.completedAt + 300000) - Date.now() : 0;
      if (completionRemaining > 0) completionTimer = setTimeout(() => { completed = null; renderApplication(); }, completionRemaining);
      const remainingEdits = Math.max(0, INBOX_EDIT_LIMIT - (mine?.version ?? 0));
      help.hidden = unavailable || (targetRoom?.accepting === false && !mine && completionRemaining <= 0); actions.hidden = unavailable;
      const terms = mine ? JSON.parse(mine.quote ?? "null") : targetRoom?.terms;
      showRate(terms);
      const key = JSON.stringify(terms?.excluded ?? []);
      if (key !== exclusionKey) {
        exclusionKey = key;
        checkItem = createServiceItemCheck(terms?.excluded);
        adapter.setEquipmentRestriction(checkItem);
      }
      const nextContact = targetRoom?.contact;
      if (previousContact?.discord !== nextContact?.discord || previousContact?.promotion !== nextContact?.promotion) {
        previousContact = nextContact;
        contact.replaceChildren();
        if (nextContact?.discord) contact.append(inviteLink(nextContact.discord, "디스코드 초대 링크 ↗"));
        if (nextContact?.promotion) contact.append(node("span","inbox-promotion",nextContact.promotion));
        contact.hidden = !contact.childElementCount;
      }
      const rules = serviceText(terms);
      restrictions.textContent = rules;
      restrictions.hidden = !rules;
      if (targetRoom) label.textContent = targetRoom.accepting ? `${targetRoom.name} 신청서` : "지금은 접수를 받지 않는 상태입니다.";
      submit.textContent = editing ? "수정 저장" : mine?.status === "waiting" ? "신청 수정" : mine ? "진행중" : blocked ? "접수됨" : "신청";
      canSubmit = !busy && !banned && !ipRestricted && targetRoom?.accepting &&
        (mine ? mine.status === "waiting" && remainingEdits > 0 : !blocked) &&
        (!editing || (mine && editing.id === mine.id && editing.version === mine.version));
      syncSelection();
      withdraw.hidden = mine?.status !== "waiting"; withdraw.disabled = busy;
      view.hidden = !mine; view.disabled = busy;
      cancel.hidden = !editing; cancel.disabled = busy;
      help.textContent = ipRestricted ? ipRestriction === "foreign" ? "해외 IP에서는 대장장이를 신청할 수 없습니다. 한국 IP로 접속해 주세요." : "신청 불가능한 IP입니다. iCloud 비공개 릴레이를 끈 후 다시 접속해 주세요." : banned ? "이번 대장장이에서는 신청이 차단되었습니다." : mine?.status === "waiting" && remainingEdits === 0 ? "수정 기회 5회를 모두 사용했습니다. 대기중인 신청은 철회할 수 있습니다."
        : editing ? `장비와 목표를 수정한 후 수정 저장 버튼을 누르세요. · 수정 ${remainingEdits}회 남음` : mine?.status === "waiting" ? `대기중인 신청이 있습니다. 신청 수정 또는 철회를 선택하세요. · 수정 ${remainingEdits}회 남음`
        : mine ? "신청이 진행중입니다." : completionRemaining > 0 ? "신청한 장비의 대장장이가 완료되었습니다." : blocked ? "이미 접수한 신청이 있습니다." : "장비와 목표를 설정한 후 신청 버튼을 누르세요.";
    }
    function stopEditing() { if (editing) adapter.leaveRequest(); editing = null; renderApplication(); }
    async function refreshApplication() {
      clearTimeout(applicationTimer);
      if (!applicantToken || unavailable || document.hidden) return false;
      if (refreshing) return refreshing;
      refreshing = (async () => {
        try {
          const data = await request(`/${applicantId}/my-request`, { applicantToken });
          targetRoom = data.room; mine = data.application; completed = data.completed ?? null; blocked = data.blocked; banned = data.banned === true; ipRestricted = data.ipRestricted === true; ipRestriction = data.ipRestriction ?? null;
          if(completed && Number.isFinite(completed.remainingMs))completed.localExpiresAt=Date.now()+Math.max(0,Math.min(300000,completed.remainingMs));
          if(mine || completed) rememberApplication(applicantId,true);
          else if(recentIds().includes(applicantId)) rememberApplication(applicantId,false);
          renderApplication(); return true;
        } catch (error) {
          showError(error); canSubmit = false; submit.disabled = true;
          if (error.status === 404 || error.status === 410) {
            unavailable = true; targetRoom = null; mine = null; label.textContent = "이미 종료된 대장장이입니다.";
            stopEditing(); showError(null);
          }
          return false;
        } finally {
          refreshing = null;
          if (!unavailable && (mine || targetRoom === null) && !document.hidden) applicationTimer = setTimeout(() => void refreshApplication(), 10000);
        }
      })();
      return refreshing;
    }
    async function act() {
      showError(null);
      const intendedEdit = !editing && mine?.status === "waiting";
      if (!await refreshApplication() || submit.disabled) return;
      if (intendedEdit) {
        if (mine?.status !== "waiting") return;
        editing = { id: mine.id, version: mine.version, nickname: mine.nickname };
        enableCalculatorStoragePersistence();
        adapter.openRequest(`applicant:${applicantId}:${mine.id}`, inboxItems(mine.items), null, () => {}, quoteConditions(JSON.parse(mine.conditions ?? "null")),false);
        renderApplication(); return;
      }
      if (!editing && (mine || blocked)) return;
      application();
    }
    async function withdrawApplication() {
      if (!mine || mine.status !== "waiting" || !window.confirm("대기중인 신청을 철회할까요?")) return;
      const id = mine.id; busy = true; showError(null); renderApplication();
      try { await request(`/${applicantId}/my-request`, { method: "DELETE", applicantToken, body: { id } }); stopEditing(); }
      catch (error) { showError(error); }
      finally { busy = false; await refreshApplication(); }
    }
    async function connectApplicant() {
      try {
        applicantToken = await clientToken();
        await refreshApplication();
      } catch { showError(new Error("브라우저에 신청 정보를 저장할 수 없습니다. 사이트 저장 공간을 확인해 주세요.")); }
    }
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshApplication(); else clearTimeout(applicationTimer); });
    window.addEventListener("focus", () => void refreshApplication());
    void connectApplicant();
    function application() {
      let items;
      try { items = inboxItems(adapter.getItems()); } catch (error) { showError(error); return; }
      const edit = editing ? { ...editing } : null;
      const conditions = quoteConditions(adapter.conditions());
      const termsVersion = targetRoom.termsVersion;
      const terms = edit ? JSON.parse(mine.quote ?? "null") : targetRoom.terms;
      try { checkServiceItems(terms,items); }
      catch (e) { showError(e); return; }
      const { dialog, content } = modal(edit ? "신청 수정" : "장비 신청", submit, true);
      const nickname = input("신청자 닉네임", "닉네임", 20); nickname.value = edit?.nickname ?? adapter.getCharacterName();
      const choices = applicationWorlds(terms);
      const requiresWorld = !edit && choices.length > 0;
      let selectedWorld = choices.length === 1 ? choices[0] : "";
      if (edit) selectedWorld = terms?.world ?? selectedWorld;
      else if (choices.includes(preferredWorld)) selectedWorld = preferredWorld;
      const world = button("", () => {
        openWorldPicker(world, choices, selectedWorld, choice => {
          selectedWorld = preferredWorld = choice;
          showRate(terms);
          error.textContent = "";
          updateRate();
        });
      }, "inbox-button inbox-world-trigger");
      world.setAttribute("aria-haspopup","dialog");
      world.disabled = !requiresWorld;
      const identity = node("div","inbox-applicant-identity");
      if (choices.length) identity.append(world);
      else identity.classList.add("inbox-applicant-identity--solo");
      identity.append(nickname);
      const preview = node("pre", "inbox-equipment", formatEquipmentText(items));
      const bot = node("div", "inbox-bot"), error = node("p", "inbox-status"); error.setAttribute("role", "status");
      const id = edit?.id ?? crypto.randomUUID();
      const send = button(edit ? "수정 저장" : "신청 보내기", async () => {
        if (!verification.begin()) return;
        let token;
        error.textContent = "";
        try {
          if (requiresWorld && !selectedWorld) { world.focus(); throw new Error("신청할 월드를 선택해 주세요."); }
          const name = inboxLabel(nickname.value, 20);
          token = verification.token();
          if (!token) return;
          await request(`/${applicantId}/${edit ? "my-request" : "requests"}`, { method: edit ? "PATCH" : "POST", applicantToken,
            body: { id, nickname: name, items, conditions, ...(edit ? { version: edit.version } : {termsVersion}), ...(!edit && selectedWorld && {world:selectedWorld}), token } });
          rememberApplication(applicantId,true);
          if (edit) stopEditing();
          await refreshApplication();
          content.replaceChildren(node("strong", "", edit ? "신청이 수정되었습니다." : "신청이 접수되었습니다."), button("닫기", () => dialog.close()));
          verification.remove();
        } catch (e) {
          error.textContent = e.message;
          if (e.status===409 && e.message.includes("공개 조건")) send.hidden=true;
          if ([404, 409, 410].includes(e.status)) void refreshApplication();
        }
        finally { verification.finish(Boolean(token)); }
      }, "inbox-button is-primary");
      const estimates=node("div","quote-sheet");
      const row=(label,value)=>{
        const line=node("div","quote-facts");
        line.append(node("span","",label),node("strong","",value));
        return line;
      };
      const details = node("div","quote-rates");
      const price = row("예상 가격","");
      price.classList.add("quote-price");
      price.setAttribute("aria-live","polite");
      estimates.append(node("strong","","신청 견적서"), node("p","inbox-help",conditionText(conditions)), details,
        node("p","inbox-help","진행자의 아이템 시세 측정에 따라 값이 다를 수 있습니다. 예상 가격을 확인해주세요."));
      function updateRate() {
        world.textContent = selectedWorld || (choices.length ? "월드 선택" : "월드 미지정");
        world.setAttribute("aria-label","신청 월드 · " + world.textContent);
        const groups = rateGroups(terms);
        const plans = requiresWorld && !selectedWorld ? groups : [
          edit ? planForQuote(terms) : selectedWorld ? groups.find(g=>g.worlds.includes(selectedWorld)) : groups[0]
        ];
        details.replaceChildren();
        for (const plan of plans) {
          const title = selectedWorld || (requiresWorld ? groupLabel(groups,plan) : edit ? "접수 당시 기본 배율" : "기본 배율");
          details.append(row(title,rateText(plan?.rate)));
          if (plan?.bands?.length) details.append(node("p","inbox-help",bandText(plan)));
        }
        if (!plans.length || plans.some(plan=>plan?.rate == null)) { price.remove(); return; }
        const amounts = plans.map(plan=>adapter.quote(plan));
        const costs = amounts.every(Number.isFinite) ? [...new Set([Math.min(...amounts),Math.max(...amounts)])] : [null];
        price.lastChild.textContent = costs.every(Number.isFinite)
          ? costs.map(value => expectedCostFormat.format(value/MESO_PER_EOK)+"억").join(" ~ ") : "계산 불가";
        estimates.append(price);
      }
      updateRate();
      content.append(node("strong", "", targetRoom.name), identity, preview, estimates);
      content.append(bot, error, send);
      bot.classList.add("inbox-submit-verification");
      const verification = verifyAction(send, bot, "inbox_submit");
      dialog.addEventListener("close", verification.remove, { once: true });
      void verification.start();
    }
  }
}
