import { get, node, fmt, money, exact, clock, dateLabel, badge, flags, api } from "./price-report-view.js";
import { drawTrend } from "./price-report-trend.js";

const modal = get("#detail"), guide = get("#instructions"), trend = get("#trend");
const definitions = [
  ["부족","유효 표본 10건 미만입니다. 다른 조건보다 먼저 적용합니다."],
  ["검토","유효 표본이 10건 이상이고 급변, 큰 편차, 이상치 비율 25% 초과 중 하나라도 해당합니다."],
  ["참고","검토 사유가 없고 유효 표본 10건 이상이지만 후보 기준을 아직 충족하지 못했습니다."],
  ["후보","검토 사유 없이 유효 표본이 30건 이상이고 그중 최근 24시간의 표본이 5건 이상입니다."],
];
for (const [status,description] of definitions) {
  const line = node("div",null,"definition");
  line.append(badge(status),node("p",description));
  get("#definitions").append(line);
}
export function showGuide() {
  guide.showModal();
  guide.querySelector(".dialog-body").scrollTop = 0;
}
get("#more").onclick = showGuide;
for (const dialog of [modal,guide]) {
  dialog.querySelector(".close").onclick = () => dialog.close();
  dialog.onclick = e => {
    if (e.target!==dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
  };
}
const pct = (a,b) => (100*a/b).toFixed(1)+"%";
function reason(row,daily) {
  const alerts = flags(row);
  const recent = daily ? "당일" : "최근 24시간";
  if (row.status === "부족") {
    const warning = alerts.length ? " 추가 확인 항목은 "+alerts.join(" · ")+"입니다." : "";
    return "유효 표본이 "+fmt(row.count)+"건으로, 참고 기준까지 "+(10-row.count)+"건 더 필요합니다."+warning;
  }
  if (row.status === "검토") return "가격 검토가 필요합니다. "+alerts.join(" · ");
  if (row.status === "후보") return "유효 표본 30건과 "+recent+" 5건 기준을 충족했고 검토 사유가 없습니다.";
  const need = [];
  if (row.count<30) need.push("전체 "+(30-row.count)+"건");
  if (row.latest<5) need.push(recent+" "+(5-row.latest)+"건");
  return "후보 기준까지 "+need.join(", ")+"이 더 필요합니다.";
}
function metric(label,value,title) {
  const el = node("div");
  const price = node("strong",value);
  if (title) price.title = title;
  el.append(node("small",label),price);
  return el;
}
function snapshot(row,daily) {
  const meta = node("div",null,"metrics");
  meta.append(metric(daily?"당일 중앙값":"72시간 추정가",money(row.price)+" 메소",exact(row.price)),
    metric("유효 표본",fmt(row.count)+"건"),metric("중복 입력",fmt(row.duplicates)+"건"),
    metric("이상치 제외",fmt(row.excluded)+"건 · "+pct(row.excluded,row.count+row.excluded)));
  const line = node("div",null,"reason");
  line.append(badge(row.status),node("span",reason(row,daily)));
  get("#snapshot").replaceChildren(meta,line);
}

function section(label) {
  const el = node("section",null,"box");
  el.append(node("h3",label));
  return el;
}
function rangeText(bin) {
  return bin.from===bin.to ? fmt(bin.from) : fmt(bin.from)+" ~ "+fmt(bin.to);
}
function distribution(row,daily) {
  const d = row.detail;
  const box = section("유효 표본 분포");
  const quantiles = node("div",null,"quantiles");
  for(const [label,value] of [["최저",d.min],["하위 25%",d.q1],["중앙값",d.median],["상위 25%",d.q3],["최고",d.max]]) {
    quantiles.append(metric(label,money(value),exact(value)));
  }
  box.append(quantiles);
  const chart = node("div",null,"histogram");
  for (const bin of d.bins) {
    const line = node("div",null,"bin");
    const bar = node("meter");
    bar.min = 0; bar.max = row.count; bar.value = bin.count;
    bar.setAttribute("aria-label",rangeText(bin)+" 메소");
    line.append(node("span",rangeText(bin)),bar,node("b",fmt(bin.count)+"건"),node("small",pct(bin.count,row.count)));
    chart.append(line);
  }
  box.append(chart,node("p","단위는 메소이며 각 표본을 한 건씩 반영합니다."));
  if (!daily) {
    const ages = node("div",null,"ages");
    for (const [label,count] of [["최근 24시간",row.latest],["24~48시간",d.middle],["48~72시간",row.count-row.latest-d.middle]]) {
      ages.append(metric(label,fmt(count)+"건"));
    }
    box.append(ages);
  }
  return box;
}

function exclusions(row) {
  const box = section("이상치 판정");
  const { rules,spread } = row.detail;
  if (row.shift) {
    const delta = (rules[0].median/rules[1].median-1)*100;
    box.append(node("p","두 기간의 중앙값이 "+(delta>0?"+":"")+delta.toFixed(1)+"% 변해 기간별로 검사했습니다.","warn"));
  }
  for(const [i,rule] of rules.entries()) {
    const part = node("div",null,"rule");
    const label = row.shift ? (i?"이전 48시간":"최근 24시간") : "중복 제거 후";
    part.append(node("b",label+" "+fmt(rule.size)+"건"));
    if (!rule.enabled) {
      part.append(node("p","표본이 5건 미만이라 이상치를 걸러내지 않았습니다."));
    } else {
      part.append(node("p","판정 중앙값 "+exact(rule.median)),
        node("p","허용 범위 "+fmt(Math.max(1,Math.ceil(rule.low)))+" ~ "+exact(Math.floor(rule.high))));
      if (!rule.below.length && !rule.above.length) part.append(node("p","범위를 벗어난 가격이 없습니다."));
      for (const [side,bins] of [["하한 미만",rule.below],["상한 초과",rule.above]]) {
        for(const bin of bins) {
          const line = node("div",null,"outlier");
          line.append(node("span",side),node("b",rangeText(bin)+" 메소"),node("span",fmt(bin.count)+"건"));
          part.append(line);
        }
      }
    }
    box.append(part);
  }
  box.append(node("p","전체 판정 폭은 중앙값의 "+pct(spread,1)+"입니다. 120%를 넘으면 편차가 큰 품목으로 표시합니다."));
  return box;
}

let cancel, dispose, selectedDays = 30;
function clearPlot() {
  cancel?.abort();
  dispose?.();
  dispose = undefined;
}
modal.addEventListener("close",clearPlot);
async function loadTrend(row,end,days) {
  clearPlot();
  selectedDays = days;
  for(const btn of get("#ranges").children) btn.setAttribute("aria-pressed",String(+btn.dataset.days===days));
  trend.replaceChildren(node("p","일별 통계를 불러오는 중입니다.","no-data"));
  cancel = new AbortController();
  const { signal } = cancel;
  try {
    const { points } = await api({item:row.item,tool:row.tool,days,end},signal);
    if (signal.aborted) return;
    if (row.today && row.today.day===end && points.at(-1)?.day !== end) points.push({...row.today,partial:true});
    dispose = drawTrend(trend,points,days,end);
  } catch {
    if (signal.aborted) return;
    const retry = node("button","다시 시도");
    retry.onclick = () => loadTrend(row,end,days);
    trend.replaceChildren(node("p","일별 기록을 불러오지 못했습니다."),retry);
  }
}
export function openDetail(row,key,time) {
  const daily = Number(key)>=0;
  const end = daily ? Number(key) : Math.floor((time+32400000)/86400000);
  const title = (row.tool==="craft"?"제작":"스타포스")+" · "+row.kind;
  const period = daily ? dateLabel(end) : clock(time)+(key==="live"?" 실시간":" 저장본");
  get("#context").textContent = title+" · "+period;
  get("#detail-title").textContent = row.name;
  snapshot(row,daily);
  const analysis = get("#analysis");
  if (row.detail) analysis.replaceChildren(distribution(row,daily),exclusions(row));
  else analysis.replaceChildren(node("p","이 저장본에는 가격 분포와 이상치 판정 범위가 기록되지 않았습니다. 상단에서 당시 집계 건수를 확인할 수 있습니다.","box"));
  modal.showModal();
  modal.querySelector(".dialog-body").scrollTop = 0;
  for (const btn of get("#ranges").children) btn.onclick = () => loadTrend(row,end,+btn.dataset.days);
  void loadTrend(row,end,selectedDays);
}
