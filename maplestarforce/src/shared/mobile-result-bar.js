const MOBILE_RESULT_BAR_ID = "mobile-result-bar";

function text(node) {
  return node?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function compactLabel(label) {
  if (/추정 적정가/.test(label)) return "추정 적정가";
  if (/평균 명성치/.test(label)) return "평균 명성치";
  if (/평균 서큘레이터/.test(label)) return "평균 서큘레이터";
  if (/평균.*비용|비용.*평균/.test(label)) return "평균 비용";
  if (/예상 총지출/.test(label)) return "예상 총지출";
  return label || "계산 결과";
}

function resultSummary(result) {
  const hero = result.querySelector(".result-hero");
  if (hero) {
    return {
      label: compactLabel(text(hero.querySelector(".result-hero__label"))),
      amount: hero.querySelector("strong"),
    };
  }

  const reach = result.querySelector(".reach-control");
  const manual = reach?.dataset.mode === "chance";
  const chance = reach?.dataset.chance;
  // 추가옵션은 평균 확률의 기준으로 사용하는 환불과 같은 행을 표시한다.
  const source = reach?.querySelector("[data-mobile-result-source]");
  if (source) {
    return {
      label: text(source.querySelector("th")) + " " + (chance || "평균"),
      amount: source.querySelector(manual ? "td:last-child strong" : "td:first-of-type strong"),
    };
  }

  // 비교표의 마지막 행은 총비용, 메소를 쓰지 않는 계산기에서는 필요 재료다.
  const metric = reach?.querySelector(manual
    ? ".reach-comparison .metric:last-child"
    : ".reach-comparison .metric:nth-last-child(2)");
  if (metric) {
    const unit = text(metric.querySelector("span")).replace(/^필요 솔 에르다 조각$/, "조각");
    return { label: (chance || "평균") + " " + unit, amount: metric.querySelector("strong") };
  }

  const total = [...result.querySelectorAll(".metric")].find((box) =>
    /평균.*비용|비용.*평균/.test(text(box.querySelector("span"))),
  );
  return { label: "평균 비용", amount: total?.querySelector("strong") };
}

function createBar() {
  const bar = document.createElement("button");
  bar.id = MOBILE_RESULT_BAR_ID;
  bar.type = "button";
  bar.className = "mobile-result-bar";
  bar.hidden = true;
  bar.setAttribute("aria-label", "계산 결과로 이동");

  const summary = document.createElement("span");
  summary.className = "mobile-result-bar__summary";
  const label = document.createElement("span");
  label.className = "mobile-result-bar__label";
  const value = document.createElement("strong");
  value.className = "mobile-result-bar__value";
  summary.append(label, value);

  const action = document.createElement("span");
  action.className = "mobile-result-bar__action";
  action.textContent = "결과 보기";
  bar.append(summary, action);
  return bar;
}

// 총액이 첫 화면에 들어오면 요약을 위한 공간을 따로 두지 않는다.
// 긴 입력 폼에서는 상단에 한 줄을 확보해 첫 입력칸과 겹치지 않게 한다.
function trackMobileAmount(bar, tool) {
  const mobile = window.matchMedia("(max-width: 760px)");
  let amount = null;
  const syncVisibility = () => {
    if (!mobile.matches || !amount) {
      bar.hidden = true;
      return;
    }
    const rect = amount.getBoundingClientRect();
    const inline = !bar.hidden && !bar.classList.contains("mobile-result-bar--pinned");
    const rowHeight = inline ? bar.offsetHeight + (parseFloat(getComputedStyle(bar).marginBottom) || 0)
      + (parseFloat(getComputedStyle(bar.parentElement).rowGap) || 0) : 0;
    const fits = rect.bottom + window.scrollY - rowHeight <= window.innerHeight;
    const above = rect.top < 48;
    bar.classList.toggle("mobile-result-bar--pinned", fits);
    bar.classList.toggle("mobile-result-bar--above", above);
    bar.classList.toggle("mobile-result-bar--at-result", !above && rect.bottom <= window.innerHeight);
    bar.hidden = fits && !above;
  };

  const visibility = new IntersectionObserver(syncVisibility, {
    threshold: [0, 1],
    rootMargin: "-48px 0px 0px",
  });
  const resize = new ResizeObserver(syncVisibility);
  resize.observe(tool);
  window.addEventListener("resize", syncVisibility);
  return (next) => {
    if (next !== amount) {
      visibility.disconnect();
      amount = next;
      if (amount) visibility.observe(amount);
    }
    syncVisibility();
  };
}

/**
 * 모바일 계산기에서 입력 중에도 현재 비용을 표시하고, 누르면 결과 카드로 이동한다.
 * 각 계산기는 결과 영역을 통째로 다시 그리므로 #tool을 감시해 최신 값을 읽는다.
 */
export function installMobileResultBar(tool = document.querySelector("#tool")) {
  if (!tool || document.getElementById(MOBILE_RESULT_BAR_ID)) return;

  const bar = createBar();
  tool.before(bar);
  const trackAmount = trackMobileAmount(bar, tool);
  let currentResult = null;
  let scheduled = false;

  const refresh = () => {
    scheduled = false;
    currentResult = tool.querySelector(".calculator-result");
    const ready = currentResult && !currentResult.querySelector(".result-empty, #hexa-reach[hidden]");
    const summary = ready ? resultSummary(currentResult) : null;
    const amount = summary?.amount ?? null;
    if (!amount) return trackAmount(null);
    const value = text(amount);
    bar.querySelector(".mobile-result-bar__label").textContent = summary.label;
    bar.querySelector(".mobile-result-bar__value").textContent = value;
    bar.title = [summary.label, value, "결과 보기"].join(" · ");
    bar.setAttribute("aria-label", bar.title);
    trackAmount(amount);
  };

  const scheduleRefresh = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(refresh);
  };

  const observer = new MutationObserver(scheduleRefresh);
  observer.observe(tool, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ["hidden", "data-mode", "data-chance"],
  });

  bar.addEventListener("click", () => {
    const result = tool.querySelector(".calculator-result") || currentResult;
    if (!result) return;
    result.tabIndex = -1;
    result.focus({ preventScroll: true });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      result.scrollIntoView({ block: "start" });
    } else {
      result.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });

  refresh();
}

