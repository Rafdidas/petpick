# 펫픽 Phase 1 설계서

- 작성일: 2026-07-06
- 상태: 확정 (사용자 승인 대기)
- 근거 문서: 펫픽 사업제안서 초안 v3 (Notion)
- 범위: 로드맵 Phase 1 — 통합 커머스 + 정기구독 + 회원 등급제. 펫 스냅(Phase 2)은 확장 포인트만 명시.

---

## 1. 확정된 전제

| 항목 | 결정 |
|---|---|
| 용도 | 실제 개발 착수용 상세 설계 |
| 프론트 | Next.js (App Router) + React + SCSS(BEM, 모듈 CSS 미사용) |
| 백엔드 | Next.js Route Handlers (단일 앱) + 초소형 Cron Worker 1개 |
| 배포 | Cloudflare Workers (`@opennextjs/cloudflare`) |
| DB | Cloudflare D1 (SQLite) + Drizzle ORM — 성장 시 PostgreSQL 이관 전제 |
| 스토리지 | R2 (이미지 원본) + Cloudflare Images (리사이징 서빙) |
| 인증 | 자체 세션 (httpOnly 쿠키 + KV) — 이메일/비밀번호 + 카카오 OAuth 직접 구현 |
| 결제 | 토스페이먼츠 — 결제위젯(일반) + 빌링키(구독 자동결제) |
| 판매 구조 | 운영자 대행 등록 (셀러센터 없음, 어드민에서 브랜드 상품 관리) |
| 배송 구조 | 입점사(브랜드) 직배송 — 주문을 브랜드 단위 배송 건(shipment)으로 분리 |
| 비회원 구매 | 미지원 (회원 전용) |
| 알림 | 카카오 알림톡 + 이메일. 발송 레이어는 M1부터 추상화, 알림톡은 사업자등록 완료 시 활성화(그전까지 이메일 폴백) |

## 2. 마일스톤

각 마일스톤은 독립 배포 가능해야 한다.

| 단계 | 범위 | 오픈 조건 |
|---|---|---|
| **M1 커머스 코어** | 회원(이메일+카카오)·약관동의·펫 프로필·배송지·상품·카테고리·검색·장바구니·주문·토스 일반결제·배송(shipment)·취소/반품(claims)·알림 레이어·어드민(상품/브랜드/주문/회원) | 이 범위만으로 서비스 오픈 가능 |
| **M2 구독** | 빌링키 등록·구독 CRUD(스킵/일시정지/해지)·Cron 자동결제 배치·실패 재시도·구독 알림 | M1 배포 후 |
| **M3 혜택** | 등급제(산정 Cron)·적립금·쿠폰·리뷰(+포토리뷰 보상) | M2와 병행 가능 |
| **M4 운영 완성** | 브랜드 정산·클레임 고도화(교환)·어드민 대시보드 KPI(객단가·교차구매율·구독 유지율)·GA4 이벤트 완비 | 런칭 전후 |

## 3. 시스템 구성

```
[사용자 브라우저]
      │
[Next.js App — Cloudflare Workers (@opennextjs/cloudflare)]
      │  ├─ 화면 (SSR/ISR)
      │  └─ API Route Handlers (/api/v1/*)
      │       └─ services/ (비즈니스 로직, 순수 함수 지향)
      │            └─ db/ (Drizzle)
      │
      ├── D1 (SQLite) — 단일 DB
      ├── KV — 세션 저장(TTL), 캐시(카테고리 트리, 등급 정책)
      ├── R2 — 상품/리뷰 이미지 원본 (presigned URL 업로드)
      └── Cloudflare Images — 썸네일/상세 변환 서빙
      │
[Cron Worker] (같은 D1·KV 바인딩, src/db/schema.ts 공유)
      ├─ UTC 19:00 (KST 04:00) 구독 자동결제 배치
      ├─ UTC 20:00 (KST 05:00) 결제 실패 재시도 (D+1, D+3)
      ├─ UTC 15:00 (KST 00:00) PENDING 주문 만료(30분 경과), 배송완료 7일 경과 자동 구매확정
      └─ 매월 1일 UTC 16:00 (KST 01:00) 등급 재산정
      │
[외부 서비스]
      ├─ 토스페이먼츠: 결제위젯 승인 API + 빌링키 발급/결제 API + 웹훅
      ├─ 카카오: OAuth (로그인)
      ├─ 알림: 알림톡(솔라피 또는 알리고) + 이메일(Resend) — notifications/ 레이어로 추상화
      └─ 모니터링: Sentry (프론트+Workers), 결제/배치 실패는 디스코드 웹훅 즉시 알림
```

