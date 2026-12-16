import assert from "node:assert/strict";
import test from "node:test";
import { finishDiscordLoginTab, openDiscordLogin } from "../src/shared/blacksmith-login.js";

test("Discord login opens before the request and only sends the result back to its initiating tab", async t => {
  const storage = new Map();
  const sessionStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const document = { body: {} };
  const location = { pathname: "/starforce/", search: "?demo=1", hash: "#smith-login-ok" };
  let replaced, tab, blocked = false;
  const history = { replaceState: (_, __, path) => { replaced = path; } };
  const window = {
    open(url, target) {
      assert.equal(url, "about:blank");
      assert.equal(target, "_blank");
      if (blocked) return null;
      tab = { sessionStorage, document, closed: false, close: () => { tab.closed = true; },
        location: { replace: url => { tab.url = url; } } };
      return tab;
    },
    close: () => tab.close(),
  };
  for (const [key, value] of Object.entries({ sessionStorage, document, location, history, window })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
  }

  assert.equal(await finishDiscordLoginTab(), false, "a regular callback has no tab marker");
  const url = "https://discord.com/oauth2/authorize?scope=identify";
  for (const status of ["ok", "cancel", "expired", "error", "blocked"]) {
    let result;
    await openDiscordLogin(async (path, options) => {
      assert.equal(path, "/discord/start");
      assert.equal(options.method, "POST");
      assert.equal(tab.opener, null);
      assert.equal(storage.size, 1);
      return { url };
    }, value => { result = value; });
    assert.equal(tab.url, url);
    assert.equal(tab.closed, false);
    location.hash = "#smith-login-" + status;
    assert.equal(await finishDiscordLoginTab(), true);
    assert.equal(result, status);
    assert.equal(replaced, "/starforce/?demo=1");
    assert.equal(storage.size, 0);
    assert.equal(tab.closed, true);
  }

  await assert.rejects(openDiscordLogin(async () => ({ url: "https://example.org/oauth2/authorize" })), /로그인 주소/);
  assert.equal(tab.closed, true);
  blocked = true;
  await assert.rejects(openDiscordLogin(assert.fail), /팝업/);
});
