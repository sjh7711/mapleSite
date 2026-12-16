const get = selector => document.querySelector(selector);
const statusLine = get('[role="status"]');
get("#admin-logout").onclick = async () => {
  try {
    const res = await fetch("/api/admin/session", { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (res.ok || res.status === 401) return location.replace("/admin/login/");
  } catch { /* Keep the session visible if logout failed. */ }
  statusLine.textContent = "로그아웃하지 못했습니다. 다시 시도해 주세요.";
};
get('a[href="/admin/blacksmith-inboxes/"]').hidden = import.meta.env.VITE_STARFORCE_INBOX_ENABLED !== "true";

const period = get("#period"), world = get("#world"), level = get("#level"), search = get("input");
const fmt = n => n.toLocaleString("ko-KR");
const compactPrice = new Intl.NumberFormat("ko-KR", {
  notation: "compact", useGrouping: "always", minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const clock = n => new Date(n + 32400000).toISOString().slice(5,16).replace("T"," ");
const node = (tag,text) => {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  return el;
};
let tool = "", rows = [];
function draw() {
  const q = search.value.replaceAll(" ","");
  const view = rows.filter(row => (!tool || row.tool === tool) && (!world.value || world.value === row.world)
    && (!level.value || row.status === level.value) && row.name.replaceAll(" ","").includes(q))
    .sort((a,b) => b.count-a.count || b.last-a.last);
  const sum = key => view.reduce((total,row) => total+row[key],0);
  const stats = [["유효 표본",sum("count"),"건"],["중복 입력",sum("duplicates"),"건"],["이상치 제외",sum("excluded"),"건"],
    ["기본값 후보",view.filter(r => r.status === "후보").length,"개"]];
  get("#stats").replaceChildren(...stats.map(([title,value,unit]) => {
    const card = node("div");
    card.append(node("span",title),node("strong",fmt(value)),node("small",unit));
    return card;
  }));
  get("#count").textContent = fmt(view.length);
  get("#empty").hidden = !!view.length;
  get("#empty strong").textContent = rows.length ? "조건에 맞는 품목이 없습니다." : "아직 수집된 시세가 없습니다.";
  get("#empty p").textContent = rows.length ? "필터나 품목명을 확인하세요." : "사용자가 직접 입력한 시세가 접수되면 여기에 표시됩니다.";
  const tbody = get("tbody");
  tbody.replaceChildren();
  for (const row of view) {
    const tr = node("tr");
    const label = node("td");
    label.append(node("b",row.name),node("small",(row.tool === "craft" ? "제작" : "스타포스") + " · " + row.kind));
    const price = node("td", row.price < 10_000 ? fmt(row.price) : compactPrice.format(row.price));
    price.title = fmt(row.price) + " 메소";
    if (row.shift || row.wide) price.append(node("small",row.shift ? "급변 감지" : "편차 큼"));
    const count = node("td",fmt(row.count));
    const bar = node("progress");
    bar.max = 30;
    bar.value = Math.min(row.count,30);
    count.append(bar);
    const state = node("td");
    const chip = node("span",row.status);
    chip.dataset.status = row.status;
    state.append(chip);
    tr.append(label,node("td",row.world),price,count,node("td",fmt(row.latest)),node("td",fmt(row.duplicates)),
      node("td",fmt(row.excluded)),state,node("td",clock(row.last)));
    tbody.append(tr);
  }
}
async function load() {
  const key = period.value, previous = world.value;
  period.disabled = get("#refresh").disabled = true;
  statusLine.textContent = "";
  try {
    const response = await fetch("/api/admin/price-reports?date="+encodeURIComponent(key),{cache:"no-store"});
    if (response.status === 401) return location.replace("/admin/login/");
    if (!response.ok) throw new Error();
    const data = await response.json();
    rows = data.rows;
    get("#time").textContent = (data.time ? clock(data.time) + " 집계 · 한국 시각" : "집계 대기") + " · 사용자 입력 기준";
    get("#recent").textContent = Number(key) >= 0 ? "당일" : "24시간";
    world.hidden = !rows.some(row => row.world !== "미지정");
    world.length = 1;
    for (const name of [...new Set(rows.map(row => row.world))].sort()) world.add(new Option(name,name));
    if (!world.hidden && rows.some(row => row.world === previous)) world.value = previous;
    period.length = 2;
    for (const date of data.dates) period.add(new Option(new Date(date*86400000).toISOString().slice(0,10)+" · 일별",date));
    period.value = key;
    draw();
  } catch {
    statusLine.textContent = "통계를 새로 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
  } finally { period.disabled = get("#refresh").disabled = false; }
}
for (const btn of document.querySelectorAll("[data-tool]")) btn.onclick = () => {
  tool = btn.dataset.tool;
  for (const b of document.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed",String(b === btn));
  draw();
};
search.oninput = world.onchange = level.onchange = draw;
period.onchange = get("#refresh").onclick = load;
load();