### 레이어 규칙

- Route Handler는 파싱·인증·응답만. 비즈니스 로직은 전부 `services/`.
- `services/`는 D1 인스턴스를 인자로 받는 함수 집합 — 추후 백엔드 분리 시 그대로 이전 가능.
- 금액 계산(주문 합계·할인·적립·등급 산정)은 DB 접근 없는 순수 함수로 분리해 단위 테스트 대상 1순위로 삼는다.

### 디렉토리 구조

```
petpick/
├─ src/
│  ├─ app/                  # Next.js App Router (화면 + api/v1 라우트)
│  │  ├─ (shop)/            # 사용자 화면
│  │  ├─ admin/             # 관리자 화면
│  │  └─ api/v1/
│  ├─ components/           # React 컴포넌트
│  ├─ services/             # 비즈니스 로직 (auth, product, order, payment,
│  │                        #  subscription, grade, point, coupon, claim,
│  │                        #  shipment, review, settlement, notification)
│  ├─ db/
│  │  ├─ schema.ts          # Drizzle 스키마 (단일 소스)
│  │  └─ migrations/        # drizzle-kit 생성 SQL
│  ├─ lib/                  # 토스/카카오/알림 클라이언트, 유틸
│  └─ styles/               # SCSS: abstracts/(변수·믹스인) base/ components/ pages/
├─ workers/cron/            # Cron Worker (wrangler.toml 별도, ../..의 schema.ts import)
├─ drizzle.config.ts
└─ wrangler.toml
```

## 4. DB 스키마

D1(SQLite) 기준. `id`는 텍스트 ULID, 시각은 `*_at` INTEGER(unix epoch), 금액은 INTEGER(원 단위). 소프트 삭제가 필요한 테이블만 `deleted_at`.

### 4-1. 회원

- **users** — email(unique), password_hash(소셜 전용 가입 시 null), name, phone, kakao_id(unique, nullable), grade_id(FK), role(`user`/`admin`), status(`active`/`dormant`/`withdrawn`), created_at, deleted_at
- **user_agreements** — user_id, type(`tos`/`privacy`/`marketing`), agreed(bool), agreed_at — 가입 시 필수 약관 이력, 마케팅 동의는 알림톡 광고성 발송 근거
- **pets** — user_id, name, species(`dog`/`cat`), breed, birth_date, weight_g, neutered(bool), notes — 큐레이션 필터 근거이자 Phase 2 펫 스냅의 기반 자산
- **addresses** — user_id, recipient, phone, postcode, addr1, addr2, is_default(bool)

세션은 D1이 아닌 **KV**: key=`session:{token}`, value=`{userId, role}`, TTL 30일 슬라이딩.

### 4-2. 상품

- **brands** — name, commission_rate(수수료율 bp), shipping_fee(기본 배송비), free_shipping_threshold(무료배송 기준금액), bank/account/holder(정산 계좌), status
- **categories** — parent_id(자기참조, 대>중 2단), name, slug, sort_order
- **products** — brand_id, category_id, name, slug, price(정가), sale_price(판매가), is_subscribable(bool), subscription_discount_rate(구독 할인율 bp, null이면 전역 기본값), target_species(`dog`/`cat`/`all`), target_age(`puppy`/`adult`/`senior`/`all`), target_weight_min_g/max_g(nullable), description(리치텍스트), **legal_info(JSON — 전자상거래법 상품정보제공고시, 사료는 사료관리법 표시사항 포함)**, status(`selling`/`soldout`/`hidden`), created_at
- **product_options** — product_id, name(예: "2kg / 연어"), extra_price, **stock**, status — 재고는 옵션 단위가 유일한 진실
- **product_images** — product_id, r2_key, sort_order, is_thumbnail
- **stock_histories** — product_option_id, delta, reason(`order`/`claim_restore`/`admin_adjust`), ref_id, created_at

