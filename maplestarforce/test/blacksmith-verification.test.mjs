import assert from "node:assert/strict";
import { test } from "node:test";
import { verificationButton } from "../src/shared/blacksmith-verification.js";

function fixture(t, label = "신청서 열기") {
  const button = { textContent: label, dataset: {}, setAttribute(k, v) { this[k] = v; } };
  const mounts = [];
  const verification = verificationButton(button, change => {
    const widget = {
      change, token: () => widget.value, reset() { widget.value = ""; },
      remove() { widget.removed = true; },
      pass() { widget.value = "example"; change("ready"); },
    };
    mounts.push(widget);
    return widget;
  });
  t.after(() => verification.remove());
  return { button, verification, mounts };
}

test("focus and input share a challenge, and only a verified user action can submit", async t => {
  const { button, verification, mounts } = fixture(t);
  await Promise.all([verification.start(), verification.start()]);
  assert.equal(mounts.length, 1);
  assert.equal(button.textContent, "확인 중…");
  assert.equal(verification.begin(), false);
  mounts[0].pass();
  assert.equal(button.textContent, "신청서 열기");
  assert.equal(button.disabled, false);
  assert.equal(verification.begin(), true);
  assert.equal(verification.begin(), false);
  assert.equal(verification.token(), "example");
  verification.finish(true);
  assert.equal(verification.token(), "");
  assert.equal(button.disabled, true);
  mounts[0].pass();
  assert.equal(button.disabled, false);
});

test("interactive checks, local validation and expiration preserve the create action", async t => {
  const { button, verification, mounts } = fixture(t, "대장장이 열기");
  await verification.start();
  const widget = mounts[0];
  widget.change("interactive");
  assert.equal(button.textContent, "대장장이 열기");
  assert.equal(button["aria-busy"], "false");
  assert.equal(verification.begin(), false);
  widget.change("checking");
  widget.pass();
  assert.equal(verification.begin(), true);
  verification.finish(false);
  assert.equal(verification.token(), "example");
  widget.reset();
  widget.change("checking");
  assert.equal(button.disabled, true);
  widget.pass();
  assert.equal(button.disabled, false);
});

test("retry replaces the old challenge and ignores late callbacks", async t => {
  const { button, verification, mounts } = fixture(t);
  await verification.start();
  mounts[0].change("failed");
  assert.equal(button.textContent, "확인 재시도");
  assert.equal(verification.begin(), false);
  assert.equal(mounts[0].removed, true);
  mounts[0].pass();
  assert.equal(button.disabled, true);
  await Promise.resolve();
  mounts[1].pass();
  assert.equal(verification.begin(), true);
});

test("closing a tab while loading removes the late widget", async () => {
  const button = { textContent: "신청서 열기", dataset: {}, setAttribute() {} };
  let removed = false;
  const verification = verificationButton(button, async () => ({ remove() { removed = true; } }));
  const mounting = verification.start();
  verification.remove();
  await mounting;
  assert.equal(removed, true);
  assert.equal(verification.begin(), false);
});
