import { publicApiPath } from "./public-api-path.js";
import { priceItems, toMeso, validPrice } from "./price-reports.js";

export function collectPrices(tool) {
  const pending = new Map();
  const edits = new WeakMap();
  let timer;
  function normalView() {
    return !location.hash.startsWith("#share=") && !/[?&](?:inbox|smith)=/.test(location.search) &&
      !document.querySelector(".inbox-active,.inbox-application");
  }
  async function flush() {
    clearTimeout(timer);
    const values = [...pending].map(([item, price]) => ({ item, price }));
    pending.clear();
    if (!values.length || !normalView()) return;
    try {
      await fetch(publicApiPath("price-reports/report"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool, values }), credentials: "same-origin",
        referrerPolicy: "no-referrer", keepalive: true,
      });
    } catch { /* 통계 전송 실패 시 입력값을 따로 저장하거나 재시도하지 않는다. */ }
  }

  // 한 칸에서 확정한 변경만 전송한다. 자동 복원, 복사, 가격 동기화는 입력으로 세지 않는다.
  const field = { craft: "price", starforce: "pricePresetId", pet: "key" }[tool];
  const keyOf = el => el.dataset[field];
  const amount = el => toMeso(tool, el.value);
  function eligible(el) {
    return el instanceof HTMLInputElement && !el.readOnly && !el.disabled &&
      priceItems[tool].has(keyOf(el)) && normalView();
  }
  document.addEventListener("focusin", e => {
    const el = e.target;
    if (eligible(el)) edits.set(el, { initial: amount(el), dirty: false });
  },true);
  function mark(e) {
    const edit = edits.get(e.target);
    if (edit && e.isTrusted) edit.dirty = true;
  }
  document.addEventListener("input", mark, true);
  document.addEventListener("keydown", e => {
    if ((tool === "starforce" || tool === "pet") && ["ArrowUp","ArrowDown"].includes(e.key)) mark(e);
    if (e.key === "Enter" && !e.isComposing && e.isTrusted) commit(e.target);
  },true);
  function commit(el) {
    const edit = edits.get(el);
    if (!edit?.dirty || !eligible(el)) return;
    edit.dirty = false;
    const item = keyOf(el);
    const price = amount(el);
    if (price === edit.initial) return;
    edit.initial = price;
    pending.delete(item);
    if (!el.validity.valid || !validPrice(tool,item,price)) return;
    pending.set(item,price);
    clearTimeout(timer);
    timer = setTimeout(flush, 1200);
  }
  document.addEventListener("blur", e => {
    commit(e.target);
    edits.delete(e.target);
  },true);
  window.addEventListener("pagehide", () => { commit(document.activeElement); void flush(); });
}