### 4-3. 장바구니·주문·배송

- **carts** — user_id(unique) / **cart_items** — cart_id, product_option_id, quantity, is_subscription(bool, 구독으로 담기)
- **orders** — user_id, order_no(unique, 사람이 읽는 형식 `PP-YYMMDD-XXXXXX`), status(아래 상태 머신), item_total, discount_total(등급할인), coupon_discount, point_used, shipping_fee_total, final_amount, **grade_snapshot(주문 시점 등급·할인율)**, address_snapshot(JSON), ordered_at, paid_at, confirmed_at
- **order_items** — order_id, shipment_id(FK), product_option_id, **product_name/option_name/unit_price 스냅샷**, quantity, status(`normal`/`cancelled`/`return_requested`/`returned`/`exchanged`), subscription_id(nullable — 구독 발생 주문 표시)
- **shipments** — order_id, brand_id, status(`preparing`/`shipped`/`delivered`), shipping_fee(브랜드 정책으로 계산된 값), carrier, tracking_no, shipped_at, delivered_at — **주문 생성 시 브랜드 단위로 자동 분리**
- **payments** — order_id, toss_payment_key(unique), method, amount, status(`ready`/`approved`/`cancelled`/`partial_cancelled`), approved_at, raw(JSON 응답 보관)
- **claims** — order_id, order_item_id(nullable — 전체/부분), type(`cancel`/`return`/`exchange`), reason_code, reason_text, liability(`customer`/`seller`), status(`requested`/`approved`/`collecting`/`completed`/`rejected`), refund_amount, refund_point, refund_calc(JSON — 계산 근거 스냅샷), requested_at, completed_at

### 4-4. 구독

- **billing_keys** — user_id, toss_billing_key, card_company, card_masked, status, created_at
- **subscriptions** — user_id, billing_key_id, address_id, status(`active`/`paused`/`cancelled`), interval_weeks(2/4/6/8), next_billing_date, paused_until(nullable), fail_count, created_at, cancelled_at
- **subscription_items** — subscription_id, product_option_id, quantity — 여러 상품 묶음 구독 가능
- **subscription_cycles** — subscription_id, cycle_no, **(subscription_id, cycle_no) unique — 배치 재실행 멱등성**, status(`success`/`failed`/`skipped`), order_id(성공 시 FK), fail_reason, attempted_at, retry_count

### 4-5. 등급·혜택

- **grades** — name(브론즈/실버/골드/다이아 — 네이밍 추후 일괄 교체), min_amount(3개월 기준금액), discount_rate(bp), point_rate(bp), sort_order — **어드민에서 수정 가능한 정책 데이터**
- **grade_histories** — user_id, grade_id, calc_amount(산정 금액), is_grace(강등 유예 적용 여부), period(YYYY-MM), created_at
- **point_transactions** — user_id, delta(+적립/-사용/-소멸), type(`purchase_reward`/`review_reward`/`use`/`expire`/`refund_restore`/`admin`), ref_id, expires_at(적립 건만, 1년), created_at — 잔액은 원장 합산, 사용·소멸은 선입선출
- **coupons** — name, type(`fixed`/`rate`), value, min_order_amount, starts_at, ends_at, issue_limit / **user_coupons** — coupon_id, user_id, status(`issued`/`used`/`expired`), used_order_id, issued_at

### 4-6. 리뷰·정산·운영

- **reviews** — order_item_id(unique — **구매확정 항목당 1건, 실구매 인증**), user_id, product_id, rating(1–5), content, created_at / **review_images** — r2_key
- **settlements** — brand_id, period(YYYY-MM), gross_sales, commission, refund_deduction, payout_amount, status(`draft`/`confirmed`/`paid`)
- **webhook_events** — provider(`toss`), event_id(unique — 중복 수신 무시), type, payload(JSON), processed(bool), received_at
- **notification_logs** — user_id, channel(`alimtalk`/`email`), template_code, status(`sent`/`failed`/`fallback`), ref, sent_at

