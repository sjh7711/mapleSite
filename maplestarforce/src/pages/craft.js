import { searchableSelect } from "../shared/searchable-select.js";
import { filterProducts, groupInput, mesoText } from "../shared/craft-format.js";
import { renderToolNav } from "../shared/shell.js";
import { calculatorStorage } from "../shared/result-share-state.js";
import { readPrices } from "../shared/craft-catalog.js";
import { buildCatalog } from "../shared/extra-recipes.js";
import { publishedSettings, updateKey } from "../shared/published-settings.js";
import { calculate, MAX_ALTS, methods } from "../shared/craft-cost.js";
import "../craft.css";

renderToolNav(document.querySelector("#toolnav"), "craft");
const root = document.getElementById("tool");
const find = selector => root.querySelector(selector);
const KEY = "maplestarforce:craft:v1";
const FEE_KEY = KEY + ":fee";
function read(key) {
  try { return JSON.parse(calculatorStorage.getItem(key)); } catch { return null; }
}
function save(key, data) {
  const value = JSON.stringify(data);
  calculatorStorage.setItem(key, value);
  try { return localStorage.getItem(key) === value; } catch { return false; }
}
const slotKey = slot => KEY + ":slot:" + slot;
const kst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(11, 16);
const stamp = time => new Date(time).toLocaleString("ko-KR", {
  timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
const digits = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const fmt = number => digits.format(number);
const money = (value, precise = false) => value == null ? "—" : mesoText(value, precise) + " 메소";
const exact = value => value == null ? "" : fmt(Math.round(value)) + " 메소";
const badge = text => `<span class="cf-badge">${text}</span>`;
const blank = "—";
let catalog = buildCatalog({});
let { names, products, shop } = catalog;
let prices = readPrices(read(KEY), catalog);
let slot = 1;
let id = "small";
let modes = {};
const learned = new Set();
const settings = {
  count: 60, fee: read(FEE_KEY) === 3 ? 3 : 5, main: 500, altCount: 1, active: 0, time: kst(),
  success: 100, fatigue: products[id].fatigue, scissors: true, recover: false,
};

function number(key, label, unit, min, max, step = 1) {
  return `<label class="cf-field">${label}<span class="cf-input">
    <input type="number" data-setting="${key}" aria-label="${label}" required
      min="${min}" max="${max}" step="${step}" value="${settings[key]}" inputmode="${step === 1 ? "numeric" : "decimal"}">
    <span>${unit}</span></span></label>`;
}
function check(key, label) {
  return `<label class="cf-check"><input type="checkbox" data-setting="${key}" ${settings[key] ? "checked" : ""}>${label}</label>`;
}
function price(key, label = names[key], showNeed = false) {
  const value = prices[key];
  return `<label class="cf-price" data-line="${key}"><span>${label}${Object.hasOwn(shop, key) ? badge("상점") : ""}${showNeed ? '<small class="cf-need"></small>' : ""}</span>
    <input data-price="${key}" aria-label="${label}" type="text" inputmode="numeric" autocomplete="off"
      value="${value == null ? "" : fmt(value)}" placeholder="시세 입력"></label>`;
}
function productPicker() {
  const options = Object.entries(products).map(([value, p]) => ({ value, label: p.name, group: p.intermediateOnly ? "중간재" : p.group }));
  const picker = searchableSelect(options, id, selectProduct, {
    ariaLabel: "제작 품목", placeholder: "품목 검색 또는 선택", filterOptions: filterProducts,
  });
  picker.querySelector("input").id = "cf-product";
  return picker;
}
function presets() {
  const saved = read(slotKey(slot));
  const savedTime = Number.isSafeInteger(saved?.time) ? stamp(saved.time) + " 저장" : "빈 슬롯";
  return `<div class="cf-presets">
    <strong>시세 프리셋</strong>
    <div class="cf-slots">${[1,2,3,4,5].map(n => `<button data-slot="${n}" aria-label="프리셋 ${n}"
      aria-pressed="${n === slot}" class="${read(slotKey(n)) ? "cf-used" : ""}">${n}</button>`).join("")}</div>
    <div class="cf-actions"><button data-action="save">저장</button>
    <button data-action="load" ${saved ? "" : "disabled"}>불러오기</button></div></div>
    <div class="cf-preset-info"><span>전체 품목 · 이 브라우저</span><span role="status" id="cf-message">${slot}번 · ${savedTime}</span></div>`;
}
function planInputs(p) {
  return `<details class="cf-more" id="cf-settings">
    <summary>피로도 · 제작 설정 <span id="cf-settings-label"></span></summary>
    <div class="cf-settings-grid">
      <label class="cf-field">시작 시각 (한국)<input type="time" required data-setting="time" value="${settings.time}"></label>
      ${number("main", "본캐 남은 피로도", "/ 500", 0, 500)}
      ${p.duration ? number("active", "배운 레시피 잔여", "시간", 0, 24, 0.01) : ""}
      ${number("success", "완제품 성공률", "%", 10, 100)}
      ${number("fatigue", "완제품 1회 피로도", "", 1, 500)}
    </div>
    <p>자정에 캐릭터별 피로도 500으로 초기화</p>
  </details>`;
}
function sourcingFields(p) {
  // 실제로 제작할 재료의 하위 선택지만 추가하고, 각 시세는 한 번만 입력받는다.
  const links = new Set(p.links);
  for (const key of links) {
    if (modes[key] && modes[key] !== "buy") products[key].links.forEach(child => links.add(child));
  }
  for (const key of Object.keys(modes)) if (!links.has(key)) delete modes[key];
  const seen = new Set([id, ...links]), sides = new Set();
  const unique = key => {
    if (seen.has(key)) return "";
    seen.add(key);
    return price(key);
  };
  const inputs = product => {
    if (product.byproduct) sides.add(product.byproduct.key);
    const costs = Object.keys(product.materials).map(unique).join("");
    const book = product.recipe;
    if (!book) return costs;
    if (!product.permanent || seen.has(book)) return costs + unique(book);
    const owns = learned.has(book);
    const label = product === p ? "영구 레시피 이미 배움" : "본캐 영구 레시피 이미 배움";
    return costs + `<label class="cf-check"><input type="checkbox" data-learned="${book}" ${owns ? "checked" : ""}>${label}</label>
      <div data-book-price="${book}" ${owns && product === p ? "hidden" : ""}>${unique(book)}</div>`;
  };
  const basic = inputs(p);
  const lastAlt = [...links].filter(key => modes[key] === "alt").at(-1);
  const groups = [...links].map(key => {
    const raw = inputs(products[key]);
    return `<div class="cf-comparison" data-source="${key}">
      ${price(key, names[key], true)}
      <div class="cf-modes" role="group" aria-label="${names[key]} 조달 방식별 개당 비교">
        ${Object.entries(methods).map(([method, label]) => `<button data-mode="${method}" aria-pressed="${(modes[key] ?? "buy") === method}">
          <span>${label}</span><b></b></button>`).join("")}
      </div>
      ${key === lastAlt ? `<label class="cf-price cf-alt-fields" id="cf-alt">
              <span>다른 캐릭터 수<small id="cf-alt-total"></small></span>
              <span class="cf-input">
                <input type="number" data-setting="altCount" aria-label="다른 캐릭터 수" aria-describedby="cf-alt-total"
                  min="1" max="${MAX_ALTS}" required value="${settings.altCount}" inputmode="numeric">
                <span>명</span>
              </span>
            </label>` : ""}
      ${raw ? `<div class="cf-price-list">${raw}</div>` : ""}
    </div>`;
  }).join("");
  const sideLabel = sides.size === 1 && sides.has("purple") ? "보라 가루" : "부산물";
  return groups + `<div class="cf-price-list">
    ${sides.size ? `<div class="cf-powder">${check("recover", sideLabel + " 판매 반영")}</div>
      <div class="cf-price-list" id="cf-side" ${settings.recover ? "" : "hidden"}>${[...sides].map(unique).join("")}</div>` : ""}
    ${basic}
    ${p.scissors ? `<div class="cf-powder">${check("scissors", "판매용 가위 비용 포함")}</div>
      <div id="cf-scissors" ${settings.scissors ? "" : "hidden"}>${price("scissors")}</div>` : ""}
  </div>`;
}

function form() {
  const p = products[id];
  const tags = p.permanent ? "영구 레시피" : p.duration ? "레시피 24시간" : p.recipe ? "1회용 레시피" : "레시피 없음";
  const expanded = find("#cf-settings")?.open;
  root.classList.add("cf");
  root.innerHTML = `<section class="cf-card cf-order" aria-label="제작 조건">
      <div class="cf-field" id="cf-picker"><label for="cf-product">제작 품목</label></div>
      <label class="cf-field">제작 개수<span class="cf-input">
        <input type="text" data-setting="count" aria-label="제작 개수" required inputmode="numeric"
          autocomplete="off" value="${settings.count == null ? "" : fmt(settings.count)}">
        <span>개</span></span></label>
      <div class="cf-field">경매장 수수료<div class="cf-fees">${[5,3].map(n =>
        `<button data-fee="${n}" aria-pressed="${settings.fee === n}">${n}%</button>`).join("")}</div></div>
      ${price(id, "개당 판매 시세")}
    </section>
    <div class="cf-columns">
      <div class="cf-left">
        <section class="cf-card">
          <div class="cf-heading"><h2>재료 시세</h2><div class="cf-actions"><span>개당 메소</span>
            <button data-action="reset" title="전체 품목의 시세 비우기">초기화</button>
            <button data-action="defaults" title="상점 가격만 입력된 최초 상태로 복원">기본값</button>
          </div></div>
          <div id="cf-sourcing">${sourcingFields(p)}</div>
          ${planInputs(p)}
        </section>
        <section class="cf-card" id="cf-presets">${presets()}</section>
      </div>
      <div class="cf-results">
        <section class="cf-card" aria-label="계산 결과">
          <div class="cf-heading"><h2>판매 손익</h2><span id="cf-output"></span></div>
          <div id="cf-summary" aria-live="polite"></div>
        </section>
        <section class="cf-card">
          <div class="cf-heading"><h2>준비 수량</h2><span>${p.skill} · 1회 ${p.yield}개 · ${tags}</span></div>
          <div id="cf-materials"></div>
          <details class="cf-more" id="cf-schedule"><summary>제작 일정 <span id="cf-days"></span></summary><div id="cf-plan"></div></details>
        </section>
      </div>
    </div>
    <details class="cf-notes"><summary>계산 기준 및 출처</summary>
    <p>입력 수량 이상이 되는 첫 묶음까지 전량 판매합니다. 수익률은 수수료와 비용을 뺀 순이익을 총투입비로 나눈 값입니다. 부산물 판매를 켜면 부산물 판매액에서도 같은 수수료를 뺍니다.</p>
    <p>확률 재료와 비용은 기댓값, 피로도와 일정은 누적 평균 시도 횟수를 올림한 추정치입니다. 캐릭터는 차례로 작업하며 1회 4.5초를 가정합니다. 교체 시간과 피로회복제는 제외합니다.</p>
    <p>재료를 모두 준비한 뒤 24시간 레시피는 자정을 활용해 제작합니다. 이미 배운 레시피는 준비 중에도 시간이 지납니다. 1장당 최대 수량은 피로도가 가득 찬 상태에서 모두 성공한 기준입니다.</p>
    <p>상점은 할인 전 기본가입니다. 보유 재료의 비용을 제외하려면 0을 입력하세요.</p>
    <div>${sources.map(([label, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`).join("")}</div>
    </details>`;
  find("#cf-picker").append(productPicker());
  if (expanded) find("#cf-settings").open = true;
  update();
}
const sources = [
  ["넥슨 전문기술", "https://maplestory.nexon.com/Guide/N23GameInformation/Articles/379"],
  ["넥슨 경매장", "https://maplestory.nexon.com/Guide/N23GameInformation/Articles/394"],
  ["재획비", "https://maplescanner.com/info/wealth-potion"],
  ["오일·광물", "https://maple.inven.co.kr/dataninfo/recipe/"],
  ["고급 대영웅의 비약", "https://maplescanner.com/craft/etc"],
  ["고급 보스 킬러·히솝 꽃 오일", "https://maplescanner.com/info/boss-potion"],
  ["전설의 영웅", "https://vortexgaming.io/postdetail/482956"],
  ["10단계 물약", "https://1-start.tistory.com/148"],
  ["꽃 오일 변경", "https://maplestory.nexon.com/News/Update/726"],
  ["보라 가루 변경", "https://maplestory.nexon.com/news/update/802"],
  ["향상된 물약 레시피", "https://www.inven.co.kr/board/maple/2304/29820"],
  ["힘", "https://maple.inven.co.kr/dataninfo/item/detail.php?code=2004019&retype=5"],
  ["민첩", "https://maple.inven.co.kr/dataninfo/item/detail.php?code=2004039&retype=5"],
  ["지능", "https://maple.inven.co.kr/dataninfo/item/detail.php?code=2004059&retype=5"],
  ["행운", "https://maple.inven.co.kr/dataninfo/item/detail.php?code=2004079"],
  ["리튬", "https://maple.inven.co.kr/dataninfo/item/detail.php?code=4011008"],
  ["도미네이터", "https://1-start.tistory.com/242"],
  ["마이스터링·숫돌", "https://mesonomi.com/tools/meister"],
  ["이어링", "https://stoogb.tistory.com/218"],
  ["숄더", "https://stoogb.tistory.com/217"],
];

function stat(label, value, style = "", precise = false) {
  return `<div class="cf-stat ${style}"><span>${label}</span><strong title="${exact(value)}">${money(value, precise)}</strong></div>`;
}
function tone(value) {
  return value > 0 ? "cf-positive" : value < 0 ? "cf-negative" : "";
}
function summary(r) {
  const { profit, quantity, net, revenue, cost } = r;
  const threshold = stat("손익분기 판매가", r.breakEven, "cf-break-even", true);
  if (r.missing.length) return threshold + `<div class="cf-hint">시세 ${r.missing.length}개를 입력하면 판매가가 계산됩니다.</div>`;
  if (revenue === null) return threshold;
  const roi = r.roi === null ? "" : " · " + fmt(r.roi) + "%";
  return `${threshold}
    <div class="cf-money">
      ${stat("총 제작 비용", r.expense)}
      ${r.credit ? stat("부산물 판매 수령액", r.credit) : ""}
      ${stat("개당 원가", cost / quantity, "", true)}
      ${stat("총 판매액", revenue)}
      ${stat("경매장 수수료 " + settings.fee + "%", revenue - net)}
      ${stat("수수료 차감 후 수령액", net)}
      ${stat("개당 순이익", profit / quantity, tone(profit), true)}
    </div>
    ${stat("총 순이익" + roi, profit, "cf-profit " + tone(profit))}`;
}

function materials(r) {
  const p = products[id];
  const row = (key, amount, total, label = "", unit = "개") => `<tr><th scope="row">${names[key]}${label ? badge(label) : ""}</th>
    <td>${fmt(amount)}${unit}</td><td title="${exact(total)}">${total === null ? blank : mesoText(total)}</td></tr>`;
  const prep = r.stages.filter(stage => !stage.final);
  return `<table><thead><tr><th>재료</th><th>필요 수량</th><th>금액 (메소)</th></tr></thead><tbody>
    ${prep.map(s => row(s.key, s.need, null, methods[s.mode])).join("")}
    ${r.rows.map(line => row(line.key, line.amount, line.total, line.expected ? "기댓값" : "",
      line.kind === "recipe" ? "장" : "개")).join("")}
    </tbody>
    <tfoot><tr><th scope="row">총원가</th><td colspan="2" title="${exact(r.cost)}">${r.cost === null ? blank : mesoText(r.cost)}</td></tr></tfoot>
    </table>
    ${prep.map(s => `<p>${names[s.key]} ${fmt(s.attempts)}회 예상 · ${fmt(s.quantity)}개 제작 · 피로도 ${fmt(s.turns * s.fatigue)}</p>`).join("")}
    ${Object.entries(r.byproducts).map(([key, amount]) => `<p>${names[key]} ${fmt(amount)}개${settings.recover ? " 판매" : " 부산물"}</p>`).join("")}
    ${p.recipe && !r.recipes ? "<p>이미 배운 레시피 사용 · 추가 구매 없음</p>" : ""}`;
}
function phases(r) {
  const { prepDays, craftDays } = r.plan;
  const capacity = r.recipeCapacity ? `<span>레시피 1장당 최대 <b>${fmt(r.recipeCapacity)}개</b></span>` : "";
  const prep = prepDays ? `<span>재료 준비 <b>${fmt(prepDays)}일</b></span>` : "";
  return `<div class="cf-phases">${prep}<span>완제품 제작 <b>${fmt(craftDays)}일</b></span>${capacity}</div>`;
}
function clockTime(seconds) {
  if (seconds == null) return blank;
  const time = new Date(Math.ceil(seconds) * 1000).toISOString().slice(11, 19);
  return time.endsWith(":00") ? time.slice(0, 5) : time;
}
function schedule(r) {
  const { plan } = r;
  const alt = plan.alt > 0;
  const product = products[id];
  const showOutput = settings.success === 100;
  const overlap = plan.days.some(day => day.processing && day.turns);
  return `<p>완제품 예상 ${fmt(r.attempts)}회 · 본캐 피로도 ${fmt(plan.main)}${alt ? " · 다른 캐릭터 " + settings.altCount + "명 합계 " + fmt(plan.alt) : ""}</p>
    ${overlap ? "<p>재료 준비 마지막 날에 완제품 제작도 시작합니다.</p>" : ""}
    <div class="cf-scroll"><table><thead><tr><th>날짜</th>${plan.prepDays ? "<th>가공</th>" : ""}
    <th>제작 시작</th><th>${showOutput ? "완제품" : "제작 시도"}</th><th>본캐</th>
    ${alt ? "<th>다른 캐릭터</th>" : ""}${product.duration ? "<th>새 레시피</th>" : ""}</tr></thead><tbody>
    ${plan.days.map((day, i) => `<tr><th>${i + 1}일차</th>${plan.prepDays ? `<td>${fmt(day.processing)}회</td>` : ""}
      <td>${clockTime(day.craftAt)}</td><td>${showOutput ? fmt(day.turns * product.yield) + "개" : fmt(day.turns) + "회"}</td><td>${day.main}</td>
      ${alt ? `<td>${fmt(day.alt)}</td>` : ""}${product.duration ? `<td>${clockTime(day.recipeAt)}</td>` : ""}</tr>`).join("")}
    </tbody></table></div>`;
}

function renderComparisons(input, result) {
  for (const group of root.querySelectorAll("[data-source]")) {
    const key = group.dataset.source;
    group.querySelector(".cf-need").textContent = fmt(result.needs[key]) + "개 필요";
    for (const button of group.querySelectorAll("[data-mode]")) {
      const method = button.dataset.mode;
      const value = button.querySelector("b");
      try {
        const unit = method === "buy" ? prices[key] : modes[key] === method ? result.units[key] :
          calculate({ ...input, modes: { ...modes, [key]: method } }, prices, products).units[key];
        value.textContent = unit == null ? "시세 미입력" : money(unit, true);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        value.textContent = "계산 범위 초과";
      }
    }
  }
}
let latest;
function update() {
  const p = products[id];
  find("#cf-settings-label").textContent = settings.time + " 시작 · 성공률 " + (settings.success || "—") + "%";
  const [hours, minutes] = settings.time.split(":").map(Number);
  const input = { ...settings, id, modes, learned, start: hours * 3600 + minutes * 60 };
  if (p.scissors) find("#cf-scissors").hidden = !settings.scissors;
  if (find("#cf-side")) find("#cf-side").hidden = !settings.recover;
  if (find("#cf-alt")) {
    const field = find('[data-setting="altCount"]');
    find("#cf-alt-total").textContent = field.validity.valid ? "하루 피로도 " + fmt(settings.altCount * 500) : "";
  }
  const invalid = find("input:invalid");
  try {
    if (invalid) throw new RangeError((invalid.getAttribute("aria-label") || "시작 시각") +
      (invalid.dataset.setting === "count" ? "는 1~99,999개로 입력하세요." :
        invalid.dataset.price ? " · 12자리 이내 정수 메소를 입력하세요." :
        invalid.min ? " 입력 범위 " + invalid.min + " ~ " + invalid.max : " 확인 필요"));
    const r = calculate(input, prices, products);
    latest = r;
    renderComparisons(input, r);
    for (const el of root.querySelectorAll("[data-line]")) {
      const key = el.dataset.line;
      const required = r.rows.some(item => item.key === key);
      const comparison = key !== id && !required && !(settings.recover && r.byproducts[key]);
      el.classList.toggle("cf-compare-only", comparison);
      const input = el.querySelector("input");
      input.placeholder = comparison ? "비교용 시세" : key === id ? "판매가 입력" : "시세 입력";
      input.setAttribute("aria-required", String(!comparison && key !== id));
    }
    find("#cf-output").textContent = fmt(r.batches) + "회 × " + p.yield + "개 · " + fmt(r.quantity) + "개 판매" +
      (r.quantity > settings.count ? " (+" + fmt(r.quantity - settings.count) + "개)" : "");
    find("#cf-summary").innerHTML = summary(r);
    find("#cf-materials").innerHTML = materials(r) + phases(r);
    const books = r.stages.reduce((total, stage) => total + stage.recipes, 0);
    find("#cf-days").textContent = "총 " + fmt(r.plan.days.length) + "일 · 피로도 " + fmt(r.plan.main + r.plan.alt) +
      (books || p.recipe ? " · 레시피 " + fmt(books) + "장" : "");
    find("#cf-plan").innerHTML = find("#cf-schedule").open ? schedule(r) : "";
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    latest = null;
    find("#cf-summary").textContent = error.message;
    for (const el of root.querySelectorAll("#cf-output,#cf-materials,#cf-plan,#cf-days,.cf-need,.cf-modes b")) el.textContent = "";
  }
}
root.addEventListener("toggle", event => {
  if (event.target.id === "cf-schedule" && event.target.open && latest) find("#cf-plan").innerHTML = schedule(latest);
}, true);

function message(text) { find("#cf-message").textContent = text; }
function persist() {
  if (!save(KEY, prices)) message("브라우저 저장이 차단되었습니다.");
}
function useSlot(action) {
  const key = slotKey(slot);
  const saved = read(key);
  if (action === "save") {
    const invalid = find("[data-price]:invalid");
    if (invalid) { invalid.reportValidity(); return; }
    if (saved && !confirm(slot + "번 프리셋을 전체 품목의 현재 시세로 덮어쓸까요?")) return;
    const ok = save(key, { time: Date.now(), prices });
    find("#cf-presets").innerHTML = presets();
    message(ok ? slot + "번 · 전체 시세 저장 완료" : "브라우저 저장 실패");
  } else if (action === "load" && saved?.prices) {
    if (!confirm(slot + "번 프리셋으로 전체 품목의 시세를 교체할까요?")) return;
    prices = readPrices(saved.prices, catalog);
    form();
    message(slot + "번 · 불러오기 완료");
    persist();
  } else if (action === "reset" || action === "defaults") {
    const clear = action === "reset";
    const question = clear ? "상점 가격을 포함해 전체 품목의 시세를 비울까요?" : "전체 품목의 시세를 지우고 상점 기본가만 채울까요?";
    if (!confirm(question + " 저장한 프리셋은 유지됩니다.")) return;
    prices = clear ? Object.fromEntries(Object.keys(shop).map(key => [key, null])) : { ...shop };
    form();
    message(clear ? "전체 시세 초기화 완료" : "상점 기본값 적용 완료");
    persist();
  }
}
root.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const data = button.dataset;
  if (data.slot) {
    slot = Number(data.slot);
    find("#cf-presets").innerHTML = presets();
    find('[data-slot="' + slot + '"]').focus({ preventScroll: true });
  }
  if (data.action) useSlot(data.action);
  if (data.mode) {
    const key = button.closest("[data-source]").dataset.source;
    modes[key] = data.mode;
    const fields = find("#cf-sourcing");
    fields.innerHTML = sourcingFields(products[id]);
    fields.querySelector(`[data-source="${key}"] [aria-pressed=true]`).focus({ preventScroll: true });
    update();
  }
  if (data.fee) {
    settings.fee = Number(data.fee);
    if (!save(FEE_KEY, settings.fee)) message("브라우저 저장이 차단되었습니다.");
    for (const b of root.querySelectorAll("[data-fee]")) b.setAttribute("aria-pressed", String(b === button));
    update();
  }
});
function selectProduct(next) {
  const focused = document.activeElement;
  const field = focused?.dataset.setting;
  id = next;
  modes = {};
  Object.assign(settings, { fatigue: products[id].fatigue, active: 0, success: products[id].success ?? 100, scissors: true });
  form();
  if (focused?.id === "cf-product") find("#cf-product").focusAfterRender({ preventScroll: true });
  else if (field) find('[data-setting="' + field + '"]')?.focus({ preventScroll: true });
}

// 쉼표 바로 옆에서 지울 때는 쉼표와 숫자를 같이 지운다.
root.addEventListener("beforeinput", event => {
  const el = event.target;
  if (!el.matches('[data-price], [data-setting="count"]') || el.selectionStart !== el.selectionEnd) return;
  const at = el.selectionStart;
  if (event.inputType === "deleteContentBackward" && el.value[at - 1] === ",") el.setSelectionRange(at - 2, at);
  if (event.inputType === "deleteContentForward" && el.value[at] === ",") el.setSelectionRange(at, at + 2);
});
root.addEventListener("input", event => {
  const el = event.target;
  const { price, setting, learned: book } = el.dataset;
  if (book) {
    if (el.checked) learned.add(book);
    else learned.delete(book);
    if (products[id].recipe === book) {
      const field = find(`[data-book-price="${book}"]`);
      field.hidden = el.checked;
      field.querySelector("input").disabled = el.checked;
    }
  } else if (price || setting === "count") {
    if (event.isComposing) return;
    const grouped = groupInput(el.value, el.selectionStart);
    const valid = grouped && (price || (grouped.amount >= 1 && grouped.amount <= 99999));
    el.setCustomValidity(valid ? "" : price ? "12자리 이내 정수 메소" : "1~99,999개");
    if (valid) {
      if (el.value !== grouped.text) {
        el.value = grouped.text;
        el.setSelectionRange(grouped.caret, grouped.caret);
      }
      if (price) {
        prices[price] = grouped.amount;
        const material = catalog.aliases[price];
        if (material) prices[material] = grouped.amount;
        persist();
      } else settings[setting] = grouped.amount;
    }
  } else if (setting === "altCount") {
    if (el.validity.valid) settings.altCount = el.valueAsNumber;
  } else if (setting) {
    settings[setting] = el.type === "checkbox" ? el.checked : el.type === "time" ? el.value : el.valueAsNumber;
  } else return;
  update();
});
let recipeRequest = 0;
async function loadRecipes() {
  const request = ++recipeRequest;
  const next = await publishedSettings("recipes", buildCatalog);
  if (request !== recipeRequest || JSON.stringify(next) === JSON.stringify(catalog)) return;
  const previous = products[id];
  catalog = next;
  ({ names, products, shop } = catalog);
  prices = readPrices(prices, catalog);
  if (!products[id]) {
    selectProduct("small");
    message("선택한 레시피가 삭제되어 기본 품목을 표시합니다.");
    return;
  }
  if (previous.fatigue !== products[id].fatigue) settings.fatigue = products[id].fatigue;
  if (previous.success !== products[id].success) settings.success = products[id].success;
  if (previous.recipe !== products[id].recipe || !products[id].duration) settings.active = 0;
  form();
}
form();
void loadRecipes();
window.addEventListener("storage", event => {
  if (event.key === updateKey("recipes")) void loadRecipes();
});
