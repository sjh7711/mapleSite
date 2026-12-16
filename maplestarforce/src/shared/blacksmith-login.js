// Only the login tab keeps this random channel name. The server session stays in its cookie.
const TAB_KEY = "maplestarforce:discord-login-tab";
const results = new Set(["ok", "cancel", "expired", "error", "blocked"]);
let pending;

export async function openDiscordLogin(request, onResult) {
  if (pending && !pending.tab.closed) {
    pending.tab.focus();
    return;
  }
  // Open synchronously within the click. Do not give Discord access to the calculator.
  const tab = window.open("about:blank", "_blank");
  if (!tab) throw new Error("팝업이 차단됐습니다. 이 사이트의 팝업을 허용한 뒤 다시 시도해 주세요.");
  pending?.dispose();
  let channel, timer;
  function dispose() {
    clearTimeout(timer);
    channel?.close();
    if (pending?.tab === tab) pending = null;
  }
  try {
    tab.opener = null;
    tab.document.title = "디스코드 로그인";
    tab.document.body.textContent = "디스코드 로그인 화면을 여는 중입니다.";
    const id = crypto.randomUUID();
    tab.sessionStorage.setItem(TAB_KEY, id);
    channel = new BroadcastChannel(TAB_KEY + ":" + id);
    pending = { tab, dispose };
    channel.onmessage = ({data}) => {
      if (!results.has(data)) return;
      channel.postMessage("received");
      dispose();
      onResult(data);
    };
    const {url} = await request("/discord/start", {method:"POST", body:{}});
    const target = new URL(url);
    if (target.origin !== "https://discord.com" || target.pathname !== "/oauth2/authorize")
      throw new Error("로그인 주소를 확인할 수 없습니다.");
    if (tab.closed) { dispose(); return; }
    // Cross-origin navigation can detach the window handle. Listen through the OAuth expiry.
    timer = setTimeout(dispose, 330_000);
    tab.location.replace(target.href);
  } catch (error) {
    dispose();
    tab.close();
    throw error;
  }
}

// Without an acknowledgement (e.g. the original tab was closed), use the regular callback page.
export async function finishDiscordLoginTab() {
  const status = location.hash.match(/^#smith-login-([a-z]+)$/u)?.[1];
  if (!results.has(status)) return false;
  let channel;
  try {
    const id = sessionStorage.getItem(TAB_KEY);
    if (!id) return false;
    sessionStorage.removeItem(TAB_KEY);
    channel = new BroadcastChannel(TAB_KEY + ":" + id);
    const received = await new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), 2000);
      channel.onmessage = ({data}) => {
        if (data !== "received") return;
        clearTimeout(timeout);
        resolve(true);
      };
      channel.postMessage(status);
    });
    if (!received) return false;
    history.replaceState(null, "", location.pathname + location.search);
    document.body.textContent = "기존 스타포스 탭에서 로그인 결과를 확인하세요. 이 탭은 닫아도 됩니다.";
    window.close();
    return true;
  } catch {
    return false;
  } finally {
    channel?.close();
  }
}
