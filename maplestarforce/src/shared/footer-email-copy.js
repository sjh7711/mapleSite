async function copyEmail(address) {
  try {
    await navigator.clipboard.writeText(address);
    return true;
  } catch {
    const focused = document.activeElement;
    const helper = document.createElement("textarea");
    helper.value = address;
    helper.readOnly = true;
    helper.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
    document.body.append(helper);
    try {
      helper.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      helper.remove();
      focused?.focus({ preventScroll: true });
    }
  }
}

const email = document.querySelector("#contact-mail");
const feedback = document.querySelector("#contact-mail-status");
let feedbackTimer;
let latestClick = 0;

email.addEventListener("click", async () => {
  const click = ++latestClick;
  const copied = await copyEmail(email.textContent.trim());
  if (click !== latestClick) return;

  clearTimeout(feedbackTimer);
  feedback.textContent = copied ? "복사 완료" : "복사 실패";
  feedbackTimer = setTimeout(() => {
    feedback.textContent = "";
  }, 1000);
});
