# 펫픽 (PetPick) 인수인계 문서

- 최종 갱신: 2026-07-06
- 프로젝트 상태: **설계 완료, 구현 미착수** (코드 0줄 — 이 저장소에는 현재 문서만 있음)

## 1. 프로젝트 한 줄 요약

"반려동물을 위한 무신사" — 반려동물 용품 버티컬 커머스. Phase 1 = 통합 커머스 + 정기구독 + 회원 등급제. 무신사의 검증된 공식(버티컬 → 커뮤니티 → 등급제 → PB → 오프라인)을 펫 시장에 이식하는 것이 사업 전략이며, Phase 2의 "펫 스냅" 커뮤니티(실구매 인증 기반)가 핵심 차별화 예정.

## 2. 문서 맵 (읽는 순서)

| 순서 | 문서 | 내용 |
|---|---|---|
| 1 | Notion 사업제안서 v3 ([링크](https://app.notion.com/p/3939819d2d1780baa36ef345d64eec80)) | 시장 분석·전략·수익 모델·로드맵. 모든 설계 결정의 근거 문서 |
| 2 | [docs/superpowers/specs/2026-07-06-petpick-phase1-design.md](docs/superpowers/specs/2026-07-06-petpick-phase1-design.md) | **시스템 설계서** — 아키텍처·DB 스키마·API·핵심 정책 로직·마일스톤 |
| 3 | [docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md](docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md) | **화면설계서** — 사용자 22화면 + 어드민 14화면, 디자인 시스템 적용 규칙 |
| 4 | [docs/DESIGN.md](docs/DESIGN.md) | **디자인 시스템** — 29CM 기반 에디토리얼 모노크롬 (토큰·컴포넌트·톤앤매너) |

## 3. 확정된 핵심 의사결정 (변경 시 반드시 근거 재검토)

| 결정 | 내용 | 근거 |
|---|---|---|
| 범위 | Phase 1만 (커머스+구독+등급제). 펫 스냅은 설계상 확장 포인트만 확보 | 실행 가능성 우선. 리뷰의 실구매 인증(order_item unique)이 펫 스냅 토대 |
| 아키텍처 | Next.js 단일 앱 + Route Handlers + 초소형 Cron Worker 1개 | 출시 속도 우선. services/ 레이어 분리로 추후 백엔드 분리 대비 |
| 인프라 | Cloudflare Workers + D1 + KV + R2 | 비용 최소화. D1 한계(10GB, 트랜잭션)와 PostgreSQL 이관 경로 설계서에 명시 |
| ORM | Drizzle | D1 지원 최고 + 스키마 방언 전환으로 이관 리스크 흡수 |
| 스타일 | SCSS + BEM, 모듈 CSS 미사용 | 발주자 확정 사항 |
| 디자인 | 29CM 모노크롬 시스템 (docs/DESIGN.md) | 발주자 제공. Pretendard Variable, #000/#fff, radius 0/2/4, 이모지 금지 |
| 인증 | 자체 세션(httpOnly 쿠키+KV) + 카카오 OAuth 직접 구현. Auth.js 미사용 | Auth.js×OpenNext 엣지 호환 리스크 회피, 등급 변경 즉시 반영 |
| 결제 | 토스페이먼츠 — 위젯(일반) + 빌링키(구독) | 사업자등록 전 테스트 키로 개발 |
| 판매 구조 | 운영자(어드민) 대행 등록. 셀러센터 없음 | Phase 1 개발량 최소화. 확장 경로는 설계서 10장 |
| 배송 구조 | **브랜드 직배송 — 주문을 브랜드 단위 shipment로 분리** | 제안서 9장 물류 전략. 배송비도 브랜드별 정책 |
| 비회원 구매 | 미지원 | 등급제·구독 락인 전략과 일치 |
| 알림 | 알림톡+이메일 추상화 레이어. 알림톡은 사업자등록 후 활성화(이메일 폴백) | 국내 커머스 도달률 필수 요건 |
| 등급 | 직전 3개월 구매확정 롤링, 구독 주문 1.5배 가산, 강등 1개월 유예, 매월 1일 재산정 | 제안서 6-3 + PO 관점 보완. 수치는 어드민 설정값 |
| 구독 | 첫 회 즉시 결제, 실패 시 D+1/D+3 재시도 후 일시정지, 부분 품절은 제외 결제 | 설계서 6-4 |

## 4. 마일스톤과 현재 위치

```
[완료] 사업제안서 v3 → 시스템 설계서 → 화면설계서 → 프로젝트 스캐폴딩 → ★ 지금 여기
[다음] M1 구현 계획서 작성 → M1 커머스 코어 → M2 구독 → M3 혜택 → M4 운영 완성
```

**스캐폴딩 완료 내역** (`npm run build` / `npm run lint` / `tsc --noEmit` 전부 통과 확인):
- Next.js 16 (App Router) + TypeScript + Turbopack, `src/app/(shop)`·`src/app/admin`·`src/app/api/v1` 라우트 골격 + 자리표시자 페이지(홈·어드민 대시보드·헬스체크 API)
- SCSS(BEM) 토큰 시스템: `src/styles/abstracts`(변수·믹스인, docs/DESIGN.md 값 이식) / `base`(reset·global) / `components`·`pages`. 모듈 CSS 미사용, Pretendard Variable 폰트 연결
- Drizzle 설정(`drizzle.config.ts`) + 스키마 단일 소스 자리(`src/db/schema.ts`, 아직 테이블 없음 — M1에서 채움)
- Cloudflare 배포 설정: `wrangler.jsonc`(D1·KV·R2 바인딩 자리, id는 플레이스홀더) + `open-next.config.ts` + `next.config.ts`의 `initOpenNextCloudflareForDev` dev 전용 가드
- 초소형 Cron Worker 골격(`workers/cron/`) — 4개 크론 트리거(UTC 기준) 자리표시자, 별도 tsconfig로 워커 전역 타입 분리

**알려진 환경 이슈 (workerd on Windows)**: 이 개발 환경(샌드박스 Bash/Windows)에서 `next dev` 실행 시 `initOpenNextCloudflareForDev()`가 로컬 D1/KV/R2 에뮬레이션을 위해 Miniflare(workerd)를 띄우는데, 네이티브 워커 바이너리가 `0xc0000005 access violation`으로 크래시한다. **Next.js dev 서버 자체와 바인딩을 쓰지 않는 라우트는 정상 동작**하지만(200 응답 확인함), D1/KV에 실제로 접근하는 코드는 로컬에서 이 크래시 때문에 막힐 수 있다. M1에서 DB 접근 코드를 짜기 전에 실제 개발 머신에서 재현되는지 먼저 확인할 것 — 재현되면 WSL2에서 `next dev`를 돌리거나 `wrangler dev`를 WSL2/Linux 컨테이너에서 실행하는 우회가 필요하다.

- **M1 커머스 코어**: 회원·펫 프로필·상품·장바구니·주문·일반결제·배송·클레임·어드민 기본 — 이것만으로 오픈 가능
- **M2 구독**: 빌링키·구독 CRUD·Cron 자동결제
- **M3 혜택**: 등급·적립금·쿠폰·리뷰
- **M4 운영**: 정산·교환 고도화·KPI 대시보드

각 마일스톤은 독립 배포 가능해야 함 (설계서 2장).

## 5. 착수 전 준비 체크리스트 (외부 계정·계약)

| 항목 | 상태 | 비고 |
|---|---|---|
| Cloudflare 계정 (Workers 유료 플랜 권장) | 미확인 | D1·KV·R2·Images·Cron 필요 |
| 토스페이먼츠 | 테스트 키로 개발 가능 | 실키·빌링은 사업자등록+계약 필요 |
| 카카오 개발자 앱 (OAuth) | 미확인 | 로그인 리다이렉트 URI 등록 |
| 알림톡 (솔라피/알리고) 발신프로필 | **차단됨 — 사업자등록증 필요** | 그전까지 이메일 폴백 동작 |
| 이메일 발송 (Resend 등) | 미확인 | 도메인 인증(SPF/DKIM) 필요 |
| Sentry | 미확인 | 무료 플랜으로 시작 가능 |
| 통신판매업 신고 | **런칭 전 법정 필수** | 사업자등록 후 |
| 이용약관·개인정보처리방침 | 미작성 | 가입 플로우가 동의 이력 요구 (user_agreements) |
| 도메인·서비스명 | "펫픽"은 가제 | 확정 시 문서 일괄 교체 |

## 6. 오픈 이슈 (설계서 부록 A와 동기화)

1. 등급 기준금액·할인율·적립률 초기값 — 어드민 설정값, 런칭 전 확정
2. 구독 전역 기본 할인율 초기값 (설계서 가안 5%)
3. 배송 추적 자동화(스윗트래커류) — Phase 1은 송장번호+조회 링크만
4. 서비스명 확정 및 일괄 교체
5. 재무 계획(제안서 13장)과 KPI 대시보드 지표 정의 정합성 — 제안서 측 미작성 상태
6. `wrangler.jsonc` / `workers/cron/wrangler.jsonc`의 D1·KV id가 플레이스홀더(`REPLACE_WITH_*`) — `wrangler d1 create petpick-db` · `wrangler kv namespace create SESSION_KV` 실행 후 양쪽 파일에 동일 id로 교체
7. 로컬 workerd 크래시(4장 참고) — 실제 개발 머신에서 재현되는지 확인 필요

## 7. 새 작업자를 위한 컨텍스트 (설계에서 놓치기 쉬운 것)

- **재고는 옵션(product_options) 단위가 유일한 진실.** 차감은 반드시 조건부 원자 UPDATE (`... AND stock >= ?`). D1은 interactive transaction이 없다 — 다중 쓰기는 Drizzle `batch()`.
- **모든 Cron 작업은 멱등**이어야 한다. 구독 배치는 (subscription_id, cycle_no) unique, 웹훅은 event_id unique가 안전장치.
- **주문 시점 스냅샷 원칙**: 상품명·가격·등급 할인율·배송지는 orders/order_items에 복사 저장. 원본 변경이 과거 주문에 영향 주면 안 됨.
- **구매확정(CONFIRMED)이 기준 시점**: 적립금 지급·등급 실적·리뷰 자격 모두 배송완료 7일 후 자동 확정 기준.
- **Cron은 UTC**: KST 04:00 = UTC 19:00 전일. wrangler.toml cron 표현식 주의.
- **금액은 전부 INTEGER(원)**. 부동소수점 금지. 수수료·할인율은 bp(basis point) 정수.
- **디자인 시스템은 금지 목록이 핵심**: 이모지 금지, 8px 이상 radius 금지, 색 뱃지 금지(sale red는 할인 전용), 그림자 금지, `~합니다` 금지. 무신사가 아니라 **29CM 톤**이다.
- 리뷰가 order_item당 1건(unique)인 것은 버그가 아니라 **실구매 인증 정책** — Phase 2 펫 스냅의 신뢰 모델 토대이므로 완화 금지.
- **관리자 계정 승격은 DB 직접 수정**: 가입 후 `wrangler d1 execute petpick-db --local --command "UPDATE users SET role='admin' WHERE email='<이메일>'"` (원격은 `--remote`). 관리자 판정은 세션이 아닌 DB 실시간 확인(`isActiveAdmin`)이므로 즉시 반영된다.

## 8. 다음 단계 (권장 진행)

1. ~~프로젝트 스캐폴딩~~ — 완료 (4장 참고)
2. **M1 구현 계획서 작성** (superpowers writing-plans 워크플로우 — 태스크 단위 분해, TDD)
3. 외부 계정 체크리스트(5장) 병행 진행 — 특히 사업자등록 의존 항목은 리드타임 김
4. Cloudflare 리소스 실제 생성(D1·KV·R2) 및 `wrangler.jsonc` id 교체 (6장 오픈 이슈 6번)

## 9. 세션 이력

- 2026-07-06: Notion 제안서 기반 브레인스토밍 → 요구사항 확정(Q&A) → 시스템 설계서 작성 → PM/PO/개발자 관점 보완(배송 분리·클레임·멱등성·알림톡 등 16건 반영) → 화면설계서·본 문서 작성 → GitHub 원격 연결(`Rafdidas/petpick`, `main` 브랜치) → **프로젝트 스캐폴딩**(Next.js+TS+Turbopack, SCSS/BEM 토큰 이식, Drizzle 설정, Cloudflare/OpenNext 배포 설정, Cron Worker 골격). 빌드·린트·타입체크 통과 확인, 로컬 workerd 크래시는 환경 이슈로 기록. 전 과정 Claude Code 협업.