### 인덱스 (주요)

products(category_id, status), products(target_species, status), order_items(shipment_id), orders(user_id, status), subscriptions(next_billing_date, status), point_transactions(user_id, expires_at), reviews(product_id)

## 5. API 설계

REST, `/api/v1/*`. 응답 포맷 `{ data }` / `{ error: { code, message } }`. 목록은 커서 페이지네이션(`?cursor=&limit=`). 어드민 라우트는 `role=admin` 미들웨어.

### 사용자 API

| 그룹 | 엔드포인트 |
|---|---|
| auth | `POST /auth/signup` `POST /auth/login` `POST /auth/logout` `GET /auth/kakao` `GET /auth/kakao/callback` |
| me | `GET/PATCH /me` `POST /me/withdraw` · pets CRUD `/me/pets` · addresses CRUD `/me/addresses` · `GET /me/grade`(현재 등급·산정 내역·다음 등급까지 금액) · `GET /me/points` · `GET /me/coupons` |
| products | `GET /products`(category, species, age, sort, price range, q — LIKE 검색) `GET /products/:slug` `GET /categories` `GET /home`(홈 큐레이션 섹션) |
| cart | `GET /cart` `POST /cart/items` `PATCH/DELETE /cart/items/:id` `POST /cart/estimate`(주문서 미리계산: 브랜드별 배송비·등급할인·쿠폰·적립금 적용가) |
| orders | `POST /orders`(PENDING 선생성) `POST /orders/:id/confirm-payment`(토스 승인) `GET /orders` `GET /orders/:id` |
| claims | `POST /orders/:id/claims`(취소/반품/교환 신청) `GET /claims/:id` |
| payments | `POST /payments/webhook`(토스 웹훅 — 서명 검증) |
| subscriptions | `POST /billing-keys`(토스 빌링 인증 후 등록) `POST /subscriptions`(생성 + 첫 회 즉시 결제) `GET /subscriptions` `PATCH /subscriptions/:id`(주기/배송지/카드/상품 변경) `POST /subscriptions/:id/skip` `POST /subscriptions/:id/pause` `POST /subscriptions/:id/cancel` |
| reviews | `POST /order-items/:id/review` `GET /products/:id/reviews` |

### 어드민 API (`/api/v1/admin/*`)

brands · categories · products(+옵션·이미지 presigned URL 발급) · orders(상태 변경, shipment 송장 등록) · claims(승인/거절/환불 실행) · subscriptions(실패 건 조회·수동 재결제) · users(조회·메모·등급 수동 조정) · grades(정책 수정) · coupons(생성·발급) · reviews(신고 처리·숨김) · settlements(월 마감·확정) · dashboard(KPI 조회)

## 6. 핵심 플로우

### 6-1. 주문·결제 (일반)

1. `POST /orders` — 장바구니 검증, 금액 계산(등급할인 → 쿠폰 → 적립금 순 적용), 브랜드별 shipments 생성, 주문 `PENDING` 저장. **이 시점에 재고 차감 없음.**
2. 클라이언트: 토스 결제위젯 호출 (orderId=order_no, amount=final_amount).
3. 성공 리다이렉트 → `POST /orders/:id/confirm-payment` (paymentKey, amount):
   - 서버 금액 대조 (위·변조 검증) — 불일치 시 즉시 거절
   - **재고 원자 차감**: `UPDATE product_options SET stock = stock - ? WHERE id = ? AND stock >= ?` — 영향 행 0이면 토스 취소 API 호출 후 주문 실패 처리
   - 토스 승인 API 호출 → 성공 시 `UPDATE orders SET status='PAID' WHERE id=? AND status='PENDING'` (멱등 — 중복 호출 시 1회만 성공)
   - 적립금 사용 차감(point_transactions), 쿠폰 사용 처리 — Drizzle `batch()`로 일괄 실행
4. 토스 **웹훅**으로 이중 확인 (가상계좌 입금 포함). webhook_events에 event_id unique로 중복 무시.
5. `PENDING` 30분 경과 시 Cron이 만료 처리 (재고 미차감 상태라 복원 불필요).

