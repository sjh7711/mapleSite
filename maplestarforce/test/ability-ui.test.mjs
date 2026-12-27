import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { matchesKoreanInitials } from "../src/shared/searchable-select.js";
import { orderedTextMatcher } from "../src/shared/korean-search.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("어빌리티 계산기는 별도 페이지와 메뉴 진입점을 제공한다", async () => {
  const [vite, html, shell] = await Promise.all([
    read("../vite.config.js"),
    read("../ability/index.html"),
    read("../src/shared/tool-nav.js"),
  ]);

  assert.match(vite, /ability: resolve\(__dirname, "ability\/index\.html"\)/u);
  assert.match(html, /<main\b[^>]*\bdata-calculator="ability"/u);
  assert.match(html, /src="\.\.\/src\/shared\/calculator-entry\.js"/u);
  assert.match(shell, /id: "ability", name: "어빌리티", href: "ability\/"/u);
  assert.match(
    shell,
    /id: "scroll", name: "주문서"[\s\S]*id: "ability", name: "어빌리티"[\s\S]*id: "pet", name: "자석펫"/u,
  );
});

test("어빌리티 화면은 통합 블랙·카오스 방식과 잠금·반값·아랫줄 순서 무관을 지원한다", async () => {
  const [source, core] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../../maple-core/src/ability.js"),
  ]);

  assert.match(source, /\["honor", "advanced"\]\.map\(\(id\)/u);
  assert.match(source, /selectMethod\(id\)/u);
  assert.doesNotMatch(source, /ability-use-optimal|switchButton\("최적 전략"|state\.method\s*=/u);
  assert.match(source, /const toggleRow = chipRow\(halfHonor, useCirculator\)/u);
  assert.match(source, /const targetSwitches = chipRow\(order\)/u);
  assert.doesNotMatch(source, /"고급 재설정 사용"/u);
  assert.match(core, /label: "일반 재설정"/u);
  assert.match(core, /label: "블서큘\(카서큘\)"/u);
  assert.doesNotMatch(source, /서큘레이터 1개 \(억 메소\)/u);
  assert.doesNotMatch(source, /대형 보스 명예의 훈장 가격/u);
  assert.match(source, /"잠금"/u);
  assert.match(source, /switchButton\(\s*"2·3번째 줄 순서 무관",\s*state\.swapLower && !orderFixed,/u);
  assert.match(source, /switchButton\(\s*"어빌 반값 선데이",\s*state\.halfHonor,/u);
  assert.doesNotMatch(source, /field\("어빌리티 등급"/u);
  assert.doesNotMatch(source, /calculateAbilityExpected|calculateAbilityAttemptsForChance/u);
  assert.match(source, /result\.append\(optimalResultCard\(progress\)\)/u);
  assert.match(source, /\.\.\.saved, method: defaults\.method, useAdvanced/u);
  assert.match(source, /method: "optimal"/u);
});

test("최적 전략은 보유량 설정을 유지하고 추천 단계의 무제한 서큘 필요량을 표시한다", async () => {
  const [source, worker, core, css] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/workers/ability-optimal.worker.js"),
    read("../../maple-core/src/ability.js"),
    read("../src/calculator.css"),
  ]);

  assert.match(core, /label: "최적 전략"/u);
  assert.match(core, /export function calculateAbilityOptimalStrategy/u);
  assert.match(worker, /calculateAbilityOptimalStrategy/u);
  assert.match(source, /new Worker\(/u);
  assert.match(source, /최적 전략을 계산하는 중/u);
  assert.match(core, /6개 이하의 순열/u);
  assert.match(core, /const STRATEGY_EXPECTED_CACHE = new Map/u);
  assert.match(core, /honor → value-only → honor/u);
  assert.match(source, /switchButton\("서큘레이터 사용", state\.useCirculator/u);
  assert.doesNotMatch(source, /"미서큘 허용"|"블서큘 허용"|"카서큘 허용"|"심서큘 허용"|ability-strategy-stock/u);
  assert.match(source, /field\("명훈 가격 \(만 메소\)"[\s\S]*field\("서큘 보유량"[\s\S]*field\("심서큘 가격 \(만 메소\)"/u);
  assert.doesNotMatch(source, /"심서큘 보유량"|"심서큘 제한 가정"|"심서큘 무제한 가정"|"무제한 기준"/u);
  assert.match(css, /\.ability-strategy-prices \{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/u);
  assert.match(source, /unlimitedCirculators: unlimitedAbyss/u);
  assert.match(source, /compareAcquisition: unlimitedAbyss/u);
  assert.match(source, /includePractical: !unlimitedAbyss/u);
  assert.doesNotMatch(source, /ability-route-chance-range|includeRouteComparison/u);
  assert.doesNotMatch(worker, /calculateAbilityRouteReach/u);
  assert.doesNotMatch(worker, /unlimitedCirculators: true|unlimitedCirculatorUses/u);
  assert.match(source, /평균 서큘 필요량 \(무제한\)/u);
  assert.match(source, /onCirculatorEstimate:/u);
  assert.match(source, /result\.expectedCirculators\.abyss/u);
  assert.doesNotMatch(source, /result\.expectedCirculators\.chaos|평균 서큘레이터 사용량/u);
  assert.match(source, /metric\("평균 심서큘 사용량", [^\n]+\n\s*metric\("심서큘 구매 비용", formatMeso\(result\.expectedAbyssMeso\)\)/u);
  assert.match(source, /metric\("명성치 구매 비용", [^\n]+\n\s*\.\.\.usage,\s*\];\s*if \(state\.useAdvanced\) metrics\.push\(metric\("재설정 메소"/u);
  assert.doesNotMatch(source, /평균 고급 재설정|심서큘 가치 합계/u);
  assert.match(source, /잠근 줄의 수치도 바뀔 수 있습니다/u);
  assert.doesNotMatch(source, /서큘레이터를 사용하지 않습니다/u);
  assert.match(source, /recommendedAbilityStrategy\(detailedResult, state\.useAdvanced\)/u);
  assert.match(worker, /recommendedAbilityStrategy\(/u);
  assert.match(worker, /calculateAbilityStrategyReach\(strategy, options\)/u);
  assert.match(source, /optimalReachChanceControl\(detailedResult\.goalReach, result\.expectedTotalMeso\)/u);
  assert.match(source, /allowMiracle: false,[\s\S]*?allowChaos: useCirculator && !state\.useAdvanced && !finishing,[\s\S]*?allowAbyss: unlimitedAbyss/u);
  assert.match(source, /추천 전략 평균 비용/u);
  assert.match(source, /추천 진행 순서/u);
  assert.doesNotMatch(source, /"진행 순서"/u);
  assert.doesNotMatch(source, /자동 잠금|ability-lock-strategy/u);
  assert.match(source, /item\.append\(label, type, minimum, lock\)/u);
  assert.match(source, /locked: Boolean\(type\) && Boolean\(target\?\.locked\)/u);
  assert.match(source, /const useCirculator = state\.useCirculator;/u);
  assert.match(source, /"ability-use-circulator" \}/u);
  assert.match(source, /if \(result\.complete\) \{\s+section\.append\(resultHero\(satisfied \? "진행 완료" : "목표 달성"/u);
  assert.match(css, /\.page--ability \.ability-strategy-options/u);
  assert.match(css, /\.page--ability \.ability-lock-board__skip/u);
  assert.doesNotMatch(source, /상세 진행 방법|ability-strategy-details/u);
});

test("어빌리티와 잠재능력 검색은 공백을 무시하고 입력 순서와 글자 수를 지킨다", () => {
  assert.ok(orderedTextMatcher("나로")("나이트로드"));
  assert.ok(orderedTextMatcher("크 확")("크리티컬 확률 증가"));
  assert.ok(orderedTextMatcher("보공데")("보스 몬스터 공격 시 데미지%"));
  assert.ok(orderedTextMatcher("ｓr")("STR%"));
  assert.ok(orderedTextMatcher("  ")("공격력%"));
  assert.ok(!orderedTextMatcher("데보")("보스 몬스터 공격 시 데미지%"));
  assert.ok(!orderedTextMatcher("공공")("공격력%"));
});

test("직업 초성 검색과 수량 없이 서큘레이터 사용을 마치는 안내", async () => {
  assert.ok(matchesKoreanInitials("나이트로드", "ㄴㅇㅌㄹㄷ"));
  assert.ok(matchesKoreanInitials("나이트로드", "ᄅᄃ"));
  assert.ok(matchesKoreanInitials("나이트로드", "ㄴㄹ"));
  assert.ok(matchesKoreanInitials("데몬 어벤져", "ㄷㅁ ㅇㅂㅈ"));
  assert.ok(matchesKoreanInitials("레테", "ㄹㅌ"));
  assert.ok(matchesKoreanInitials("레테", "ㄾ"));
  assert.ok(matchesKoreanInitials("레테", "\u11b4"));
  assert.ok(matchesKoreanInitials("메르세데스", "ㅁㄽㄷㅅ"));
  assert.ok(!matchesKoreanInitials("렌", "ㄾ"));
  assert.ok(!matchesKoreanInitials("나이트워커", "ㄴㅇㅌㄹ"));
  assert.ok(!matchesKoreanInitials("나이트로드", "로드"));
  assert.match(await read("../src/pages/ability.js"), /ariaLabel: "직업 선택"[\s\S]*?matchInitials: true/u);
  const guide = await read("../src/shared/ability-practical-guide.js");
  assert.doesNotMatch(guide, /field\("남은 카서큘"|개를 모두 사용했어요/u);
  assert.match(guide, /stage\.exhaust = \(\) => move\(toFinish\(structuredClone\(f\), pair\)\)/u);
  const board = await read("../src/shared/ability-lock-board.js");
  assert.match(board, /stageAction\("서큘레이터 모두 사용"/u);
  assert.match(board, /stageAction\("그대로 넘어가기"/u);
  assert.doesNotMatch(board, /현재 수치로 만족|상세 진행 방법|ability-satisfaction/u);
});

test("어빌리티 목표 선택지는 지정한 인기 순서를 적용한다", async () => {
  const [source, data] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/data/ability-job-usage.js"),
  ]);
  assert.match(source, /ABILITY_JOB_PRESETS/u);
  assert.match(
    source,
    /"boss-damage",\s*"cooldown-skip",\s*"passive-level",\s*"buff-duration",\s*"item-drop",\s*"meso-drop"/u,
  );
  assert.match(
    source,
    /"abnormal-damage",\s*"boss-damage",\s*"passive-level",\s*"buff-duration",\s*"critical",\s*"cooldown-skip",\s*"attack",\s*"magic",\s*"item-drop",\s*"meso-drop"/u,
  );
  assert.match(source, /const bossMode = state\.useAdvanced \? "boss-legendary" : "boss"/u);
  assert.match(source, /\[\[bossMode, "보스용 적용"\], \["hunt", "사냥용 적용"\]\]/u);
  assert.doesNotMatch(source, /보스용\s*[12]\s+적용/u);
  assert.match(source, /applyJobPreset/u);
  assert.match(source, /sortedTargetOptions/u);
  assert.match(data, /"jobCount": 48/u);
  assert.match(data, /"나이트로드"/u);
  assert.match(data, /"비숍"/u);
});

test("어빌리티의 모든 드롭다운은 검색형이며 목록 높이를 충분히 확보한다", async () => {
  const [source, component, css] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/shared/searchable-select.js"),
    read("../src/style.css"),
  ]);
  assert.match(source, /searchableSelect/u);
  assert.doesNotMatch(source, /nativeSelect\(/u);
  assert.match(component, /aria-autocomplete", "list"/u);
  assert.match(component, /if \(matches\.length === 1\)/u);
  assert.match(css, /\.search-select__options\s*\{[^}]*max-height:\s*min\(380px, 52dvh\);/su);
});

test("일반 목표는 수치로 등급을 판별하고 고급 아랫줄은 레전드리 수치도 제공한다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.match(source, /function inferTargetGrade/u);
  assert.match(source, /function targetValueOptions/u);
  assert.match(source, /group: group\.label/u);
  assert.match(source, /groupTone: group\.tone/u);
  assert.match(source, /function targetValuesFor/u);
  assert.match(source, /\.sort\(\(left, right\) => right - left\)\.forEach/u);
  assert.match(source, /targetValueOptions\(target\.type, line, values, optionInfo\)/u);
  assert.doesNotMatch(source, /gradeOptions/u);
  assert.match(source, /state\.useAdvanced && line > 0/u);
  assert.match(source, /return honorTargetGrade\(type, line, minimum, fallback\)/u);
});

test("어빌리티 목표 수치는 드롭다운 안에서 등급별 머리글로 구분한다", async () => {
  const [source, component, css] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/shared/searchable-select.js"),
    read("../src/style.css"),
  ]);
  assert.match(component, /search-select__group/u);
  assert.match(component, /heading\.dataset\.tone = option\.groupTone/u);
  assert.match(source, /ABILITY_GRADES\[grade\]\?\.label/u);
  assert.match(css, /search-select__group\[data-tone="legendary"\][^{]*\{[^}]*#62d98b/su);
  assert.match(css, /search-select__group\[data-tone="unique"\][^{]*\{[^}]*#f6cc62/su);
  assert.match(css, /search-select__group\[data-tone="epic"\][^{]*\{[^}]*#c99cff/su);
  assert.match(css, /search-select__option\[data-tone="legendary"\]:hover[^{]*\{[^}]*rgba\(98, 217, 139/su);
  assert.match(css, /search-select__option\[data-tone="unique"\]:hover[^{]*\{[^}]*rgba\(246, 204, 98/su);
  assert.match(css, /search-select__option\[data-tone="epic"\]:hover[^{]*\{[^}]*rgba\(201, 156, 255/su);
});

test("잠금 전에도 고급 모드를 복원하고 과거 레전드리 아랫줄 저장값을 복구한다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.match(source, /saved\.targets\.slice\(1, 3\)\.some\(t => t\?\.type && t\.grade === "legendary"\)/u);
  assert.match(source, /saved\?\.useAdvanced === true \|\| \["advanced", "abyss"\]\.includes\(saved\?\.method\)\s*\|\| \(!isSharedResult\(\) && legendaryLower\)/u);
  assert.match(source, /state\.useAdvanced = resetFamily === "advanced";\s*state\.useCirculator = circulatorUse\[resetFamily\];\s*normalizeMethodTargets\(\);/u);
});

test("고급 재설정의 서큘레이터는 처음과 초기화 시 켜고 일반과 별도로 기억한다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.match(source, /DEFAULT_CIRCULATOR_USE = \{ honor: false, advanced: true \}/u);
  assert.match(source, /circulatorUse\[probabilityMethod\(\)\] = value\.useCirculator/u);
  assert.match(source, /state\.useCirculator = DEFAULT_CIRCULATOR_USE\[family\]/u);
  assert.match(source, /typeof saved\.useCirculator === "boolean" \? saved\.useCirculator/u);
});

test("목표 초기화는 세 줄을 모두 선택 안 함으로 되돌린다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.match(source, /targets:\s*\[\s*\{ type: "", minimum: 0, grade: "legendary"/u);
  assert.match(source, /function resetTargets\(\)\s*\{[^}]*state\.targets = structuredClone\(defaults\.targets\)/u);
});

test("목표 옵션 해제 버튼은 목록을 열지 않고 해당 줄을 선택 안 함으로 바꾼다", async () => {
  const [source, component, css] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/shared/searchable-select.js"),
    read("../src/style.css"),
  ]);
  assert.match(source, /clearable: true/u);
  assert.match(component, /clear\.addEventListener\("pointerdown"[\s\S]*event\.stopPropagation\(\)/u);
  assert.match(component, /clear\.addEventListener\("click"[\s\S]*setOpen\(false\)[\s\S]*onChange\(""\)/u);
  assert.match(css, /\.search-select__clear\s*\{[^}]*opacity:\s*0\.32;/su);
  assert.match(css, /\.search-select__clear:hover[^{]*\{[^}]*opacity:\s*0\.95;/su);
  assert.match(css, /input\[type="search"\]::-webkit-search-cancel-button\s*\{[^}]*appearance:\s*none;/su);
});

test("계산 결과에는 입력 영역과 중복되는 줄별 목표 옵션을 다시 표시하지 않는다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.doesNotMatch(source, /function targetLabel/u);
  assert.doesNotMatch(source, /section\.append\(resultLine\(LINE_NAMES\[line\]/u);
});

test("목표 도달 확률의 평균으로 보기는 최적 전략의 평균 비용을 표시한다", async () => {
  const [source, component] = await Promise.all([
    read("../src/pages/ability.js"),
    read("../src/shared/reach-control.js"),
  ]);
  assert.match(source, /createReachChanceControl\(\{/u);
  assert.match(component, /"평균으로 보기"/u);
  assert.match(component, /modeStatus\.hidden = !averageMode/u);
  assert.match(component, /reset\.hidden = averageMode/u);
  assert.match(source, /targetChanceAverage: true/u);
  assert.match(source, /reach\.averageChance \* 100/u);
  assert.match(source, /average: formatMeso\(expectedCost\)/u);
  assert.match(source, /abilityRouteCostForChance\(reach, value \/ 100\)/u);
  assert.match(source, /metric\("명성치 구매 비용", formatMeso\(result\.expectedHonorMeso\)\)/u);
  assert.doesNotMatch(source, /명성치 환산 비용/u);
  assert.doesNotMatch(source, /평균 일반 재설정/u);
  assert.match(source, /if \(average\) comparison\.update\(null\);/u);
  assert.match(
    source,
    /averageValue: averageChance/u,
  );
});

test("어빌리티 목표는 모바일에서도 줄 단위로 재배치한다", async () => {
  const css = await read("../src/calculator.css");
  assert.match(css, /\.page--ability \.ability-target-row\s*\{/u);
  assert.match(
    css,
    /\.page--ability \.ability-target-row\s*\{[^}]*grid-template-columns:\s*70px[^;]+;[^}]*gap:\s*6px;/su,
  );
  assert.match(
    css,
    /\.page--ability \.ability-lock\s*\{[^}]*display:\s*inline-flex;[^}]*justify-content:\s*center;[^}]*white-space:\s*nowrap;/su,
  );
  assert.match(
    css,
    /@container ability-inputs \(width < 300px\)[\s\S]*?\.page--ability \.ability-target-row\s*\{[^}]*grid-template-columns:/u,
  );
});

test("어빌리티는 설정 카드 하나에 구분선을 두고 추천 진행 순서 다음에 기댓값을 배치한다", async () => {
  const source = await read("../src/pages/ability.js");
  const css = await read("../src/calculator.css");
  assert.match(source, /controls\.append\(setupCard\(\), targetsCard\(\)\)/u);
  assert.match(source, /grid\.append\(controls, progress, result\)/u);
  assert.doesNotMatch(source, /progress\.childElementCount/u);
  assert.match(css, /\.ability-target-card\s*\{[^}]*border-top: 1px solid/u);
  assert.match(css, /\.calculator-grid--ability\s*\{[^}]*grid-template-columns: minmax\([^)]+\) minmax\([^)]+\) minmax\(/u);
});

test("목표를 선택하지 않으면 계산을 멈추고 두 결과 영역에 안내를 표시한다", async () => {
  const source = await read("../src/pages/ability.js");
  const optimal = source.slice(source.indexOf("function optimalResultCard("));
  assert.match(optimal, /if \(!state\.targets\.some\(target => target\.type\)\) \{\s*stopOptimalStrategyWorker\(\);\s*actual = null;\s*return showStatus\("목표 옵션[^}]+\}[\s\S]*?requestOptimalStrategy\(strategyOptions\)/u);
  assert.match(optimal, /progress\.append\(element\("h2", "", title\)[\s\S]*?section\.append\(element\("div", "result-empty", message\)\)/u);
});

test("태블릿에서 오른쪽 기댓값 아래에 추천 진행 순서를 두고 모바일에서만 한 열로 배치한다", async () => {
  const css = await read("../src/calculator.css");
  const tablet = css.slice(css.indexOf("@media (min-width: 761px) and (max-width: 1040px)"), css.indexOf("@media (max-width: 1040px)"));
  assert.match(tablet, /\.calculator-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) [\d.]+%/u);
  assert.match(tablet, /grid-template-areas:\s*"controls result"\s*"controls progress";\s*grid-template-rows: auto 1fr;/u);
  assert.match(tablet, /\.ability-controls\s*\{\s*grid-area: controls;/u);
  assert.match(tablet, /\.calculator-result\s*\{\s*grid-area: result;\s*position: static;/u);
  assert.match(tablet, /\.ability-progress\s*\{\s*grid-area: progress;/u);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*?\.page--calculator \.calculator-grid\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/u);
  assert.match(css, /\.ability-result-card \.metric-grid\s*\{[^}]*flex-wrap: wrap;/u);
  assert.match(css, /\.ability-result-card \.metric\s*\{[^}]*min-inline-size: max-content;/u);
});

test("평균 명성치는 천 단위 구분자와 중복 단위 없이 표시한다", async () => {
  const source = await read("../src/pages/ability.js");
  assert.match(source, /metric\("평균 명성치", formatHonor\(result\.expectedHonor\)\.replaceAll\(",", ""\)\)/u);
  assert.match(source, /metric\("평균 명성치", "0"\)/u);
});

test("심서큘 사용 시 별도 비교 입력 없이 추천 진행 순서에 남은 비용과 필요량을 표시한다", async () => {
  const [page, board, guide] = await Promise.all([
    read("../src/pages/ability.js"), read("../src/shared/ability-lock-board.js"), read("../src/shared/ability-practical-guide.js"),
  ]);
  assert.doesNotMatch(page + board + guide, /사용 결과 비교|기존 결과 유지|새 결과 적용|시작 기준 평균 비용|새 수치를 비교|ability-abyss-guide/u);
  assert.match(board, /목표 완성까지 남은 평균 비용/u);
  assert.match(board, /예상 심서큘 필요량/u);
});
