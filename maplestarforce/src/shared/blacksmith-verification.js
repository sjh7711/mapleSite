// The lookup starts on focus, while the create form starts as soon as it mounts.
// A completed challenge enables the original action. It never submits a form.
export function verificationButton(button, mount) {
  const label = button.textContent;
  let phase = "idle", widget, sending = false, disposed = false;
  let timer;
  button.setAttribute("aria-live", "polite");

  function render() {
    const checking = phase === "checking" && !sending;
    button.dataset.verification = sending ? "sending" : phase;
    button.disabled = sending || checking || phase === "interactive";
    button.setAttribute("aria-busy", String(checking || sending));
    button.textContent = checking ? "확인 중…" : phase === "failed" && !sending ? "확인 재시도" : label;
  }

  function change(next) {
    if (disposed) return;
    clearTimeout(timer);
    phase = next;
    // A blocked script must not leave the action disabled indefinitely.
    if (phase === "checking") timer = setTimeout(() => change("failed"), 25000);
    render();
  }

  let attempt = 0;
  async function start() {
    if (disposed || phase !== "idle") return;
    const current = ++attempt;
    change("checking");
    try {
      const instance = await mount(next => {
        if (current === attempt) change(next);
      });
      if (disposed || current !== attempt) instance?.remove();
      else widget = instance;
    } catch {
      if (current === attempt) change("failed");
    }
  }

  render();
  return {
    start,
    begin() {
      if (disposed || button.disabled) return false;
      if (phase === "failed") {
        widget?.remove();
        widget = null;
        phase = "idle";
      }
      if (phase === "idle") { void start(); return false; }
      if (!widget?.token()) return false;
      sending = true;
      render();
      return true;
    },
    token: () => disposed ? "" : widget?.token(),
    finish(used) {
      if (disposed) return;
      sending = false;
      if (!used) { render(); return; }
      change("checking");
      try { widget.reset(); } catch { change("failed"); }
    },
    remove() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      widget?.remove();
    },
  };
}