보상 로직: 3단계 중간 실패 시(예: 승인 성공 후 batch 실패) 웹훅 수신 시점에 주문 상태와 결제 상태를 대조해 자동 정합 — 불일치 건은 디스코드 알림 후 어드민 수동 처리 큐에 노출.

### 6-2. 주문 상태 머신

```
orders:    PENDING → PAID → (shipments 전부 delivered) → DELIVERED → CONFIRMED
                └ EXPIRED / CANCELLED
shipments: PREPARING → SHIPPED → DELIVERED
claims:    REQUESTED → APPROVED → COLLECTING(반품 수거) → COMPLETED / REJECTED
```

- 배송완료 7일 후 Cron 자동 구매확정(`CONFIRMED`) — 적립금 지급·등급 실적·리뷰 자격 기준 시점.
- 취소: `PAID`~`PREPARING`까지 즉시 가능(전체/항목). `SHIPPED` 이후는 반품 절차.

### 6-3. 환불 규칙 (claims)

1. 환불금 = 반품 항목 금액 − 배송비 재계산분 (부분 반품으로 브랜드 무료배송 기준 미달 시 차액 차감) − 고객 귀책 시 왕복 반품비. 판매자 귀책은 전액+배송비 환불.
2. 복원: 사용 적립금 → `refund_restore`로 재적립(원 유효기간 유지), 쿠폰은 **주문 전체 취소 시에만** 복원, 재고는 검수 완료 시 복원(stock_histories 기록).
3. 등급 실적 차감: 환불 확정분은 다음 등급 산정에서 제외.
4. 모든 계산 근거를 `claims.refund_calc` JSON으로 스냅샷 — CS 분쟁 대응.

### 6-4. 정기구독

- **가격**: 구독가 = sale_price × (1 − subscription_discount_rate). 상품별 미지정 시 전역 기본값(초기 5%, 어드민 설정).
- **생성**: 빌링키 등록(토스 빌링 인증) → 구독 생성 → **첫 회 즉시 결제·즉시 주문 생성** → next_billing_date = 오늘 + interval.
- **회차 배치** (Cron, KST 04:00): `next_billing_date <= today AND status='active'` 대상. (subscription_id, cycle_no) unique로 재실행 안전.
  - 결제 시점 품절 상품은 **해당 상품만 제외하고 결제 + 알림**. 전 품목 품절이면 회차 자동 스킵 + 알림.
  - 성공: 주문 자동 생성(order_items.subscription_id 표시), next_billing_date 갱신.
  - 실패: D+1, D+3 재시도. 3회 실패 시 `paused` 전환 + 알림.
- **알림**: 결제 3일 전 예정 안내(알림톡), 결제 성공/실패, 일시정지 전환.
- **변경**: 스킵(1회 건너뛰기, next_billing_date += interval), 주기/상품/배송지/카드 변경(다음 회차부터), 해지 즉시. 구독 상품 가격 인상 시 다음 회차 결제 전 고지 후 적용.

### 6-5. 등급제

- 매월 1일 KST 01:00 재산정 (Cron).
- 산정액 = 직전 3개월 `CONFIRMED` 주문 금액 합 − 환불 확정액. **구독 발생 주문은 1.5배 가산**.
- grades.min_amount 구간으로 등급 결정. **강등 1개월 유예**: 산정 등급 < 현재 등급이면 1회에 한해 현재 등급 유지(grade_histories.is_grace=true), 다음 달에도 미달이면 강등.
- 신규 가입: 최하위 등급 + **웰컴 쿠폰 팩** 자동 발급.
- 등급 혜택: 상품 구매 시 discount_rate 즉시 할인 + 구매확정 시 point_rate 적립. 주문 시점 등급을 orders.grade_snapshot으로 고정.
- 마이페이지에 산정 내역·다음 등급까지 남은 금액 투명 공개.

### 6-6. 적립금

- 구매확정 시 등급별 적립률로 지급, 유효기간 1년. 포토리뷰 작성 시 추가 적립(일반 500 / 포토 1,000 — 어드민 설정값).
- 사용·소멸은 선입선출. 소멸 30일 전 알림. 월 1회 Cron이 만료분 `expire` 처리.

