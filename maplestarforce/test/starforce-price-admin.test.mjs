import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { before, after, beforeEach, test } from "node:test";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = "https://starforce.test";
const password = "this-is-a-fixture-only-password-12345";
let mf, db;
before(async () => {
  const bundle = await build({ stdin: { resolveDir: root, contents: `
    import { onRequest as submitReport } from './functions/api/price-reports/report.ts';
    import { onRequest as viewReports } from './functions/api/admin/price-reports.ts';
    import { onRequest as prices } from './functions/api/starforce-prices.ts';
    import { onRequest as session } from './functions/api/admin/session.ts';
    import { onRequest as admin } from './functions/api/admin/starforce-prices.ts';
    import { onRequest as published } from './functions/api/calculator-settings.ts';
    import { onRequest as settings } from './functions/api/admin/calculator-settings.ts';
    import { onRequest as soulPrices } from './functions/api/soul-ether-prices.ts';
    import { onRequest as soulAdmin } from './functions/api/admin/soul-ether-prices.ts';
    import { onRequest as page } from './functions/admin/_middleware.ts';
    export default { fetch(request,env,ctx) {
      const path=new URL(request.url).pathname;
      const fn=path==='/api/price-reports/report'?submitReport:path==='/api/admin/price-reports'?viewReports:
        path==='/api/calculator-settings'?published:path==='/api/admin/calculator-settings'?settings:
        path==='/api/starforce-prices'?prices:path==='/api/admin/session'?session:
        path==='/api/admin/starforce-prices'?admin:path==='/api/soul-ether-prices'?soulPrices:
        path==='/api/admin/soul-ether-prices'?soulAdmin:page;
      return fn({request,env,waitUntil:p=>ctx.waitUntil(p),next:async()=>new Response('PRIVATE ADMIN PAGE')});
    }};` }, bundle: true, write: false, format: "esm", platform: "browser" });
  mf = new Miniflare(convertV4MiniflareOptions({ name: "admin-tests", modules: true, script: bundle.outputFiles[0].text,
    compatibilityDate: "2026-08-28", d1Databases: ["STARFORCE_CONFIG"],
    bindings: { STARFORCE_ADMIN_PASSWORD_HASH: createHash("sha256").update(password).digest("hex") } }));
  db = await mf.getD1Database("STARFORCE_CONFIG");
  for (const file of ["0001_initial.sql", "0002_soul_ether_prices.sql"]) {
    const sql = await readFile(new URL(`../migrations/starforce-prices/${file}`, import.meta.url), "utf8");
    await db.batch(sql.split(";").map((q) => q.trim()).filter(Boolean).map((q) => db.prepare(q)));
  }
});
after(async () => { await mf?.dispose(); });
beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM starforce_admin_sessions"), db.prepare("DELETE FROM starforce_admin_attempts"),
    db.prepare("UPDATE starforce_price_config SET revision = 0, prices = '{}', updated_at = NULL"),
    db.prepare("UPDATE soul_ether_price_config SET revision = 0, prices = '[18,18,18,70]', updated_at = NULL"),
  ]);
});
async function call(path, { method = "GET", body, cookie, origin = base, ip = "192.0.2.1", headers = {} } = {}) {
  return mf.dispatchFetch(base + path, { method, redirect: "manual", headers: {
    "Content-Type": "application/json", "CF-Connecting-IP": ip,
    ...(origin === null ? {} : { Origin: origin }), ...(cookie ? { Cookie: cookie } : {}), ...headers,
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
async function login() {
  const response = await call("/api/admin/session", { method: "POST", body: { password } });
  assert.equal(response.status, 200, await response.clone().text());
  return response.headers.get("set-cookie").split(";")[0];
}

test("관리 화면과 수정 API는 로그인 없이 접근할 수 없고 공개 가격은 읽기만 가능하다", async () => {
  const page = await call("/admin/starforce-prices/");
  assert.equal(page.status, 302); assert.equal(page.headers.get("location"), "/admin/login/");
  assert.equal((await call("/api/admin/starforce-prices")).status, 401);
  assert.equal((await call("/api/admin/starforce-prices", { method: "PUT", body: {} })).status, 401);
  assert.equal((await call("/api/starforce-prices", { method: "PUT", body: {} })).status, 405);
  const publicPrices = await (await call("/api/starforce-prices")).json();
  assert.equal(publicPrices.prices["giant-fear"], 52); assert.equal(publicPrices.revision, 0);
  assert.equal(publicPrices.password, undefined); assert.equal(publicPrices.catalog, undefined);
});

test("잘못된 비밀번호는 거부하고 정상 로그인은 보안 쿠키와 서버 세션을 발급한다", async () => {
  assert.equal((await call("/api/admin/session", { method: "POST", body: { password: "wrong" } })).status, 401);
  const response = await call("/api/admin/session", { method: "POST", body: { password } });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  for (const flag of ["__Host-starforce_admin=", "Secure", "HttpOnly", "SameSite=Strict", "Path=/"]) assert.ok(cookie.includes(flag));
  const saved = await db.prepare("SELECT token_hash FROM starforce_admin_sessions").first();
  assert.notEqual(saved.token_hash, cookie.split("=")[1].split(";")[0]);
  assert.equal((await call("/admin/starforce-prices/", { cookie: cookie.split(";")[0] })).status, 200);
});

test("다른 사이트와 Origin 없는 요청으로 로그인하거나 저장할 수 없다", async () => {
  for (const origin of [null, "null", "https://attacker.test"]) {
    assert.equal((await call("/api/admin/session", { method: "POST", origin, body: { password } })).status, 403);
  }
  const cookie = await login();
  for (const origin of [null, "https://attacker.test"]) {
    assert.equal((await call("/api/admin/starforce-prices", { method: "PUT", cookie, origin,
      body: { revision: 0, prices: { "giant-fear": 1 } } })).status, 403);
  }
});

test("로그인 시도 제한과 만료·위조 세션, 로그아웃 처리를 검증한다", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await call("/api/admin/session", { method: "POST", body: { password: "wrong" } })).status, 401);
  assert.equal((await call("/api/admin/session", { method: "POST", body: { password } })).status, 429);
  await db.prepare("DELETE FROM starforce_admin_attempts").run();
  const cookie = await login();
  assert.equal((await call("/api/admin/session", { cookie: "__Host-starforce_admin=" + "0".repeat(64) })).status, 401);
  const logout = await call("/api/admin/session", { method: "DELETE", cookie });
  assert.equal(logout.status, 200); assert.ok(logout.headers.get("set-cookie").includes("Max-Age=0"));
  assert.equal((await call("/api/admin/starforce-prices", { cookie })).status, 401);
  const expired = await login();
  await db.prepare("UPDATE starforce_admin_sessions SET expires_at = 1").run();
  assert.equal((await call("/api/admin/starforce-prices", { cookie: expired })).status, 401);
});

test("관리자가 저장한 가격이 공개 API에도 반영되고 동시 수정은 덮어쓰지 않는다", async () => {
  const cookie = await login();
  const options = { method: "PUT", cookie, body: { revision: 0, prices: { "giant-fear": 61, "eternal-hat": 2,
    "eternal-part-hat": 2, "eternal-part-top": 3, "eternal-part-bottom": 2, "eternal-part-shoulder": 2 } } };
  const results = await Promise.all([call("/api/admin/starforce-prices", options), call("/api/admin/starforce-prices", options)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const publicPrices = await (await call("/api/starforce-prices")).json();
  assert.equal(publicPrices.revision, 1); assert.equal(publicPrices.prices["giant-fear"], 61);
  assert.equal(publicPrices.prices["eternal-part-hat"], 2); assert.equal(publicPrices.prices["eternal-part-top"], 3);
  const dashboard = await (await call("/api/admin/starforce-prices", { cookie })).json();
  assert.equal(dashboard.catalog.find((i) => i.id === "astra-secondary").fixed, true);
});

test("잘못된 장비·가격·고정가 변경과 과도한 요청을 저장하지 않는다", async () => {
  const cookie = await login();
  for (const prices of [{ unknown: 5 }, { "giant-fear": -1 }, { "giant-fear": null }, { "giant-fear": "60" },
    { "giant-fear": 1_000_001 }, { "astra-secondary": 9 }, {}, JSON.parse('{"__proto__":10}')]) {
    const response = await call("/api/admin/starforce-prices", { method: "PUT", cookie, body: { revision: 0, prices } });
    assert.equal(response.status, 400, await response.text());
  }
  const large = await call("/api/admin/starforce-prices", { method: "PUT", cookie,
    body: { revision: 0, prices: { "giant-fear": 60 }, extra: "x".repeat(20000) } });
  assert.equal(large.status, 413);
  assert.equal((await (await call("/api/starforce-prices")).json()).revision, 0);
});

test("소울 에테르 관리 페이지와 쓰기는 인증을 요구하고 공개 API는 조회만 허용한다", async () => {
  assert.equal((await call("/admin/soul-ether-prices/")).status, 302);
  assert.equal((await call("/api/admin/soul-ether-prices")).status, 401);
  assert.equal((await call("/api/admin/soul-ether-prices", { method: "PUT", body: {} })).status, 401);
  assert.equal((await call("/api/soul-ether-prices", { method: "PUT", body: {} })).status, 405);
  const response = await call("/api/soul-ether-prices");
  assert.deepEqual((await response.json()).prices, [18, 18, 18, 70]);
  assert.equal(response.headers.get("cache-control"), "public, max-age=30, must-revalidate");
  const head = await call("/api/soul-ether-prices", { method: "HEAD" });
  assert.equal(head.status, 200); assert.equal(await head.text(), "");
});

test("에테르 가격 변경은 스페어값과 독립적이며 동시 저장 시 한 요청만 성공한다", async () => {
  const cookie = await login();
  const options = { method: "PUT", cookie, body: { revision: 0, prices: [0, 19.25, 21, 75] } };
  const results = await Promise.all([call("/api/admin/soul-ether-prices", options), call("/api/admin/soul-ether-prices", options)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const document = await (await call("/api/soul-ether-prices")).json();
  assert.deepEqual(document.prices, options.body.prices); assert.equal(document.revision, 1);
  assert.ok(Number.isFinite(Date.parse(document.updatedAt)));
  assert.equal((await (await call("/api/starforce-prices")).json()).revision, 0);
  assert.deepEqual((await (await call("/api/admin/soul-ether-prices", { cookie })).json()).prices, document.prices);
});

test("에테르 가격 저장은 출처·형식·범위·요청 크기를 검증한다", async () => {
  const cookie = await login();
  for (const prices of [[], [1, 2, 3], [1, 2, 3, 4, 5], [-1, 2, 3, 4], [1, null, 3, 4], [1, "2", 3, 4], [1, 2, 3, 1_000_001], {}]) {
    assert.equal((await call("/api/admin/soul-ether-prices", { method: "PUT", cookie, body: { revision: 0, prices } })).status, 400);
  }
  for (const origin of [null, "https://attacker.test"]) {
    assert.equal((await call("/api/admin/soul-ether-prices", { method: "PUT", cookie, origin,
      body: { revision: 0, prices: [1, 2, 3, 4] } })).status, 403);
  }
  assert.equal((await call("/api/admin/soul-ether-prices", { method: "PUT", cookie, headers: { "Content-Type": "text/plain" }, body: {} })).status, 415);
  assert.equal((await call("/api/admin/soul-ether-prices", { method: "PUT", cookie,
    body: { revision: 0, prices: [1, 2, 3, 4], extra: "x".repeat(20_000) } })).status, 413);
  assert.equal((await (await call("/api/soul-ether-prices")).json()).revision, 0);
});

test("어빌리티 명훈 기본값은 검증 후 저장하고 장비 가격 수정 시에도 유지한다", async () => {
  const cookie = await login();
  const endpoint = "/api/admin/starforce-prices";
  assert.equal((await (await call("/api/starforce-prices")).json()).abilityHonorPriceMan, 300);
  const save = (body) => call(endpoint, { method: "PUT", cookie, body });
  for (const abilityHonorPriceMan of [-1, "450", null, Number.MAX_SAFE_INTEGER]) {
    assert.equal((await save({ revision: 0, prices: {}, abilityHonorPriceMan })).status, 400);
  }
  const onlyHonor = { revision: 0, prices: {}, abilityHonorPriceMan: 451.5 };
  assert.equal((await save(onlyHonor)).status, 200);
  assert.equal((await save(onlyHonor)).status, 409);
  assert.equal((await save({ revision: 1, prices: { "giant-fear": 59 } })).status, 200);
  const result = await (await call("/api/starforce-prices")).json();
  assert.equal(result.revision, 2);
  assert.equal(result.abilityHonorPriceMan, 451.5);
  assert.equal(result.prices["giant-fear"], 59);
});

test("환불 기본가는 인증된 관리자가 저장하며 기존 스페어값과 충돌 처리를 유지한다", async () => {
  const publicEndpoint = "/api/starforce-prices";
  const adminEndpoint = "/api/admin/starforce-prices";
  const read = async () => (await call(publicEndpoint)).json();
  assert.deepEqual((await read()).addOptionFlamePrices, { abyssPrice: 6000, strongPrice: 80 });
  const update = { revision: 0, prices: {}, addOptionFlamePrices: { abyssPrice: 6200, strongPrice: 0 } };
  assert.equal((await call(adminEndpoint, { method: "PUT", body: update })).status, 401);
  const cookie = await login();
  const save = (body) => call(adminEndpoint, { method: "PUT", cookie, body });
  for (const addOptionFlamePrices of [
    {}, { abyssPrice: 6000 }, { abyssPrice: -1, strongPrice: 80 },
    { abyssPrice: 6000, strongPrice: "80" }, { abyssPrice: Number.MAX_SAFE_INTEGER, strongPrice: 80 },
  ]) {
    assert.equal((await save({ ...update, addOptionFlamePrices })).status, 400);
  }
  assert.equal((await save(update)).status, 200);
  assert.equal((await save(update)).status, 409);
  assert.equal((await save({ revision: 1, prices: { "giant-fear": 59 } })).status, 200);
  const document = await read();
  assert.deepEqual(document.addOptionFlamePrices, update.addOptionFlamePrices);
  assert.equal(document.prices["giant-fear"], 59);
  assert.equal(document.abilityHonorPriceMan, 300);
  const admin = await call(adminEndpoint, { cookie });
  assert.deepEqual((await admin.json()).addOptionFlamePrices, document.addOptionFlamePrices);
});

test("운영 시세는 직접 입력한 값만 모으고 기존 관리자 세션으로만 조회한다",async()=>{
  // All requests are dispatched inside the local Miniflare fixture.
  const host = "https://starforce.pages.dev";
  const report = "/api/price-reports/report", view = "/api/admin/price-reports";
  const post = (body,cookie="",origin=host) => mf.dispatchFetch(host+report,{
    method:"POST", headers:{"Content-Type":"application/json", Origin:origin, Cookie:cookie},
    body:JSON.stringify(body)
  });
  const get = (date,cookie="") => mf.dispatchFetch(host+view+"?date="+date, {headers:{Cookie:cookie}});
  const body = price => ({tool:"craft",values:[{item:"seedOil",price}]});
  assert.equal((await get("live")).status,401);
  assert.equal((await call(report,{method:"POST",body:body(3)})).status,404);
  assert.equal((await post(body(10),"",base)).status,403);
  assert.equal((await post({...body(10),character:"name"})).status,400);
  assert.equal((await post(body(0))).status,400);
  const saved = await post(body(123456));
  assert.equal(saved.status,200,await saved.clone().text());
  const raw = saved.headers.get("set-cookie");
  assert.match(raw,/Secure; HttpOnly; SameSite=Strict/);
  const browser = raw.split(";")[0];
  assert.equal((await post(body(234567),browser)).status,200);
  assert.equal((await post({tool:"starforce",values:[{item:"dreamy-belt",price:3500000000}]},browser)).status,200);
  const pet = price => ({ tool:"pet",values:[{item:"lunaSweetEokPrice",price},{item:"lunaDreamEokPrice",price:32500000}] });
  assert.equal((await post({tool:"pet",values:[{item:"cashWonPerEok",price:1600}]},browser)).status,400);
  assert.equal((await post(pet(1700000000),browser)).status,200);
  assert.equal((await post(pet(1800000000),browser)).status,200);
  const stored = await db.prepare("SELECT price,hits FROM price_report_samples WHERE tool='pet' AND item='lunaSweetEokPrice'").first();
  assert.deepEqual(stored,{ price:1800000000, hits:2 });
  assert.equal((await get("live",browser)).status,401);
  const admin = await login();
  const res = await get("live",admin);
  assert.equal(res.status,200,await res.clone().text());
  assert.equal(res.headers.get("cache-control"),"no-store");
  const stats = await res.json();
  assert.equal(stats.rows.length,4);
  const sweet = stats.rows.find(r => r.tool==="pet" && r.item==="lunaSweetEokPrice");
  assert.deepEqual([sweet.name,sweet.count,sweet.price,sweet.duplicates],["루나 스윗",1,1800000000,1]);
  const oil = stats.rows.find(row=>row.item==="seedOil");
  assert.deepEqual([oil.price,oil.count,oil.duplicates],[234567,1,1]);
  assert(!JSON.stringify(stats).includes("actor"));
  assert.equal((await get("bad",admin)).status,400);
  const past = Date.now()-5*86400000;
  const day = Math.floor((past+32400000)/86400000);
  await db.batch([
    db.prepare("UPDATE price_report_samples SET time=?,day=?").bind(past,day),
    db.prepare("UPDATE price_report_state SET updated=0,lease=0")
  ]);
  const archived = await (await get(day,admin)).json();
  assert.deepEqual(archived.dates,[day]);
  assert.equal(archived.rows.length,4);
  assert.equal((await (await get("-1",admin)).json()).rows.length,0);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM price_report_samples").first()).n,0);
  // After pruning, both daily diagnostics and the price line use anonymous snapshots.
  const history = (query,cookie=admin) => mf.dispatchFetch(host+view+"?"+query, {headers:{Cookie:cookie}});
  const petHistory=await history("tool=pet&item=lunaSweetEokPrice&days=7&end="+day);
  assert.deepEqual((await petHistory.json()).points,[{day,price:1800000000,count:1}]);
  const query = "tool=craft&item=seedOil&days=7&end="+day;
  assert.equal((await history(query,"")).status,401);
  assert.equal((await history(query,browser)).status,401);
  for (const extra of ["days=99","end=999999","tool=constructor","item=dreamy-belt","item="]) {
    const params = new URLSearchParams(query);
    const [key,value]=extra.split("=");
    params.set(key,value);
    assert.equal((await history(params)).status,400);
  }
  const before = day-6;
  const insert = db.prepare("INSERT INTO price_report_snapshots VALUES(?,?,?)");
  const legacy={tool:"craft",item:"seedOil",world:"미지정",name:"오일",price:240000,count:13};
  await db.batch([before-1,before].map(n=>insert.bind(n,past,JSON.stringify([legacy]))));
  const hist=await history(query);
  assert.equal(hist.status,200,await hist.clone().text());
  assert.equal(hist.headers.get("cache-control"),"no-store");
  assert.deepEqual((await hist.json()).points,[
    {day:before,price:240000,count:13},{day,price:234567,count:1}]);
  assert.deepEqual((await (await get(before,admin)).json()).rows,[legacy]);
  assert.equal(archived.rows.find(r=>r.item==="seedOil").detail.bins[0].count,1);
  assert.equal(oil.today.price,234567);
  assert.equal(archived.rows[0].today,undefined);
  assert.doesNotMatch(JSON.stringify(archived),/actor|secret/);

  // More than one aggregate page. A live request that refreshes the
  // snapshot must include the last page exactly once in both views.
  const current = Date.now();
  const today = Math.floor((current+32400000)/86400000);
  await db.batch([
    db.prepare(`WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<4001)
      INSERT INTO price_report_samples SELECT ?, 'pet', 'wonderBlackEokPrice',
        'test-' || i, ?, 1700000000, 1 FROM ids`).bind(today,current),
    db.prepare("UPDATE price_report_state SET updated=0,lease=0"),
  ]);
  for (const period of ["live","-1"]) {
    const {rows} = await (await get(period,admin)).json();
    assert.equal(rows.length,1);
    assert.deepEqual([rows[0].item,rows[0].count,rows[0].duplicates],["wonderBlackEokPrice",4001,0]);
  }

});

test("계산기 설정은 관리자만 수정하고 동시 변경은 거부하며 공개 조회는 분리한다", async () => {
  const url = "/api/admin/calculator-settings?section=recipes";
  const pub = "/api/calculator-settings?section=recipes";
  const value = { name: "테스트 비약", group: "비약", skill: "연금술 10", yield: 3, fatigue: 5, success: 100,
    book: "none", scissors: false, materials: [{ name: "시험 재료", amount: 2, price: null }] };
  assert.equal((await call(url)).status, 401);
  assert.equal((await call(pub, { method: "POST" })).status, 405);
  const before = await (await call("/api/starforce-prices")).json();
  const first = await Promise.all([call(pub), call("/api/calculator-settings?section=ability")]);
  for (const response of first) {
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).entries, {});
  }
  const cookie = await login();
  const options = { cookie, method: "POST", body: { revision: 0, id: "", value } };
  assert.equal((await call(url, { ...options, origin: "https://other.example" })).status, 403);
  const responses = await Promise.all([call(url, options), call(url, options)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const result = await (await call(pub)).json();
  assert.equal(Object.values(result.entries)[0].name, value.name);
  assert.equal(result.revision, 1);
  const ability = "/api/admin/calculator-settings?section=ability";
  const { originalJob } = await import("../src/shared/job-defaults.js");
  const job = originalJob("비숍");
  job.boss[0].minimum = 16;
  assert.equal((await call(ability, { ...options, body: { id: "비숍", value: job, revision: 0 } })).status, 200);
  assert.deepEqual((await (await call("/api/calculator-settings?section=ability")).json()).entries, { "비숍": job });
  const sql = await readFile(new URL("../migrations/starforce-prices/0003_calculator_settings.sql", import.meta.url), "utf8");
  await db.batch(sql.split(";").map(s => s.trim()).filter(Boolean).map(q => db.prepare(q)));
  assert.deepEqual(await (await call(pub)).json(), result);
  assert.deepEqual(await (await call("/api/starforce-prices")).json(), before);
});
