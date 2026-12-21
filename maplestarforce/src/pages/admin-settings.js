import { ABILITY_JOB_PRESETS } from "../data/ability-job-presets.js";
import { abilityModes, originalJob, lineSpec, validatedJob } from "../shared/job-defaults.js";
import { baseRecipes as products, bookTypes, buildCatalog, compact, recipeCopy, materialNames, bookNames } from "../shared/extra-recipes.js";
import { names, shop } from "../shared/craft-catalog.js";
import { orderedTextMatcher, koreanSyllableInitial } from "../shared/korean-search.js";
import { settingsUrl, updateKey } from "../shared/published-settings.js";
import "../admin-settings.css";

const esc = value => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const options = (items, selected) => items.map(([key, name]) =>
  `<option value="${esc(key)}" ${key === selected ? "selected" : ""}>${esc(name)}</option>`).join("");
const suggestions = items => [...new Set(items)].map(item => `<option value="${esc(item)}"></option>`).join("");
const itemOptions = (spec, type) => options(spec.options.map(o => [o.id, o.label]), type);
const valueOptions = (spec, type, minimum) => {
  const unit = spec.options.find(o => o.id === type)?.unit ?? "";
  return options([...spec.values(type)].reverse().map(n => [n, n + unit]), minimum);
};