### 6-7. 홈 큐레이션 ("우리 애 맞춤" — 규칙 기반)

1. 대표 펫 프로필(종·연령대·체중)과 products의 target_* 속성 매칭 필터
2. 그 안에서 동일 프로필군(같은 종×연령대)의 최근 30일 구매 상위 상품 정렬
3. 폴백: 펫 프로필 없으면 전체 베스트
- Phase 1은 ML 없음. 이 규칙이 Phase 2 추천의 베이스라인이며, 프로필×구매 데이터 축적 자체가 해자(제안서 4-4).

### 6-8. 알림

`services/notification`이 채널 추상화: `notify(userId, templateCode, params)` → 알림톡 시도 → 실패/미활성 시 이메일 폴백 → notification_logs 기록.

필수 템플릿: 주문 완료 / 배송 출발(송장) / 구독 결제 3일 전 / 구독 결제 성공·실패 / 구독 일시정지 / 클레임 접수·완료 / 적립금 소멸 예정. 광고성 발송은 marketing 동의자만.

## 7. 화면 설계

### 사용자 (`(shop)/`, 약 22화면)

| 영역 | 화면 |
|---|---|
| 홈/탐색 | 홈(맞춤·베스트·브랜드 섹션), 카테고리 목록(필터: 종/연령/가격/정렬), 검색 결과, 상품 상세(옵션 선택·구독가 토글·리뷰·상품정보제공고시) |
| 구매 | 장바구니(브랜드별 그룹핑·배송비 표시), 주문서(배송지·쿠폰·적립금·결제위젯), 주문 완료 |
| 인증 | 로그인, 회원가입(약관 동의), 카카오 콜백 처리 |
| 마이페이지 | 대시보드(등급·적립금 요약), 주문 내역/상세(배송 추적 링크), 클레임 신청/조회, 구독 관리(목록·상세·변경·스킵·해지), 등급 안내(산정 내역), 적립금 내역, 쿠폰함, 펫 프로필 관리, 배송지 관리, 내 리뷰, 회원정보 수정/탈퇴 |

### 관리자 (`admin/`, 약 14화면)

대시보드(매출·주문·구독 현황 + KPI: 객단가/비사료 교차구매율/구독 유지율), 상품 관리(목록·등록/수정·옵션·이미지), 브랜드 관리(수수료·배송정책·계좌), 카테고리 관리, 주문 관리(상태·shipment 송장 등록), 클레임 처리, 구독 현황(실패 건 수동 재결제), 회원 관리, 등급 정책 설정, 쿠폰 관리, 리뷰 관리, 정산(월 마감·브랜드별 내역), 알림 발송 이력, 설정(전역값: 구독 기본 할인율·리뷰 적립금 등)

### 스타일

- SCSS + BEM (`block__element--modifier`), 모듈 CSS 미사용.
- `styles/abstracts`(변수: 컬러·타이포·브레이크포인트, 믹스인) / `base`(reset, 전역) / `components` / `pages`.
- 모바일 퍼스트 반응형 (2030 타겟 — 모바일 웹 중심, 앱은 Phase 1 범위 외).

## 8. 측정 설계 (GA4)

전자상거래 표준 이벤트: `view_item_list` `view_item` `add_to_cart` `begin_checkout` `purchase` + 커스텀 `subscribe` `subscription_cancel` `signup` `pet_profile_created`.

핵심 KPI는 어드민 대시보드에서 D1 집계로 직접 산출 (제안서 8-2 검증 지표 대응):
- **객단가**: 월 결제액 / 주문 수
- **비사료 교차구매율**: 사료 구매 회원 중 비사료 카테고리 구매 회원 비율
- **구독 유지율**: 코호트별 n회차 잔존율
- 등급 분포·등급별 재구매율

## 9. 기술 정책

### 동시성·멱등성 (D1 제약 대응)

