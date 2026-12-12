// Re-evaluate on both container and content resize (including opening a details panel).
export function indicateTableOverflow(scroll) {
  const hint = document.createElement("div");
  hint.className = "table-scroll-hint";
  hint.textContent = "옆으로 밀어 보기 →";
  hint.hidden = true;
  scroll.before(hint);
  const update = () => {
    hint.hidden = scroll.scrollWidth <= scroll.clientWidth + 1;
    const remaining = scroll.scrollWidth - scroll.clientWidth - scroll.scrollLeft;
    hint.style.visibility = remaining > 1 ? "visible" : "hidden";
    scroll.classList.toggle("table-scroll--more", remaining > 1);
  };
  scroll.addEventListener("scroll", update, { passive: true });
  const observer = new ResizeObserver(update);
  observer.observe(scroll);
  observer.observe(scroll.querySelector("table"));
}
