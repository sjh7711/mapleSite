import { node, dateLabel, fmt, money, exact } from "./price-report-view.js";

function svg(tag, props, text) {
  const el = document.createElementNS("http://www.w3.org/2000/svg",tag);
  for (const [key,value] of Object.entries(props)) el.setAttribute(key,value);
  if (text != null) el.textContent = text;
  return el;
}

function dailyTable(points) {
  const details = node("details");
  details.append(node("summary","일별 가격과 표본 수 보기"));
  const table = node("table");
  const head = table.createTHead().insertRow();
  for (const label of ["날짜","중앙값 (메소)","유효 표본"]) head.append(node("th",label));
  const body = table.createTBody();
  for (const p of [...points].reverse()) {
    const tr = body.insertRow();
    tr.append(node("td",dateLabel(p.day)+(p.partial ? " 진행 중" : "")),node("td",fmt(p.price)),node("td",fmt(p.count)+"건"));
  }
  const wrap = node("div",null,"daily-scroll");
  wrap.append(table);
  details.append(wrap);
  return details;
}

// Calendar positions are fixed. Only adjacent observed days are joined.
export function drawTrend(root, points, days, end) {
  const start = end-days+1;
  const caption = dateLabel(start)+" ~ "+dateLabel(end);
  if (!points.length) {
    root.replaceChildren(node("p",caption+" 동안 이 품목의 일별 기록이 없습니다.","no-data"));
    return;
  }
  const first = points[0], last = points.at(-1);
  const change = (last.price / first.price - 1)*100;
  const summary = node("div",null,"trend-summary");
  const changeText = points.length === 1 ? "하루 집계" : (change>0?"+":"")+change.toFixed(2)+"%";
  const changeTag = node("b",changeText,points.length===1 || !change ? "" : change>0?"rise":"fall");
  changeTag.title = dateLabel(first.day)+" ~ "+dateLabel(last.day);
  summary.append(node("span",caption+" · "+points.length+"일 집계"),node("span",
    points.length>1 ? "첫 기록 대비" : "변동률 산출 전"),changeTag);
  const readout = node("div",null,"readout");
  const plot = node("div",null,"plot");
  const chart = svg("svg",{width:"100%",height:216,"aria-hidden":"true"});
  plot.append(chart);
  plot.tabIndex = 0;
  plot.setAttribute("role","slider");
  plot.setAttribute("aria-label","일별 가격과 표본 수");
  plot.setAttribute("aria-valuemin","1");
  plot.setAttribute("aria-valuemax",String(points.length));
  const hint = node("p","선은 일별 중앙값, 막대는 유효 표본 수입니다. 기록이 없는 날은 비워 둡니다.");
  root.replaceChildren(summary,plot,readout,hint,dailyTable(points));

  const min = Math.min(...points.map(p=>p.price)), max = Math.max(...points.map(p=>p.price));
  const maxCount = Math.max(...points.map(p=>p.count),1);
  const pad = max === min ? Math.max(1,Math.round(max*.04)) : Math.ceil((max-min)*.12);
  const lo = Math.max(0,min-pad), hi = max+pad;
  let selected = points.length-1;
  let left, right;
  const x = day => left+(right-left)*(day-start)/(days-1);
  const y = price => 14+118*(hi-price)/(hi-lo);
  const marker = svg("line",{y1:8,y2:184,stroke:"var(--muted)","stroke-dasharray":"3 4"});
  const dot = svg("circle",{r:4.5,fill:"var(--accent)",stroke:"var(--bg)","stroke-width":2});
  function select(index) {
    selected = Math.max(0,Math.min(index,points.length-1));
    const p = points[selected];
    for (const k of ["x1","x2"]) marker.setAttribute(k,x(p.day));
    dot.setAttribute("cx",x(p.day));
    dot.setAttribute("cy",y(p.price));
    const date = dateLabel(p.day)+(p.partial ? " 진행 중" : "");
    const count = fmt(p.count)+"건";
    plot.setAttribute("aria-valuenow",String(selected+1));
    plot.setAttribute("aria-valuetext",date+" "+exact(p.price)+" "+count);
    readout.replaceChildren(node("span",date),node("strong",exact(p.price)),node("span","유효 "+count));
  }
  function render() {
    const width = plot.clientWidth;
    if (!width) return;
    chart.replaceChildren();
    const labels = [hi,Math.round((hi+lo)/2),lo];
    const labelsText = labels.map(money);
    const ticks = new Set(labelsText).size === labels.length ? labelsText : labels.map(v=>fmt(v));
    left = Math.max(60,Math.max(...ticks.map(t=>t.length))*7+16);
    right = width-20;
    for (const [i,value] of labels.entries()) {
      if (labels.indexOf(value)!==i) continue;
      const top = y(value);
      chart.append(svg("line",{x1:left,y1:top,x2:right,y2:top,stroke:"var(--line)"}),
        svg("text",{x:left-9,y:top+4,"text-anchor":"end"},ticks[i]));
    }
    chart.append(svg("text",{x:left-9,y:173,"text-anchor":"end"},"표본"));
    const divisions = width<420 ? 2 : 4;
    for (let i=0;i<=divisions;i++) {
      const day = start+Math.round((days-1)*i/divisions);
      chart.append(svg("text",{x:x(day),y:207,"text-anchor":"middle"},dateLabel(day).slice(5).replace("-","/")));
    }
    const barWidth = Math.max(1,Math.min(20,(right-left)*.66/(days-1)));
    let path = "";
    for(const [i,p] of points.entries()) {
      const h = Math.max(2,34*p.count/maxCount);
      chart.append(svg("rect",{x:x(p.day)-barWidth/2,y:184-h,width:barWidth,height:h,rx:1,fill:"#547fa9"}));
      const prev = points[i-1]?.day === p.day-1;
      path += (prev ? "L":"M")+x(p.day)+" "+y(p.price)+" ";
      if (days<=30 || (!prev && points[i+1]?.day !== p.day+1)) {
        chart.append(svg("circle",{cx:x(p.day),cy:y(p.price),r:2.6,fill:"var(--accent)"}));
      }
    }
    chart.append(svg("path",{d:path,stroke:"var(--accent)",fill:"none","stroke-width":2,"stroke-linejoin":"round"}),marker,dot);
    select(selected);
  }
  plot.onkeydown = event => {
    const actions = {ArrowLeft:selected-1,ArrowDown:selected-1,ArrowRight:selected+1,ArrowUp:selected+1,Home:0,End:points.length-1};
    if (Object.hasOwn(actions,event.key)) { event.preventDefault(); select(actions[event.key]); }
  };
  plot.onpointermove = plot.onpointerdown = event => {
    const pos = event.clientX-plot.getBoundingClientRect().left;
    const i = points.reduce((best,p,i)=>Math.abs(x(p.day)-pos)<Math.abs(x(points[best].day)-pos)?i:best,0);
    if (selected!==i) select(i);
  };
  const observer = new ResizeObserver(render);
  observer.observe(plot);
  render();
  return () => observer.disconnect();
}
