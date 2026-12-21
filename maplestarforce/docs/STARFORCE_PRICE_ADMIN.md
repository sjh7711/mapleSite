# 스타포스 공통 스페어값 관리

- 관리 화면: `/admin/starforce-prices/`
- 로그인: `/admin/login/`
- 공개 기본 가격: `GET /api/starforce-prices`
- 운영과 프리뷰의 `STARFORCE_CONFIG`는 같은 D1 데이터베이스를 사용한다.
- 직접 입력한 개인 가격과 공유 링크에 저장된 가격은 공통 기본 가격 갱신으로 덮어쓰지 않는다.

## 빌드와 배포

1. D1에 `migrations/starforce-prices/0001_initial.sql`을 적용한다. 이미 적용한 DB는 재초기화하지 않는다.
2. 32바이트 이상의 암호학적 난수로 관리자 비밀번호를 생성한다. 사용자가 고른 짧은 비밀번호를 그대로 쓰지 않는다. 서버는 이 난수 비밀번호의 SHA-256 해시를 검증한다.
3. `STARFORCE_ADMIN_PASSWORD_HASH`를 **운영과 프리뷰 각각** Pages 암호화 Secret으로 등록한다. 비밀번호 원문·해시는 저장소, 로그, 명령행 인수에 넣지 않는다. `wrangler pages secret bulk <보호된 JSON 파일> --project-name starforce --env production`과 `--env preview`를 사용한다.
4. `npm run build:production` 또는 `npm run build:preview`를 **먼저** 실행하고 Pages를 배포한다. 빌드가 관리자 HTML을 `functions/_generated/starforce-admin-page.ts`로 옮기고 정적 배포 디렉터리에서 제거한다. 생성 파일은 버전 관리하지 않는다.

로컬 검증에는 `.dev.vars`의 `STARFORCE_ADMIN_PASSWORD_HASH`와 로컬 D1을 사용한다. 바인딩 타입을 갱신할 때는 로컬 Secret 이름도 설정한 상태에서 `wrangler types functions/starforce-admin-env.d.ts --include-runtime false --strict-vars false`를 실행한다.

## 접근과 갱신

관리 화면과 저장 API는 모두 서버 세션을 확인한다. 쿠키는 Secure, HttpOnly, SameSite=Strict이며 4시간 후 만료된다. 로그인은 IP별 15분에 10회까지 허용하고, 쓰기 요청은 같은 출처인지 검사한다. 동시에 여러 창에서 저장하면 이전 버전의 저장은 거절한다.

비밀번호 Secret을 교체하면 기존 세션도 무효화된다. 운영과 프리뷰에 새 해시를 각각 등록하고 재배포한다.

계산기는 처음 열 때와 창에 다시 포커스할 때(최대 분당 한 번) 공통 기본 가격을 확인한다. 같은 출처의 관리 화면에서 저장하면 다른 계산기 탭에도 갱신을 알린다. 요청 실패 시 마지막으로 받은 기본 가격을 유지한다. 상점 고정가 두 항목은 수정할 수 없다.

## 소울 에테르 가격

- 관리 메뉴의 **소울 에테르 가격** → `/admin/soul-ether-prices/`에서 1~4단계 가격을 억 메소 단위로 저장한다. 기존 관리자 로그인과 동시 수정 방지를 사용한다.
- 저장은 운영·프리뷰 공통 기본 가격에 적용한다. 소울 계산기의 직접 입력값과 공유 링크의 가격은 보존하며, **가격 초기화**는 최신 공통 기본 가격을 사용한다. 기존 저장본은 종전 기본 가격과 다른 값을 개인 가격으로 취급한다.
- 공개 조회는 `GET /api/soul-ether-prices`, 인증된 조회·저장은 `GET/PUT /api/admin/soul-ether-prices`다.
- 배포 전 `migrations/starforce-prices/0002_soul_ether_prices.sql`을 공통 설정 D1에 한 번 적용한다. 기존 스페어값·세션 테이블은 변경하지 않는다. 빌드 시 새 관리자 HTML도 서버 전용 모듈로 옮겨 정적 자산에서 제거한다.

## 어빌리티 기본값과 제작 레시피