function abilityForm(draft) {
  return Object.entries(abilityModes).map(([key, label]) => `
    <section class="cfg-mode" data-mode="${key}">
      <h3>${label}</h3>
      ${draft[key].map(({ type, minimum }, i) => {
        const spec = lineSpec(key, i);
        const title = label + " " + (i + 1) + "줄";
        return `<div class="cfg-line">
          <span data-grade="${spec.grade}">${i + 1}줄 · ${spec.grade === "unique" ? "유니크" : "레전드리"}</span>
          <select aria-label="${title} 옵션" data-option="${i}">${itemOptions(spec, type)}</select>
          <select aria-label="${title} 수치" data-minimum>${valueOptions(spec, type, minimum)}</select>
        </div>`;
      }).join("")}
    </section>`).join("");
}
function readAbility(editor) {
  return validatedJob(Object.fromEntries([...editor.querySelectorAll("[data-mode]")].map(group => [
    group.dataset.mode, [...group.querySelectorAll(".cfg-line")].map(row => ({
      type: row.querySelector("[data-option]").value,
      minimum: Number(row.querySelector("[data-minimum]").value),
    })),
  ])));
}
function emptyRecipe(intermediateOnly) {
  return { intermediateOnly, group: intermediateOnly ? "중간재" : "비약", name: "", skill: "연금술 10", yield: 1, fatigue: 5, success: 100,
    book: "none", bookName: "", scissors: false, materials: [{ name: "", amount: 1, price: null }] };
}
function sourcing(row, links) {
  const linked = links.get(compact(row.name));
  return options([["auto", linked ? "직접 제작 가능" : "자동 연결"], ["buy", "구매 전용"]], row.source ?? "auto");
}
function materialRow(row, fixed, links) {
  return `<div class="cfg-material">
    <input aria-label="재료명" list="cfg-materials" placeholder="재료 선택 또는 입력" maxlength="60" required value="${esc(row.name)}">
    <input aria-label="1회 필요 수량" type="number" inputmode="numeric" min="1" max="99999" required value="${row.amount}">
    <input aria-label="개당 상점가" type="number" inputmode="numeric" min="0" max="999999999999" placeholder="시세 입력" ${fixed ? "readonly" : ""} value="${esc(row.price)}">
    <select aria-label="재료 조달 방식">${sourcing(row, links)}</select>
    <button type="button" data-do="remove" aria-label="재료 삭제">×</button>
  </div>`;
}
function recipeForm(item, materials, books, links, original) {
  const side = item.byproduct;
  return `<div class="cfg-meta">
    <label class="cfg-wide">제작 품목<input name="product" ${original ? "readonly" : ""} maxlength="60" required value="${esc(item.name)}" placeholder="품목 이름"></label>
    <label>분류<input list="cfg-group" name="group" maxlength="60" required value="${esc(item.group)}"></label>
    <label class="cfg-wide">필요 기술<input list="cfg-skill" name="skill" maxlength="60" required value="${esc(item.skill)}"></label>
    <label>1회 생산량<input type="number" inputmode="numeric" name="count" required min="1" max="9999" value="${item.yield}"></label>
    <label>1회 피로도<input type="number" inputmode="numeric" name="fatigue" required min="1" max="500" value="${item.fatigue}"></label>
    <label>성공률 (%)<input type="number" inputmode="numeric" name="success" required min="10" max="100" value="${item.success}"></label>
    <label>레시피 사용<select name="book">${options(Object.entries(bookTypes), item.book)}</select></label>
    <label class="cfg-wide" data-book ${item.book === "none" ? "hidden" : ""}>레시피 이름<input name="bookName" list="cfg-books" maxlength="60" placeholder="비우면 품목명으로 자동 생성" value="${esc(item.bookName)}"></label>
    ${item.intermediateOnly ? "" : `<label class="cfg-check"><input name="scissors" type="checkbox" ${item.scissors ? "checked" : ""}>판매용 가위 비용 포함</label>`}
  </div>
  <div class="cfg-material-title"><h3>1회 제작 재료</h3><button type="button" data-do="add">+ 재료 추가</button></div>
  <div class="cfg-material cfg-labels"><span>재료명</span><span>수량</span><span>상점가 (메소)</span><span>조달 방식</span></div>
  <div data-rows>${item.materials.map(row => materialRow(row, materials.has(compact(row.name)), links)).join("")}</div>
  <p class="cfg-muted">자동 연결은 같은 이름의 레시피가 있으면 구매와 제작을 비교합니다. 구매 전용은 시세만 사용합니다.</p>
  <div class="cfg-material-title">
    <label class="cfg-check"><input type="checkbox" name="hasSide" ${side ? "checked" : ""}>부산물 설정</label>
  </div>
  <fieldset data-side class="cfg-meta" ${side ? "" : "hidden disabled"}>
    <label class="cfg-wide">부산물 이름<input name="sideName" maxlength="60" list="cfg-materials" required value="${esc(side?.name)}"></label>
    <label>발생 시 수량<input type="number" name="sideCount" min="1" max="99999" required value="${side?.amount ?? 1}"></label>
    <label>시도당 확률 (%)<input type="number" name="sideChance" min="0.01" step="0.01" max="100" required value="${side?.chance ?? 10}"></label>
  </fieldset>
  <datalist id="cfg-materials">${suggestions([...materials.values()].map(m => m.name))}</datalist>
  <datalist id="cfg-books">${suggestions(books)}</datalist>
  <datalist id="cfg-group">${suggestions([...Object.values(products).map(p => p.group), "장비"])}</datalist>
  <datalist id="cfg-skill">${suggestions([...Object.values(products).map(p => p.skill), "연금술 장인", "장비 제작 명장"])}</datalist>`;
}
function readRecipe(form, intermediateOnly) {
  const data = new FormData(form);
  const name = data.get("product").trim();
  return {
    name, group: data.get("group").trim(), skill: data.get("skill").trim(),
    yield: Number(data.get("count")), fatigue: Number(data.get("fatigue")), success: Number(data.get("success")),
    book: data.get("book"), bookName: data.get("book") === "none" ? "" : data.get("bookName").trim() || name + " 제작 레시피",
    scissors: data.has("scissors"), intermediateOnly,
    byproduct: data.has("hasSide") ? {
      name: data.get("sideName").trim(), amount: Number(data.get("sideCount")), chance: Number(data.get("sideChance")),
    } : null,
    materials: [...form.querySelectorAll("[data-rows] > div")].map(row => {
      const [name, count, price] = row.querySelectorAll("input");
      return { name: name.value.trim(), source: row.querySelector("select").value, amount: count.valueAsNumber, price: price.value === "" ? null : price.valueAsNumber };
    }),
  };
}

async function request(section, change) {
  const response = await fetch(settingsUrl(section, true), {
    credentials: "same-origin", cache: "no-store",
    ...(change ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) } : {}),
  });
  if (response.status === 401) {
    location.replace("../login/");
    throw new Error("다시 로그인해 주세요.");
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.entries) throw new Error(body?.error ?? "설정을 불러오지 못했습니다.");
  return body;
}

