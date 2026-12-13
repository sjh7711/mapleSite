import assert from "node:assert/strict";
import { test } from "node:test";
import { listingPrefill, rememberListing } from "../src/shared/blacksmith-inbox-prefill.js";

function browser(initial = null) {
  let value = initial;
  return () => ({ getItem: () => value, setItem: (_, next) => { value = next; } });
}

const values = { discord: "https://discord.com/invite/Ab_C-12", promotion: "오후 7시\n1.07배" };
const active = { discord: "https://discord.gg/Ab_C-12", promotion: "변경된 문구" };

test("새 대장장이와 비공개 설정은 같은 브라우저에서 마지막 저장값만 불러온다", () => {
  const storage = browser();
  assert.equal(listingPrefill(null, storage), null);
  rememberListing({ ...values, name: "이름", browserToken: "private" }, storage);
  rememberListing(null, storage);
  assert.deepEqual(JSON.parse(storage().getItem()), values);
  assert.deepEqual(listingPrefill(null, storage), values);
  assert.deepEqual(listingPrefill(undefined, storage), values);
  assert.equal(listingPrefill(null, browser()), null);
});

test("현재 등록된 정보가 우선하며 같은 초대 코드의 원래 주소 표기만 유지한다", () => {
  const storage = browser();
  rememberListing(values, storage);
  assert.deepEqual(listingPrefill(active, storage), { ...values, promotion: active.promotion });
  const other = { ...active, discord: "https://discord.gg/other" };
  assert.deepEqual(listingPrefill(other, storage), other);
  assert.equal(listingPrefill({ ...active, promotion: "" }, storage).promotion, "");
  rememberListing({ ...other, promotion: "" }, storage);
  assert.deepEqual(listingPrefill(null, storage), { ...other, promotion: "" });
});

test("유효하지 않은 값이나 저장소 오류는 실제 등록 정보와 저장 성공에 영향을 주지 않는다", () => {
  for (const storage of [browser("{"), browser('{"discord":"https://example.org"}'),
    browser(JSON.stringify({ ...values, promotion: "x".repeat(121) })), () => { throw new Error("blocked"); }]) {
    assert.equal(listingPrefill(null, storage), null);
    assert.deepEqual(listingPrefill(active, storage), active);
    assert.doesNotThrow(() => rememberListing(values, storage));
  }
  const storage = browser();
  rememberListing(values, storage);
  rememberListing({ discord: "invalid" }, storage);
  assert.deepEqual(listingPrefill(null, storage), values);
});