/** 스타포스는 합계가 화면 밖으로 사라지면 총비용과 복귀 버튼을 고정한다. */
export function installStarforceMobileResultBar() {
  const result = document.querySelector("#starforce-total");
  if (!result || document.getElementById(MOBILE_RESULT_BAR_ID)) return;

  const bar = createBar();
  bar.classList.add("mobile-result-bar--starforce");
  bar.setAttribute("aria-controls", result.id);
  bar.querySelector(".mobile-result-bar__label").textContent = "준비할 메소";
  const tool = result.closest(".layout");
  const cost = result.querySelector("#total-cost");
  tool.before(bar);
  const trackAmount = trackMobileAmount(bar, tool);

  let scheduled = false;
  const refresh = () => {
    scheduled = false;
    const value = text(cost);
    bar.querySelector(".mobile-result-bar__value").textContent = value;
    bar.title = "준비할 메소 " + value + " · 결과 보기";
    bar.setAttribute("aria-label", bar.title);
    trackAmount(document.querySelector("#items .item__details") ? cost : null);
  };
  const scheduleRefresh = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(refresh);
  };

  // 장비 추가·삭제와 합계 변경을 함께 반영한다.
  const observer = new MutationObserver(scheduleRefresh);
  observer.observe(document.querySelector("#items"), { childList: true });
  observer.observe(cost, { childList: true, characterData: true, subtree: true });

  bar.addEventListener("click", () => {
    result.focus({ preventScroll: true });
    result.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto" : "smooth",
      block: "start",
    });
  });
  refresh();
}