export function mountEditor(panel, section) {
  const ability = section === "ability";
  panel.className = "cfg";
  panel.innerHTML = `<aside class="admin-card cfg-browser">
      ${ability ? "" : `<div class="cfg-tabs" role="group" aria-label="레시피 종류">
        <button type="button" data-do="finished" aria-pressed="true">완제품</button>
        <button type="button" data-do="parts" aria-pressed="false">중간재</button>
      </div><button type="button" class="admin-primary" data-do="new">+ 레시피 추가</button>`}
      <input type="search" autocomplete="off" placeholder="${ability ? "직업명·초성 검색" : "제작 품목 검색"}" aria-label="${ability ? "직업 검색" : "품목 검색"}">
      <div class="cfg-list"></div>
    </aside>
    <form class="admin-card cfg-main">
      <div class="cfg-heading"><h2></h2><button type="button" data-do="copy" hidden>복사해서 추가</button></div>
      <fieldset disabled></fieldset>
      <p role="status" class="admin-message" aria-live="polite"></p>
      <div class="cfg-actions">
        <button type="button" class="admin-danger" data-do="delete" hidden>레시피 삭제</button>
        <button type="button" data-do="default" hidden>기본값 복원</button>
        <button type="button" data-do="reload">새로고침</button>
        <button type="submit" class="admin-primary" disabled>변경사항 저장</button>
      </div>
    </form>`;
  const find = selector => panel.querySelector(selector);
  const action = key => find('[data-do="' + key + '"]');
  const editor = find("fieldset");
  const search = find("input[type=search]");
  const list = find(".cfg-list");
  const save = find('[type="submit"]');
  const form = find("form");
  let doc, busy = false, dirty = false, materials = new Map();
  let parts = false;
  const links = new Map();
  let id = ability ? ABILITY_JOB_PRESETS[0].id : "small";
  const builtIn = () => !ability && Object.hasOwn(products, id);
  const status = (message, tone = "") => {
    const el = find("[role=status]");
    el.textContent = message;
    el.dataset.error = String(tone === "error");
    el.dataset.success = String(tone === "ok");
  };
  const available = () => !busy && (!dirty || confirm("저장하지 않은 변경사항을 버릴까요?"));
  function lock(state) {
    busy = state;
    editor.disabled = !doc || busy;
    for (const b of panel.querySelectorAll("button[data-do]")) b.disabled = busy || (!doc && b !== action("reload"));
    save.disabled = editor.disabled || !dirty;
  }
  function change() {
    if (!doc || busy) return;
    dirty = true;
    save.disabled = false;
    status("저장하지 않은 변경사항이 있습니다.");
  }
  function drawList() {
    if (!doc) return;
    const matches = orderedTextMatcher(search.value);
    const rows = ability ? ABILITY_JOB_PRESETS.map(j => [j.id, j.name])
      : Object.entries({ ...products, ...doc.entries })
        .filter(([, item]) => !!item.intermediateOnly === parts).map(([key, item]) => [key, item.name]);
    list.innerHTML = rows.filter(([, name]) =>
      matches(name) || matches([...name].map(c => koreanSyllableInitial(c) ?? c).join("")))
      .map(([key, name]) => `<button type="button" data-id="${esc(key)}" aria-pressed="${key === id}">
        ${esc(name)}${!ability && !Object.hasOwn(products, key) ? "<small>추가</small>" : ""}
      </button>`).join("") || '<p class="cfg-muted">검색 결과가 없습니다.</p>';
  }
  function draw(copy) {
    dirty = !!copy;
    const original = builtIn();
    const value = copy ?? doc.entries[id] ?? (ability ? originalJob(id) : original ? recipeCopy(id) : emptyRecipe(parts));
    find("h2").textContent = ability ? id : id ? value.name : parts ? "새 중간재" : "새 완제품";
    action("copy").hidden = ability || !id;
    action("delete").hidden = ability || !id || original;
    action("default").hidden = !ability && !original;
    save.textContent = ability ? "직업 설정 저장" : id ? "변경사항 저장" : "레시피 추가";
    if (ability) editor.innerHTML = abilityForm(value);
    else {
      action("finished").setAttribute("aria-pressed", String(!parts));
      action("parts").setAttribute("aria-pressed", String(parts));
      action("new").textContent = parts ? "+ 중간재 추가" : "+ 레시피 추가";
      links.clear();
      materials = new Map(materialNames.map(name => [compact(name), { name, price: null }]));
      for (const [key, price] of Object.entries(shop)) materials.set(compact(names[key]), { name: names[key], price });
      const books = [...bookNames];
      for (const [key, item] of Object.entries({ ...products, ...doc.entries })) {
        if (key === id) continue;
        links.set(compact(item.name), key);
        materials.set(compact(item.name), { name: item.name, price: null });
        if (!doc.entries[key]) continue;
        for (const row of item.materials) materials.set(compact(row.name), row);
        if (item.bookName) books.push(item.bookName);
      }
      editor.innerHTML = recipeForm(value, materials, books, links, original);
    }
    drawList();
    lock(false);
    status(copy && !id ? "새 품목명을 입력해 주세요." : ability ? (doc.entries[id] ? "저장한 직업 설정입니다." : "기본 설정입니다.") : "");
  }
  async function load() {
    if (!available()) return;
    lock(true);
    status("불러오는 중입니다.");
    try {
      doc = await request(section);
      if (!ability && !builtIn() && !doc.entries[id]) id = "";
      draw();
    } catch (error) { status(error.message, "error"); }
    finally { lock(false); }
  }
  async function submit(value) {
    if (!doc || busy) return;
    lock(true);
    status("저장 중입니다.");
    try {
      doc = await request(section, { id, revision: doc.revision, value });
      id = !ability && value === null ? "" : doc.id;
      search.value = "";
      draw();
      status(value === null ? "레시피를 삭제했습니다." : "저장했습니다. 계산기에 반영됩니다.", "ok");
      try { localStorage.setItem(updateKey(section), String(doc.revision)); } catch {}
    } catch (error) { status(error.message, "error"); }
    finally { lock(false); }
  }
  panel.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || busy) return;
    const { id: next, do: command } = button.dataset;
    if (command === "reload") return void load();
    if (!doc) return;
    if (command === "finished" || command === "parts") {
      if (parts === (command === "parts") || !available()) return;
      parts = !parts;
      search.value = "";
      id = parts ? "seedOil" : "small";
      draw();
    } else if (next != null || command === "new" || command === "copy") {
      if (next === id || !available()) return;
      const copy = command === "copy" ? { ...(doc.entries[id] ?? recipeCopy(id)), name: "" } : null;
      id = next ?? "";
      draw(copy);
      if (!id) find('[name="product"]').focus();
    } else if (command === "default") {
      if (ability) editor.innerHTML = abilityForm(originalJob(id));
      else draw(recipeCopy(id));
      change();
      status("기본값을 불러왔습니다. 저장하면 적용됩니다.");
    } else if (command === "delete" && id && !builtIn() && confirm(doc.entries[id].name + " 레시피를 삭제할까요? 연결된 재료는 구매만 가능해집니다.")) {
      void submit(null);
    } else if (command === "add") {
      const rows = find("[data-rows]");
      if (rows.childElementCount >= 24) return status("재료는 24개까지 등록할 수 있습니다.", "error");
      rows.insertAdjacentHTML("beforeend", materialRow({ name: "", amount: 1, price: null }, false, links));
      rows.lastElementChild.querySelector("input").focus();
      change();
    } else if (command === "remove") {
      button.closest(".cfg-material").remove();
      change();
    }
  });
  search.addEventListener("input", drawList);
  editor.addEventListener("input", event => {
    const el = event.target;
    if (el.matches('[aria-label="재료명"]')) {
      const price = el.closest(".cfg-material").querySelector('[aria-label="개당 상점가"]');
      const match = materials.get(compact(el.value));
      price.readOnly = !!match;
      price.value = match?.price ?? "";
      const select = el.closest(".cfg-material").querySelector("select");
      select.innerHTML = sourcing({ name: el.value, source: select.value }, links);
    }
    change();
  });
  editor.addEventListener("change", event => {
    const el = event.target;
    if (el.hasAttribute("data-option")) {
      const spec = lineSpec(el.closest("[data-mode]").dataset.mode, Number(el.dataset.option));
      el.nextElementSibling.innerHTML = valueOptions(spec, el.value, spec.values(el.value).at(-1));
    }
    if (el.name === "hasSide") {
      const fields = find("[data-side]");
      fields.disabled = fields.hidden = !el.checked;
      if (el.checked) fields.querySelector("input").focus();
    }
    if (el.name === "book") find("[data-book]").hidden = el.value === "none";
    change();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (busy || !dirty) return;
    try {
      const data = ability ? readAbility(editor) : readRecipe(form, parts);
      if (!ability) buildCatalog({ ...doc.entries, [id || "custom_" + "0".repeat(32)]: data });
      void submit(data);
    } catch (error) { status(error.message, "error"); }
  });
  window.addEventListener("beforeunload", event => {
    if (dirty) { event.preventDefault(); event.returnValue = ""; }
  });
  void load();
}
