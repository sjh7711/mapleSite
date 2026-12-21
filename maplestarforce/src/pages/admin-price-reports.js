import { get, node, fmt, money, exact, clock, dateLabel, badge, flags, api } from "./price-report-view.js";
import { openDetail, showGuide } from "./price-report-detail.js";

const period = get("#period"), world = get("#world"), level = get("#level");
const search = get("#query"), order = get("#order"), refresh = get("#refresh");
const error = get("#error"), empty = get("#empty");
let tool = "", rows = [], loaded = null;
get('a[href="/admin/blacksmith-inboxes/"]').hidden = import.meta.env.VITE_STARFORCE_INBOX_ENABLED !== "true";
get("#admin-logout").onclick = async () => {
  try {
    const res = await fetch("/api/admin/session", { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (res.ok || res.status === 401) return location.replace("/admin/login/");
  } catch { /* Keep the session visible if logout failed. */ }
  error.hidden = false;
  error.textContent = "로그아웃하지 못했습니다. 다시 시도해 주세요.";
};
get("#guide").onclick = showGuide;

function totals(view) {
  const sum = key => view.reduce((total,row) => total+row[key],0);
  const count = status => view.filter(row => row.status === status).length;
  const stats = [["유효 표본",sum("count"),"건"],["중복 입력",sum("duplicates"),"건"],
    ["이상치 제외",sum("excluded"),"건"],["검토 필요",count("검토"),"개"],["기본값 후보",count("후보"),"개"]];
  get("#stats").replaceChildren(...stats.map(([label,value,unit]) => {
    const card = node("div");
    card.append(node("span",label),node("strong",fmt(value)),node("small",unit));
    return card;
  }));
}

function itemRow(row) {
  const tr = node("tr");
  const label = node("td");
  const trigger = node("button",row.name);
  trigger.setAttribute("aria-haspopup","dialog");
  trigger.setAttribute("aria-label",row.name+" 시세 상세");
  trigger.className = "item-name";
  label.append(trigger,node("small",(row.tool === "craft" ? "제작" : "스타포스") + " · " + row.kind));
  const price = node("td",money(row.price));
  price.title = exact(row.price);
  if (flags(row).length) price.append(node("small",flags(row).join(" · ")));
  const count = node("td",fmt(row.count));
  const bar = node("progress");
  bar.max = 30;
  bar.value = Math.min(row.count,30);
  bar.setAttribute("aria-label","후보 기준 30건 대비 표본 수");
  count.append(bar);
  const state = node("td");
  state.append(badge(row.status));
  const outliers = node("td",fmt(row.excluded));
  if (row.excluded) outliers.className = "warn";
  tr.append(label,node("td",row.world),price,count,node("td",fmt(row.latest)),node("td",fmt(row.duplicates)),
    outliers,state,node("td",clock(row.last)),node("td","›"));
  tr.onclick = () => {
    trigger.focus({preventScroll:true});
    openDetail(row,loaded.key,loaded.time);
  };
  return tr;
}

function draw() {
  const q = search.value.replace(/\s/g,"").toLowerCase();
  const key = order.value;
  const view = rows.filter(row => (!tool || row.tool === tool) && (!world.value || world.value === row.world)
    && (!level.value || row.status === level.value) && row.name.replace(/\s/g,"").toLowerCase().includes(q))
    .sort((a,b) => key === "name" ? a.name.localeCompare(b.name,"ko") : b[key]-a[key] || b.last-a.last);
  totals(view);
  get("#count").textContent = fmt(view.length);
  empty.hidden = !!view.length;
  get("#empty strong").textContent = rows.length ? "조건에 맞는 품목이 없습니다." : "해당 기간에 수집된 시세가 없습니다.";
  get("#empty p").textContent = rows.length ? "필터나 품목명을 확인하세요." : "다른 집계 기간을 선택해 보세요.";
  get("#reset").hidden = !rows.length;
  get("#list tbody").replaceChildren(...view.map(itemRow));
  get(".scroll").scrollTop = 0;
}

async function load() {
  const key = period.value, previous = world.value;
  period.disabled = refresh.disabled = true;
  refresh.textContent = "조회 중";
  error.hidden = true;
  try {
    const data = await api({date:key});
    rows = data.rows;
    loaded = { key, time:data.time };
    const daily = Number(key) >= 0;
    const stamp = data.time ? clock(data.time)+" 집계" : "집계 대기";
    get("#time").textContent = (daily ? dateLabel(Number(key))+" 일별" : stamp) + " · 한국 시각 · 사용자 입력 기준";
    get("#list").classList.toggle("daily",daily);
    get("#recent").textContent = daily ? "당일" : "24시간";
    world.hidden = !rows.some(row => row.world !== "미지정");
    world.length = 1;
    for (const name of [...new Set(rows.map(row => row.world))].sort()) world.add(new Option(name,name));
    if (!world.hidden && rows.some(row => row.world === previous)) world.value = previous;
    period.length = 2;
    for (const date of data.dates) period.add(new Option(dateLabel(date)+" · 일별",date));
    period.value = key;
    draw();
  } catch {
    period.value = loaded?.key ?? "live";
    if (!loaded) get("#time").textContent = "집계 조회 실패";
    error.hidden = false;
    error.textContent = "통계를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
  } finally {
    period.disabled = refresh.disabled = false;
    refresh.textContent = "새로고침";
  }
}
function selectTool(value) {
  tool = value;
  for (const b of document.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed",String(b.dataset.tool === value));
  draw();
}
for (const btn of document.querySelectorAll("[data-tool]")) btn.onclick = () => selectTool(btn.dataset.tool);
get("#reset").onclick = () => { search.value = level.value = world.value = ""; selectTool(""); };
search.oninput = world.onchange = level.onchange = order.onchange = draw;
period.onchange = refresh.onclick = load;
load();
