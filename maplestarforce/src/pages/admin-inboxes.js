import { accountControls } from "./admin-account-controls.js";
import { termsText } from "../shared/blacksmith-inbox-schema.js";
import { renderInboxHistory } from "./admin-inbox-history.js";
import { createInboxRequestDetails } from "./admin-inbox-requests.js";
import { INBOX_REPORT_REASONS } from "../shared/blacksmith-inbox-schema.js";

const endpoint = "/api/admin/blacksmith-inboxes";
const list = document.querySelector("#admin-inboxes"), summary = document.querySelector("#inbox-summary");
const message = document.querySelector("#admin-message"), form = document.querySelector("#inbox-search");
const search = document.querySelector("#inbox-query"), filter = document.querySelector("#inbox-status");
const sort = document.querySelector("#inbox-sort");
const reported = document.querySelector("#inbox-reported");
const reload = document.querySelector("#inbox-reload"), previous = document.querySelector("#inbox-prev"), next = document.querySelector("#inbox-next");
const pageLabel = document.querySelector("#inbox-page");
const blockList = document.querySelector("#inbox-blocks"), blockCount = document.querySelector("#inbox-block-count");
const blockPrevious = document.querySelector("#inbox-block-prev"), blockNext = document.querySelector("#inbox-block-next"), blockPageLabel = document.querySelector("#inbox-block-page");
let page = 0, pages = 1, loading = false, changing = false, generation = 0, controller, searchTimer;
let blockPage = 0, blockPages = 1;
let historyView=false, accountView="";
const reportView=document.querySelector("#inbox-reports-view"), accountButton=document.querySelector("#inbox-accounts-view");
const account = accountControls({
  node,
  openReports(name) { search.value=name; setView(false,"","reported"); },
  async change(path,method,body,notice) {
    if (changing || loading) return;
    changing=true; updateControls();
    try {
      await api(endpoint+"/"+path,{method,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
      await load(notice);
    } catch(error) { notify(error.message,true); }
    finally { changing=false; updateControls(); }
  },
});
const currentView=document.querySelector("#inbox-current-view"),historyButton=document.querySelector("#inbox-history-view");

function node(tag, className = "", text = "") {
  const element = document.createElement(tag); element.className = className; element.textContent = text; return element;
}
function notify(text, error = false) { message.textContent = text; message.dataset.error = String(error); }
async function api(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store", ...options,
    headers: { "Content-Type": "application/json" } });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) location.replace("/admin/login/");
    const error = new Error(data?.error ?? "대장장이 관리에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    error.status = response.status; throw error;
  }
  return data;
}
const date = value => new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
function updateControls() {
  reload.disabled = loading || changing; previous.disabled = loading || changing || page<=0;
  next.disabled = loading || changing || page+1>=pages;
  blockPrevious.disabled = loading || changing || blockPage<=0; blockNext.disabled = loading || changing || blockPage+1>=blockPages;
  search.disabled = changing; filter.disabled = changing; sort.disabled = changing;
  currentView.disabled=historyButton.disabled=reportView.disabled=accountButton.disabled=changing;
  for (const button of list.querySelectorAll(".admin-account-record button")) button.disabled = loading || changing;
  reported.disabled = loading || changing;
  for (const button of list.querySelectorAll(".admin-inbox-actions button, .admin-promotion button")) button.disabled = loading || changing;
  for (const button of list.querySelectorAll("button[data-ip-unknown]")) button.disabled = true;
  for (const button of list.querySelectorAll(".admin-applicant-block,.admin-request-refresh")) button.disabled = loading || changing || button.dataset.loading === "true" || button.dataset.blockUnavailable === "true";
  for (const button of blockList.querySelectorAll("button")) button.disabled = loading || changing;
}
async function changeIp(room, block) {
  if (loading || changing) return;
  if (!confirm(block ? `「${room.name}」의 생성 IP에서 새 대장장이 예약을 열지 못하도록 차단할까요?\n같은 IP를 쓰는 사용자에게도 적용됩니다. 기존 대장장이는 유지됩니다.`
    : `「${room.sourceName ?? room.name}」의 IP 차단을 해제할까요?`)) return;
  changing = true; clearTimeout(searchTimer); updateControls();
  try {
    await api(block ? `${endpoint}/${room.id}/block-creator-ip` : `${endpoint}/blocked-ips/${room.creatorIpBlockId ?? room.id}`, {
      method:block ? "POST" : "DELETE", signal:AbortSignal.timeout(15000), body:JSON.stringify(block ? { revision:room.revision } : {}),
    });
    await load(block ? "IP를 차단했습니다." : "IP 차단을 해제했습니다.");
  } catch (error) {
    if ([404,409].includes(error.status)) await load();
    notify(error.message,true);
  } finally { changing = false; updateControls(); }
}
async function blockApplicant(room, application) {
  if (loading || changing) return;
  const unblocking=application.status==="blocked";
  if (!confirm(unblocking?`${application.nickname}님의 차단을 해제할까요? 차단 기록은 목록에서 제거됩니다.`:`${application.nickname}님의 신청을 거절하고 이번 대장장이의 재신청을 차단할까요?`)) return;
  changing=true;clearTimeout(searchTimer);updateControls();
  try {
    await api(`${endpoint}/${room.id}/requests/${application.id}/block`,{method:unblocking?"DELETE":"POST",signal:AbortSignal.timeout(15000),body:JSON.stringify(unblocking?{blockedAt:application.blockedAt}:{version:application.editCount})});
    await load(unblocking?"신청자 차단을 해제했습니다.":"신청자를 차단했습니다.");
    const details=list.querySelector(`details[data-room-id="${room.id}"]`);
    if(details)details.open=true;
  } catch(error) {
    if([404,409,410].includes(error.status))await load();
    notify(error.message,true);
  } finally {changing=false;updateControls();}
}
async function change(room, accepting) {
  if (loading || changing) return;
  const discard = accepting === undefined;
  if (discard && !confirm(`「${room.name}」 대장장이를 종료할까요?\n대기 ${room.waiting}건 · 진행 ${room.working}건 · 완료 ${room.done}건이 종료 이력에 3일 동안 보관됩니다. 대기열과 진행 중 작업은 종료됩니다.`)) return;
  changing = true; clearTimeout(searchTimer); updateControls();
  try {
    await api(`${endpoint}/${room.id}`, { method: discard ? "DELETE" : "PATCH", signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ revision: room.revision, ...(discard ? {} : { accepting }) }) });
    await load(discard ? "대장장이를 종료했습니다." : accepting ? "접수를 재개했습니다." : "접수를 일시 중지했습니다.");
  } catch (error) {
    // Refresh stale counts and revisions before another destructive action.
    if ([404,409,410].includes(error.status)) await load();
    notify(error.message, true);
  } finally { changing = false; updateControls(); }
}
async function moderate(room, action) {
  if (loading || changing) return;
  const question = {
    hide: "열린 대장장이 목록에서 숨길까요? 기존 접수 주소와 대기열은 유지됩니다.",
    restore: room.discord ? "현재 홍보 문구와 디스코드 주소를 다시 공개할까요?" : "관리자 숨김을 해제할까요? 진행자가 비공개로 설정해 목록에는 표시되지 않습니다.",
    dismiss: "미처리 신고를 모두 검토 완료로 표시할까요? 공개 상태는 유지됩니다.",
  };
  if (!confirm(`「${room.name}」 ${question[action]}`)) return;
  changing = true; clearTimeout(searchTimer); updateControls();
  try {
    await api(`${endpoint}/${room.id}/moderation`, {
      method: "PATCH", signal: AbortSignal.timeout(15000),
      body: JSON.stringify({action, listingVersion: room.listingVersion, lastReport: room.reports[0]?.lastReport ?? 0}),
    });
    await load({hide:"목록에서 숨겼습니다.", restore:"관리자 숨김을 해제했습니다.", dismiss:"신고 검토를 마쳤습니다."}[action]);
  } catch (error) {
    if ([404,409,410].includes(error.status)) await load();
    notify(error.message, true);
  } finally { changing = false; updateControls(); }
}
function renderPromotion(room) {
  const ended = room.expired || room.endedAt != null;
  const reports = ended ? [] : room.reports ?? [];
  const heading = ended ? "종료 당시 홍보" : "홍보";
  if (ended && room.listingHidden == null) {
    return node("p","admin-promotion-empty","종료 당시 홍보 정보 기록 없음 · 보관 시작 전 종료");
  }
  if (!room.discord && !room.listingHidden && !reports.length) {
    return node("p","admin-promotion-empty",`${heading} · 비공개 · 홍보 문구와 디스코드 주소 미등록`);
  }
  const details = node("details","admin-promotion");
  const count = reports.reduce((total, report) => total + report.count, 0);
  const status = room.listingHidden ? "관리자 숨김" : room.discord ? (ended ? "공개" : "공개 중") : "비공개";
  const title = node("summary","",`${heading} · ${status}`);
  if (count) title.append(node("strong","",`미처리 신고 ${count}건`));
  details.open = true;
  details.append(title);
  const snapshot = (entry, label) => {
    const row = node("div","admin-promotion-text");
    if (label) row.append(node("strong","",label));
    row.append(node("span","","홍보 문구"),node("p","",entry.promotion || "미등록"),
      node("span","","디스코드 주소"),node("p","admin-discord-address",entry.discord));
    if (entry.terms) row.append(node("span","","공개 조건"),node("p","",termsText(entry.terms)));
    details.append(row);
  };
  if (room.discord) snapshot(room);
  else details.append(node("p","","진행자가 목록 공개를 해제했습니다."));
  if (ended) return details;
  for (const report of reports) {
    const reason = INBOX_REPORT_REASONS[report.reason] ?? "기타";
    const note = `${reason} · ${report.count}건 · 최근 ${date(report.reportedAt)}`;
    if (report.listingVersion !== room.listingVersion) snapshot(report,"신고 당시 내용 · "+note);
    else details.append(node("p","admin-report-reason",note));
  }
  const actions = node("div","admin-promotion-buttons");
  function add(action, label) {
    const button = node("button",action === "hide" ? "admin-danger" : "",label);
    button.type = "button"; button.onclick = () => void moderate(room,action);
    actions.append(button);
  }
  if (room.listingHidden) add("restore","관리자 숨김 해제");
  else if (room.discord) add("hide","목록에서 숨기기");
  if (count) add("dismiss","신고 검토 완료");
  details.append(actions);
  return details;
}
function render(data) {
  reported.hidden = historyView || !data.reported;
  if (!reported.hidden) reported.textContent = `미처리 신고가 있는 대장장이 ${data.reported}곳 보기`;
  if(historyView) {
    renderInboxHistory(data,{summary,list,node,date,api,renderPromotion});
    page=data.page;pages=data.pages;pageLabel.textContent=`${page+1} / ${pages} · ${data.total}개`;
    return;
  }
  summary.replaceChildren(...[["활성 대장장이",`${data.summary.active} / ${data.summary.limit}`],["접수 중",data.summary.accepting],["접수 일시 중지",data.summary.paused],["자동 종료",data.summary.expired]].map(([label,value]) => {
    const box = node("div"); box.append(node("span","",label),node("strong","",String(value))); return box;
  }));
  list.replaceChildren(...data.inboxes.map(room => {
    const article = node("article","admin-inbox"), main = node("div","admin-inbox-main");
    const heading = node("div","admin-inbox-heading"), badge = node("span","admin-inbox-badge",room.expired ? "자동 종료" : room.accepting ? "접수 중" : "접수 일시 중지");
    badge.dataset.state = room.expired ? "expired" : room.accepting ? "accepting" : "paused";
    heading.append(node("h2","",room.name),badge);
    main.append(heading,node("p","admin-inbox-counts",`대기 ${room.waiting}건 · 진행 ${room.working}건 · 완료 ${room.done}건`));
    const times = node("div","admin-inbox-times");
    for (const pairs of [
      [["생성",room.createdAt],[room.expired ? "자동 종료" : "자동 종료 예정",room.expiresAt]],
      [["최근 신청",room.lastSubmittedAt],["최근 완료",room.lastCompletedAt]],
    ]) {
      const line = node("div","admin-inbox-time-row");
      for (const [label,value] of pairs) {
        const field = node("span","admin-inbox-time-field"), time = node(value == null ? "span" : "time","",value == null ? "—" : date(value));
        if (value != null) time.dateTime = new Date(value).toISOString();
        field.append(node("span","",label),time); line.append(field);
      }
      times.append(line);
    }
    const actions = node("div","admin-inbox-actions");
    if (room.accountLinked && !room.expired) actions.append(account.blockButton(room));
    const ipAction = node("button",room.creatorIpBlockId ? "" : "admin-danger",room.creatorIpBlockId ? "IP 차단 해제" : "IP 차단");
    ipAction.type = "button"; ipAction.setAttribute("aria-label",`${room.name} ${ipAction.textContent}`);
    if (!room.creatorIpKnown) { ipAction.dataset.ipUnknown = "true"; ipAction.title = "이전 대장장이에는 생성 IP 기록이 없습니다."; }
    ipAction.onclick = () => void changeIp(room,!room.creatorIpBlockId); actions.append(ipAction);
    if (!room.expired) {
      const toggle = node("button","",room.accepting ? "접수 일시 중지" : "접수 재개"); toggle.type = "button";
      toggle.setAttribute("aria-label",`${room.name} ${toggle.textContent}`); toggle.onclick = () => void change(room,!room.accepting); actions.append(toggle);
    }
    const discard = node("button","admin-danger","대장장이 종료"); discard.type = "button";
    discard.setAttribute("aria-label",`${room.name} 대장장이 종료`); discard.onclick = () => void change(room); actions.append(discard);
    article.append(main,times,actions,renderPromotion(room));
    article.append(createInboxRequestDetails(room,{node,date,api,live:true,onBlock:application=>blockApplicant(room,application)})); return article;
  }));
  if (!data.inboxes.length) list.append(node("p","admin-inbox-empty",search.value.trim() ? "검색 결과가 없습니다." : "대장장이가 없습니다."));
  page = data.page; pages = data.pages; pageLabel.textContent = `${page+1} / ${pages} · ${data.total}개`;
}
function renderBlocks(data) {
  blockCount.textContent = `(${data.total})`;
  blockList.replaceChildren(...data.blocks.map(block => {
    const row = node("div","admin-inbox-block"), text = node("div");
    const time = node("time","",date(block.blockedAt)); time.dateTime = new Date(block.blockedAt).toISOString();
    text.append(node("strong","",block.sourceName),node("span",""," 생성 IP · 차단 "),time);
    const remove = node("button","","차단 해제"); remove.type = "button"; remove.onclick = () => void changeIp(block,false);
    row.append(text,remove); return row;
  }));
  if (!data.blocks.length) blockList.append(node("p","admin-description","차단한 IP가 없습니다."));
  blockPage=data.page; blockPages=data.pages; blockPageLabel.textContent=`${blockPage+1} / ${blockPages}`;
}
async function load(notice) {
  controller?.abort(); const epoch = ++generation; controller = new AbortController();
  loading = true; updateControls(); notify(accountView ? "관리 이력을 불러오는 중입니다." : historyView?"종료 이력을 불러오는 중입니다.":"대장장이를 불러오는 중입니다.");
  const params = new URLSearchParams({ page:String(page), [historyView?"reason":"status"]:filter.value, sort:sort.value, q:search.value.trim() });
  try {
    const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
    if (accountView) {
      const data=await api(endpoint+"/"+accountView+"?page="+page,{signal});
      if (epoch!==generation) return;
      const reports=accountView==="report-history";
      account.render(list,data,reports);
      page=data.page;pages=data.pages;pageLabel.textContent=`${page+1} / ${pages} · ${data.total}건`;
      notify(notice ?? (reports ? "접수 후 30일간 보관합니다. 미처리 신고가 먼저 표시됩니다." : "차단 중인 계정이 먼저 표시됩니다. 만료·해제된 이력은 30일간 보관합니다."));
      return;
    }
    const [data,blocks] = await Promise.all([api(`${endpoint}${historyView?"/history":""}?${params}`,{ signal }),historyView?Promise.resolve(null):api(`${endpoint}/blocked-ips?page=${blockPage}`,{ signal })]);
    if (epoch !== generation) return;
    render(data); if(blocks)renderBlocks(blocks); notify(notice ?? (historyView?"종료 이력을 불러왔습니다.":"대장장이 현황을 불러왔습니다."));
  } catch (error) {
    if (epoch === generation && error.name !== "AbortError") notify(error.message,true);
  } finally { if (epoch === generation) { loading = false; updateControls(); } }
}
form.addEventListener("submit", event => { event.preventDefault(); clearTimeout(searchTimer); if (!changing) void load(); });
search.addEventListener("input", () => { page = 0; clearTimeout(searchTimer); searchTimer = setTimeout(() => { if (!changing) void load(); },300); });
for (const control of [filter,sort]) control.addEventListener("change", () => { page = 0; clearTimeout(searchTimer); void load(); });
previous.onclick = () => { page = Math.max(0,page-1); void load(); };
next.onclick = () => { page += 1; void load(); };
blockPrevious.onclick = () => { blockPage=Math.max(0,blockPage-1); void load(); };
blockNext.onclick = () => { blockPage+=1; void load(); };
document.querySelector("#admin-logout").onclick = async () => {
  try { await api("/api/admin/session",{ method:"DELETE" }); location.replace("/admin/login/"); }
  catch (error) { notify(error.message,true); }
};
function setView(history,view="",status="") {
  if(changing)return;
  historyView=history;accountView=view;page=0;clearTimeout(searchTimer);
  reportView.setAttribute("aria-pressed",String(view==="report-history"));
  accountButton.setAttribute("aria-pressed",String(view==="account-blocks"));
  summary.hidden=Boolean(view);
  form.hidden = Boolean(view);
  (view ? document.querySelector(".admin-inbox-top") : form).append(reload);
  list.replaceChildren();
  pageLabel.textContent="";
  currentView.setAttribute("aria-pressed",String(!history && !view));historyButton.setAttribute("aria-pressed",String(history));
  document.querySelector("#inbox-history-help").hidden=!history;
  document.querySelector(".admin-inbox-blocks").hidden=history || Boolean(view);
  reported.hidden = true;
  document.querySelector("#inbox-filter-label").textContent=history?"종료 구분":"접수·홍보 상태";
  filter.replaceChildren(...(history?[["all","전체"],["owner","진행자 종료"],["admin","관리자 종료"],["expired","자동 종료"]]:[["all","전체"],["accepting","접수 중"],["paused","접수 일시 중지"],["expired","자동 종료"],["reported","미처리 신고"],["hidden","관리자 숨김"],["listed","목록 공개 중"]]).map(([value,label])=>new Option(label,value)));
  sort.replaceChildren(...(history?[["ended","최근 종료 순"],["created","최근 생성 순"],["completed","최근 완료 순"]]:[["created","최근 생성 순"],["submitted","최근 신청 순"],["completed","최근 완료 순"]]).map(([value,label])=>new Option(label,value)));
  if (status) filter.value=status;
  const url=new URL(location.href);if(history || view)url.searchParams.set("view",view || "history");else url.searchParams.delete("view");window.history.replaceState(null,"",url);
  void load();
}
reported.onclick = () => { clearTimeout(searchTimer); search.value = ""; filter.value = "reported"; page = 0; void load(); };
currentView.onclick=()=>setView(false);historyButton.onclick=()=>setView(true);
reportView.onclick=()=>setView(false,"report-history");accountButton.onclick=()=>setView(false,"account-blocks");
const viewParam=new URL(location.href).searchParams.get("view");
setView(viewParam==="history",["report-history","account-blocks"].includes(viewParam)?viewParam:"");