- 기존 관리 화면에서 `#ability` 또는 `#recipes` 탭을 선택한다. VM은 기존 VM 관리자 로그인과 시세 서비스 SQLite를 사용한다. 운영 및 Pages 프리뷰는 기존 Pages 세션과 STARFORCE_CONFIG를 사용한다. VM에서 저장한 내용은 운영으로 자동 이전되지 않는다.
- 직업을 선택하면 일반 보스용, 고급 보스용, 사냥용을 각각 수정할 수 있다. 옵션과 목표 수치는 해당 등급에서 가능한 조합만 저장한다. 기본값 복원 후 저장하면 해당 직업의 변경 기록만 설정에서 제외한다. 개인 목표와 공유 결과는 유지되며 이후 프리셋을 적용할 때 새 기본값을 사용한다.
- 기본 제작 품목은 복사해 새 품목으로 등록할 수 있다. 새 품목은 수정과 삭제가 가능하다. 1회 기준 생산량, 피로도, 성공률, 가위 비용, 레시피 사용 방식과 재료별 수량을 입력한다. 기존 재료의 시세 키는 재사용하고 새 재료의 상점가를 비워 두면 사용자 시세를 입력받는다. 새 품목을 추가해도 시세 통계의 수집 대상은 자동으로 늘어나지 않는다.
- 계산기는 페이지를 열 때와 같은 브라우저에서 관리자가 저장할 때 설정을 읽는다. 편집 중인 추가 품목은 새로고침 시 갱신한다. 네트워크 오류 시 이전 설정 또는 내장값을 사용한다.
- Pages에서 처음 설정 조회 시 기존 STARFORCE_CONFIG에 설정 테이블과 누락된 두 항목을 자동 생성한다. 수동 적용 시 `migrations/starforce-prices/0003_calculator_settings.sql`을 사용한다. 이 파일은 기존 설정을 보존하며 여러 번 실행할 수 있다. 로컬 VM은 미리보기 빌드와 정적 릴리스 교체 후 `starforce-prices-local.service` 재시작 시 같은 SQL을 로컬 DB에 적용한다.
- 공개 읽기 경로는 Pages에서 `/api/calculator-settings`, VM에서 `/starforce/api/price-reports/calculator-settings`이다. 관리자 읽기·저장 경로는 Pages에서 `/api/admin/calculator-settings`, VM에서 `/starforce/admin/price-reports/calculator-settings`이다. 쿼리 `section`은 `ability` 또는 `recipes`이며 POST 본문은 `revision`, `id`, `value`로 구성한다. 새 레시피는 빈 ID로 요청한다. 수정 충돌 시 409를 반환한다.

## 시세 통계 상세 조회

- 관리자 로그인 후 `/admin/price-reports/`에서 품목 행을 선택한다. 그래프는 선택한 집계일을 끝으로 7일, 30일, 90일 또는 365일 동안의 한국 시각 기준 일별 중앙값과 유효 표본 수를 표시한다. 기록이 없는 날은 연결하지 않는다.
- 실시간·시간별 저장본의 대표 가격은 72시간 가중 중앙값이다. 그래프의 오늘 값은 0시부터 집계 시점까지의 중앙값이며 진행 중으로 표시된다. 일별 저장본에는 완료된 날짜만 포함된다.
- 관리자 API `/api/admin/price-reports`에 `tool`, `item`, `days`, `end`를 함께 주면 해당 품목의 일별 가격과 유효 건수만 반환한다. end는 기존 일별 조회와 동일한 한국 날짜 번호다.
- 유효 표본의 사분위수 및 가격대별 건수와 이상치의 상·하한별 가격대 및 건수는 식별값 없이 집계한다. 급변 품목은 최근 24시간과 이전 48시간을 나누어 판정한다. 각 분포는 최대 8개 구간이다. 원본 보관 기간은 그대로 96시간이며 기존 일별 저장본은 다시 쓰지 않는다.
- 상세 분포가 없는 이전 저장본에서도 가격 추이와 집계 건수는 확인할 수 있다. 상태별 판정 근거는 화면의 집계 기준과 상태 안내에서 확인한다. 이 화면은 관리자 기본값을 변경하지 않는다.