- D1은 interactive transaction 미지원 → 다중 쓰기는 Drizzle `batch()`(원자적) + 조건부 UPDATE 조합.
- 재고: 조건부 원자 차감 (6-1). 음수 불가능.
- 결제 승인: 주문 상태 조건부 UPDATE로 중복 승인 차단.
- 웹훅: event_id unique. 구독 배치: (subscription_id, cycle_no) unique.
- Cron 작업은 전부 재실행 안전(멱등)하게 작성하는 것을 원칙으로 명시.

### 인증·보안

- 세션: 랜덤 토큰 → httpOnly·Secure·SameSite=Lax 쿠키, KV 저장 TTL 30일 슬라이딩. 로그아웃/탈퇴 시 즉시 무효화. (JWT 미사용 — 등급 변경 즉시 반영, 세션 무효화 용이)
- 카카오 가입 시 동일 이메일 기존 계정 존재 → **자동 통합 금지**, "이미 가입된 이메일" 안내 후 로그인 유도, 마이페이지에서 연동.
- 비밀번호 해시: Argon2id (Workers 호환 라이브러리) 또는 PBKDF2(WebCrypto).
- 시크릿: `wrangler secret` (토스 시크릿키, 카카오, 알림톡, Sentry DSN).
- 인증/결제 엔드포인트 rate limit (Cloudflare WAF rate limiting rule).
- 토스 웹훅 서명 검증 필수.

### 환경·마이그레이션

- 3환경: local(`wrangler dev` + 로컬 D1) / preview / production. wrangler environment로 분리.
- 스키마 변경: `drizzle-kit generate` → SQL 리뷰 → `wrangler d1 migrations apply` (preview 검증 후 prod).
- 결제는 사업자등록 전까지 토스 테스트 키로 개발·검증.

### 테스트

- 1순위: `services/`의 금액 계산·등급 산정·적립금 선입선출·환불 계산 — 순수 함수 단위 테스트 (Vitest).
- 2순위: 주문·결제 플로우 통합 테스트 — 토스 테스트 키 + 로컬 D1.
- 3순위: 핵심 여정 E2E (가입→담기→주문→취소) Playwright, 배포 전 스모크.

## 10. 확장 포인트 (설계에 반영된 대비)

- **펫 스냅 (Phase 2)**: pets 프로필 + reviews 실구매 인증(order_item unique) + review_images가 그대로 토대. 스냅은 `snaps`(pet_id, images, product tags) 테이블 추가로 시작 가능. 제안서의 "실구매 인증 기반 태그만 노출" 원칙이 리뷰 설계에 이미 구현됨.
- **D1 → PostgreSQL 이관** (거대화 시): Drizzle 스키마의 sqlite 방언 → pg 방언 전환, 데이터는 `wrangler d1 export` → 변환 스크립트 → pg 임포트. `services/`가 DB 인스턴스 주입 구조라 코드 변경 최소. 이관 트리거 기준: D1 10GB 한도 접근 또는 쓰기 경합 가시화 시점.
- **백엔드 분리**: services/ 레이어를 Hono 등으로 이전. Route Handler는 얇아서 재작성 부담 낮음.
- **검색 고도화**: 상품 1만+ 시 외부 검색(Typesense/Meilisearch) 도입. Phase 1은 LIKE + 필터로 충분.
- **셀러센터**: brands에 로그인 계정 연결 + 어드민 화면 권한 축소 복제로 시작 가능.

## 11. 범위 외 (Phase 1에서 하지 않는 것)

비회원 구매 · 네이티브 앱 · 펫 스냅 커뮤니티 · PB · 새벽배송/풀필먼트 · ML 추천 · 셀러센터 · 동물용의약품 판매(규제 — 정보 콘텐츠로만) · 해외 배송

---

## 부록 A. 오픈 이슈 (개발 중 확정)

- 알림톡 발신프로필 등록 (사업자등록 완료 후) — 그전까지 이메일 폴백 동작
- 등급 기준금액·할인율·적립률 초기값 — 어드민 설정값이므로 런칭 전 확정
- 배송 추적: Phase 1은 송장번호 + 택배사 조회 링크. 자동 배송완료 처리(스윗트래커류 연동)는 운영 부하 확인 후
- 서비스명 "펫픽" 가제 — 확정 시 일괄 교체
