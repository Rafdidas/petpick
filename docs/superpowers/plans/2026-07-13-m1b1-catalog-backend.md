# M1-B1 카탈로그 백엔드 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** M1-A 최종 리뷰의 Important 2건(관리자 권한 DB 재확인, 세션 TTL 임계값 갱신)을 해소하고, 카탈로그 도메인(브랜드·카테고리·상품·옵션·이미지·재고이력)의 스키마·서비스·공개/어드민 API·R2 이미지 파이프라인을 구축한다.

**Architecture:** M1-A에서 확립한 패턴을 그대로 따른다 — 서비스 레이어(`src/services/`)는 DB 인스턴스를 인자로 받는 함수 집합으로 단위 테스트하고, Route Handler는 파싱·인증·응답만 담당하는 얇은 글루. 새로 도입하는 `requireUserContext`/`requireAdminContext`는 env를 한 번만 해석해 `{ env, db, session }`을 핸들러에 넘기는 공용 래퍼로, 이후 모든 인증 라우트의 표준이 된다.

**Tech Stack:** Next.js 16 (App Router) · Drizzle ORM (D1/SQLite) · Vitest + better-sqlite3 · zod · ulidx · Cloudflare R2 (이미지)

## Global Constraints

- 근거 문서: `docs/superpowers/specs/2026-07-06-petpick-phase1-design.md` 4-2장(상품 스키마)·5장(API)·6-7장(큐레이션 규칙), `docs/superpowers/plans/2026-07-06-m1a-foundation-auth.md`의 Global Constraints 전부 승계
- API 응답 포맷: 성공 `{ data }` / 실패 `{ error: { code, message } }` (`jsonOk`/`jsonError` 사용)
- id는 텍스트 ULID(`ulidx`), 시각은 `*_at` INTEGER(unix epoch, Drizzle `mode: "timestamp"`), **금액은 INTEGER(원), 수수료·할인율은 bp(basis point) 정수** (예: 15% = 1500)
- D1은 interactive transaction 미지원 — 다중 쓰기는 `dbBatch`, 재고 차감은 조건부 원자 UPDATE(`RETURNING`으로 영향 행 확인)
- **Next.js 16 동적 라우트 params는 Promise** — `{ params }: { params: Promise<{ id: string }> }` 후 `const { id } = await params;` (동기 접근은 컴파일 에러)
- 관리자 라우트는 전부 `requireAdminContext`(Task 2에서 신설 — 세션 role + **DB 실시간 role/status 재확인**) 사용. M1-A의 `requireAdmin`(세션만 확인)은 이 계획에서 제거된다
- 검색은 상품명+브랜드명 LIKE (설계서 9장 명시 한계 — 외부 검색엔진 도입은 상품 1만+ 시점)
- 상품 목록 공개 조회는 `hidden` 제외(=`selling`+`soldout` 노출), 어드민 조회는 전체
- 마이크로카피 `~요` 체, 이모지 금지
- 이 환경에서는 workerd가 크래시하므로(HANDOFF.md 4장) 테스트는 better-sqlite3 인메모리로, R2 의존 라우트는 타입체크+빌드로 검증
- 각 태스크 완료 시 `npm test && npm run lint && npx tsc --noEmit && npm run build` 전부 통과 (신규 lint 경고 추가 금지 — 기존 workers/cron 경고 1개만 허용)
- 커밋 메시지는 한국어 conventional commits + `Co-Authored-By: Claude <noreply@anthropic.com>`

## 설계 편차 (계획 수립 시점에 결정, 실행자는 따르면 됨)

- **이미지 업로드는 presigned URL 대신 Workers 경유 업로드**(`POST /api/v1/admin/uploads` → R2 바인딩에 스트리밍). 시스템 설계서 9장은 presigned URL을 언급하지만, R2 presigned는 S3 호환 액세스 키 발급·시크릿 관리가 추가로 필요하고 어드민 전용 소량 업로드(≤5MB)에는 Workers 경유가 더 단순하다. 트래픽이 문제되면 그때 presigned로 전환.
- **이미지 서빙은 `GET /api/v1/images/[key]`**(R2에서 스트리밍 + 불변 캐시 헤더). Cloudflare Images 변환은 배포 후 대시보드 설정이 필요한 부가 기능이라 M1-B1에서는 원본 서빙만 하고, 리사이징은 배포 시점 체크리스트로 미룬다.
- 홈 큐레이션의 "동일 프로필군 구매 상위" 정렬은 주문 데이터가 생기는 M1-C 이후 가능 — M1-B1에서는 설계서 6-7의 **1단계(프로필 매칭 필터) + 최신순**으로 구현하고, 구매 데이터 정렬은 M1-C 확장 포인트로 명시.

## 파일 구조

```
src/services/session.ts               # 수정 — TTL 임계값 갱신 (Task 1)
tests/helpers/kv.ts                   # 수정 — putLog 기록 추가 (Task 1)
src/services/auth.ts                  # 수정 — isActiveAdmin 추가 (Task 2)
src/lib/handler.ts                    # 신규 — requireUserContext/requireAdminContext (Task 2)
src/lib/auth.ts                       # 수정 — requireUser/requireAdmin 제거 (Task 2)
src/app/api/v1/me/route.ts            # 수정 — requireUserContext로 리팩터 (Task 2)
src/db/schema.ts                      # 수정 — 카탈로그 6테이블 추가 (Task 3)
src/db/migrations/0001_*.sql          # 생성 (Task 3)
src/services/brand.ts                 # 신규 (Task 4)
src/services/category.ts              # 신규 (Task 4)
src/services/product.ts               # 신규 — 어드민 쓰기: 생성·수정·옵션·재고 (Task 5)
src/services/catalog-query.ts         # 신규 — 공개 읽기: 목록·상세·홈 (Task 6)
src/app/api/v1/categories/route.ts    # 신규 (Task 7)
src/app/api/v1/products/route.ts      # 신규 (Task 7)
src/app/api/v1/products/[slug]/route.ts # 신규 (Task 7)
src/app/api/v1/home/route.ts          # 신규 (Task 7)
src/app/api/v1/admin/brands/route.ts            # 신규 (Task 8)
src/app/api/v1/admin/brands/[id]/route.ts       # 신규 (Task 8)
src/app/api/v1/admin/categories/route.ts        # 신규 (Task 8)
src/app/api/v1/admin/categories/[id]/route.ts   # 신규 (Task 8)
src/app/api/v1/admin/products/route.ts          # 신규 (Task 8)
src/app/api/v1/admin/products/[id]/route.ts     # 신규 (Task 8)
src/app/api/v1/admin/products/[id]/options/route.ts   # 신규 (Task 8)
src/app/api/v1/admin/product-options/[id]/route.ts    # 신규 (Task 8)
src/app/api/v1/admin/product-options/[id]/stock/route.ts # 신규 (Task 8)
src/lib/upload.ts                     # 신규 — 업로드 검증 순수 함수 (Task 9)
src/lib/cf.ts                         # 수정 — AppEnv에 IMAGES_R2 추가 (Task 9)
src/app/api/v1/admin/uploads/route.ts # 신규 (Task 9)
src/app/api/v1/images/[...key]/route.ts # 신규 (Task 9)
tests/**                              # 각 태스크의 테스트
```

---

### Task 1: 세션 슬라이딩 TTL 임계값 갱신

M1-A 최종 리뷰 Important #2: 현재 `getSession`이 매 호출마다 `kv.put`을 실행해 Cloudflare KV의 키당 초당 1회 쓰기 제한·과금에 걸린다. 저장 값에 `expiresAt`(epoch 초)을 넣고, **남은 수명이 TTL의 절반 미만일 때만** 재기록하도록 바꾼다.

**Files:**
- Modify: `src/services/session.ts`
- Modify: `tests/helpers/kv.ts` (put 호출 기록 추가)
- Modify: `tests/services/session.test.ts` (테스트 추가)

**Interfaces:**
- Consumes: 기존 `SessionStore`/`SessionData` (공개 타입 변경 없음 — `getSession` 반환은 여전히 `{ userId, role }`)
- Produces: `createFakeKv()`가 `putLog: Array<{ key: string; value: string; opts?: { expirationTtl?: number } }>`를 추가로 노출 (기존 `dump()` 유지)

- [ ] **Step 1: fake KV에 putLog 추가**

`tests/helpers/kv.ts` 전체 교체:

```ts
import type { SessionStore } from "@/services/session";

export type PutRecord = { key: string; value: string; opts?: { expirationTtl?: number } };

export function createFakeKv(): SessionStore & {
  dump(): Map<string, string>;
  putLog: PutRecord[];
} {
  const store = new Map<string, string>();
  const putLog: PutRecord[] = [];
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value, opts) {
      store.set(key, value);
      putLog.push({ key, value, opts });
    },
    async delete(key) {
      store.delete(key);
    },
    dump: () => store,
    putLog,
  };
}
```

- [ ] **Step 2: 실패하는 테스트 추가**

`tests/services/session.test.ts`에 describe 블록 추가:

```ts
import { SESSION_TTL_SECONDS } from "@/services/session";

describe("sliding TTL threshold", () => {
  it("생성 직후 조회는 재기록하지 않는다 (남은 수명 > 절반)", async () => {
    const kv = createFakeKv();
    const token = await createSession(kv, { userId: "u1", role: "user" });
    await getSession(kv, token);
    await getSession(kv, token);
    expect(kv.putLog).toHaveLength(1); // createSession의 1회뿐
  });

  it("남은 수명이 절반 미만이면 TTL을 갱신한다", async () => {
    const kv = createFakeKv();
    const soon = Math.floor(Date.now() / 1000) + 1000; // 절반(15일)보다 훨씬 작음
    await kv.put(
      "session:old",
      JSON.stringify({ userId: "u1", role: "user", expiresAt: soon }),
    );
    const session = await getSession(kv, "old");
    expect(session).toEqual({ userId: "u1", role: "user" });
    const last = kv.putLog[kv.putLog.length - 1];
    expect(last.opts?.expirationTtl).toBe(SESSION_TTL_SECONDS);
    const stored = JSON.parse(last.value) as { expiresAt: number };
    expect(stored.expiresAt).toBeGreaterThan(soon);
  });

  it("expiresAt이 없는 레거시 세션은 즉시 갱신한다", async () => {
    const kv = createFakeKv();
    await kv.put("session:legacy", JSON.stringify({ userId: "u1", role: "admin" }));
    expect(await getSession(kv, "legacy")).toEqual({ userId: "u1", role: "admin" });
    expect(kv.putLog.length).toBeGreaterThanOrEqual(1);
    const stored = JSON.parse(kv.putLog[kv.putLog.length - 1].value) as { expiresAt?: number };
    expect(typeof stored.expiresAt).toBe("number");
  });
});
```

- [ ] **Step 3: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — 첫 테스트에서 putLog 길이 3(매 조회 재기록), 둘째·셋째에서 expiresAt 미존재

- [ ] **Step 4: 구현**

`src/services/session.ts`의 `createSession`/`getSession`을 다음으로 교체 (나머지는 유지):

```ts
// 저장 형식: SessionData + expiresAt(epoch 초). expiresAt은 갱신 판단용이며
// 실제 만료는 KV TTL이 담당한다. 공개 반환 타입은 SessionData 그대로.
const REFRESH_THRESHOLD_SECONDS = SESSION_TTL_SECONDS / 2;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function createSession(kv: SessionStore, data: SessionData): Promise<string> {
  const token = generateToken();
  const stored = { ...data, expiresAt: nowSeconds() + SESSION_TTL_SECONDS };
  await kv.put(keyOf(token), JSON.stringify(stored), { expirationTtl: SESSION_TTL_SECONDS });
  return token;
}

export async function getSession(kv: SessionStore, token: string): Promise<SessionData | null> {
  const raw = await kv.get(keyOf(token));
  if (raw === null) return null;
  let data: SessionData & { expiresAt?: number };
  try {
    data = JSON.parse(raw) as SessionData & { expiresAt?: number };
  } catch {
    return null;
  }
  if (typeof data?.userId !== "string") return null;
  if (data.role !== "user" && data.role !== "admin") return null;

  // 남은 수명이 절반 미만일 때만 재기록 — KV 키당 쓰기 제한·과금 대응.
  // expiresAt이 없는 레거시 값은 즉시 갱신해 새 형식으로 이관한다.
  const expiresAt = typeof data.expiresAt === "number" ? data.expiresAt : 0;
  if (expiresAt - nowSeconds() < REFRESH_THRESHOLD_SECONDS) {
    const stored = {
      userId: data.userId,
      role: data.role,
      expiresAt: nowSeconds() + SESSION_TTL_SECONDS,
    };
    await kv.put(keyOf(token), JSON.stringify(stored), { expirationTtl: SESSION_TTL_SECONDS });
  }
  return { userId: data.userId, role: data.role };
}
```

- [ ] **Step 5: 전체 테스트 통과 확인**

Run: `npm test`
Expected: PASS. 기존 세션 테스트 7개도 그대로 통과해야 한다(반환 형태 불변 — `toEqual({ userId, role })` 유지됨).

- [ ] **Step 6: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`

```bash
git add src/services/session.ts tests/helpers/kv.ts tests/services/session.test.ts
git commit -m "fix: 세션 TTL 갱신을 임계값 기반으로 변경 (KV 쓰기 최소화)

매 요청 재기록 대신 남은 수명이 TTL 절반 미만일 때만 갱신한다.
M1-A 최종 리뷰 Important #2 반영.

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 2: 관리자 권한 DB 재확인 + 인증 컨텍스트 헬퍼

M1-A 최종 리뷰 Important #1: `requireAdmin`이 세션에 캐시된 role만 신뢰해 강등 후 최대 30일간 관리자 권한이 유지된다. **관리자 판정은 항상 DB의 role/status를 실시간 확인**하도록 바꾸고, 동시에 최종 리뷰 권고였던 "env 1회 해석 공용 래퍼"를 도입한다.

**Files:**
- Modify: `src/services/auth.ts` (`isActiveAdmin` 추가)
- Create: `src/lib/handler.ts`
- Modify: `src/lib/auth.ts` (`requireUser`/`requireAdmin` 제거 — 세션만 믿는 관리자 판정이라는 함정을 코드베이스에서 없앤다. `parseCookie`/`getSessionFromRequest`는 유지)
- Modify: `src/app/api/v1/me/route.ts` (`requireUserContext` 사용으로 리팩터 — getEnv 이중 호출 해소)
- Test: `tests/services/auth-admin.test.ts` (신규)

**Interfaces:**
- Consumes: `getSessionFromRequest`(src/lib/auth.ts), `getEnv`/`AppEnv`(src/lib/cf.ts), `createDb`/`Db`(src/db), `jsonError`(src/lib/api.ts), `SessionData`(src/services/session.ts)
- Produces:
  - `isActiveAdmin(db: Db, userId: string): Promise<boolean>` (src/services/auth.ts)
  - `type AuthedContext = { env: AppEnv; db: Db; session: SessionData }` (src/lib/handler.ts)
  - `requireUserContext(request: Request): Promise<AuthedContext | Response>` — 미인증 시 401 Response
  - `requireAdminContext(request: Request): Promise<AuthedContext | Response>` — 미인증 401, 세션 role≠admin 또는 **DB 재확인 실패(role≠admin/status≠active)** 시 403
  - 이후 모든 태스크의 어드민 라우트는 `requireAdminContext`만 사용한다

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/auth-admin.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { isActiveAdmin } from "@/services/auth";
import { users } from "@/db/schema";
import { createTestDb } from "../helpers/db";

async function seedUser(db: ReturnType<typeof createTestDb>, over: Partial<typeof users.$inferInsert>) {
  const [row] = await db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@t.kr`, name: "t", ...over })
    .returning();
  return row;
}

describe("isActiveAdmin", () => {
  it("active 상태의 admin이면 true", async () => {
    const db = createTestDb();
    const row = await seedUser(db, { role: "admin" });
    expect(await isActiveAdmin(db, row.id)).toBe(true);
  });

  it("일반 user는 false", async () => {
    const db = createTestDb();
    const row = await seedUser(db, {});
    expect(await isActiveAdmin(db, row.id)).toBe(false);
  });

  it("탈퇴한 admin은 false (세션이 살아 있어도 차단)", async () => {
    const db = createTestDb();
    const row = await seedUser(db, { role: "admin" });
    await db.update(users).set({ status: "withdrawn" }).where(eq(users.id, row.id));
    expect(await isActiveAdmin(db, row.id)).toBe(false);
  });

  it("존재하지 않는 userId는 false", async () => {
    const db = createTestDb();
    expect(await isActiveAdmin(db, "01NOPE0000000000000000000X")).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `isActiveAdmin` export 없음

- [ ] **Step 3: isActiveAdmin 구현**

`src/services/auth.ts`에 추가:

```ts
// 관리자 판정은 세션 캐시가 아닌 DB를 실시간 확인한다 — 강등·탈퇴 즉시 반영.
export async function isActiveAdmin(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  return row?.role === "admin" && row?.status === "active";
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (신규 4개 포함)

- [ ] **Step 5: 컨텍스트 헬퍼 구현 + 기존 헬퍼 정리**

`src/lib/handler.ts` (신규):

```ts
import { jsonError } from "@/lib/api";
import { getEnv, type AppEnv } from "@/lib/cf";
import { getSessionFromRequest } from "@/lib/auth";
import { createDb, type Db } from "@/db/index";
import { isActiveAdmin } from "@/services/auth";
import type { SessionData } from "@/services/session";

export type AuthedContext = { env: AppEnv; db: Db; session: SessionData };

// env를 한 번만 해석해 db·session과 함께 핸들러에 넘긴다. 사용 예:
//   const ctx = await requireUserContext(request);
//   if (ctx instanceof Response) return ctx;
export async function requireUserContext(request: Request): Promise<AuthedContext | Response> {
  const env = await getEnv();
  const session = await getSessionFromRequest(env.SESSION_KV, request);
  if (!session) return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  return { env, db: createDb(env.DB), session };
}

// 관리자 게이트: 세션 role 확인 후 DB의 role/status를 실시간 재확인한다.
export async function requireAdminContext(request: Request): Promise<AuthedContext | Response> {
  const ctx = await requireUserContext(request);
  if (ctx instanceof Response) return ctx;
  if (ctx.session.role !== "admin") return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  if (!(await isActiveAdmin(ctx.db, ctx.session.userId))) {
    return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  }
  return ctx;
}
```

`src/lib/auth.ts`에서 `requireUser`와 `requireAdmin` 함수(및 이제 안 쓰는 import)를 **삭제**한다. `parseCookie`, `getSessionFromRequest`는 유지.

`src/app/api/v1/me/route.ts` 전체 교체:

```ts
import { eq } from "drizzle-orm";
import { jsonOk, jsonError } from "@/lib/api";
import { requireUserContext } from "@/lib/handler";
import { users } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireUserContext(request);
  if (ctx instanceof Response) return ctx;

  const [row] = await ctx.db.select().from(users).where(eq(users.id, ctx.session.userId));
  if (!row || row.status === "withdrawn") {
    return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  }
  return jsonOk({ id: row.id, email: row.email, name: row.name, role: row.role });
}
```

- [ ] **Step 6: 관리자 승격 방법 문서화**

`HANDOFF.md`의 "7. 새 작업자를 위한 컨텍스트" 목록 끝에 한 항목 추가:

```markdown
- **관리자 계정 승격은 DB 직접 수정**: 가입 후 `wrangler d1 execute petpick-db --local --command "UPDATE users SET role='admin' WHERE email='<이메일>'"` (원격은 `--remote`). 관리자 판정은 세션이 아닌 DB 실시간 확인(`isActiveAdmin`)이므로 즉시 반영된다.
```

- [ ] **Step 7: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과 (auth.ts의 미사용 import 잔류로 lint 경고가 나면 정리)

```bash
git add src/services/auth.ts src/lib/handler.ts src/lib/auth.ts src/app/api/v1/me/route.ts tests/services/auth-admin.test.ts HANDOFF.md
git commit -m "fix: 관리자 권한을 DB 실시간 재확인으로 변경 및 인증 컨텍스트 헬퍼 도입

requireAdminContext가 세션 role 확인 후 users.role/status를 재조회한다.
세션만 믿던 requireUser/requireAdmin은 제거하고 requireUserContext/
requireAdminContext로 일원화 (env 1회 해석, getEnv 이중 호출 해소).
M1-A 최종 리뷰 Important #1 및 권고 반영.

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 3: 카탈로그 DB 스키마 + 마이그레이션

**Files:**
- Modify: `src/db/schema.ts` (카탈로그 6테이블 추가 — 기존 회원 테이블은 변경 금지)
- 생성됨: `src/db/migrations/0001_*.sql`
- Test: `tests/db/catalog-schema.test.ts` (신규)

**Interfaces:**
- Produces: `schema.brands`, `schema.categories`, `schema.products`, `schema.productOptions`, `schema.productImages`, `schema.stockHistories` — 이후 모든 카탈로그 서비스가 사용

- [ ] **Step 1: 스키마 추가**

`src/db/schema.ts` 파일 끝에 추가:

```ts
// ── 카탈로그 ──────────────────────────────────────────

export const brands = sqliteTable("brands", {
  id: id(),
  name: text("name").notNull().unique(),
  commissionRate: integer("commission_rate").notNull().default(0), // bp (15% = 1500)
  shippingFee: integer("shipping_fee").notNull().default(0), // 원
  freeShippingThreshold: integer("free_shipping_threshold"), // 원, null = 무료배송 없음
  bankName: text("bank_name"),
  bankAccount: text("bank_account"),
  accountHolder: text("account_holder"),
  status: text("status", { enum: ["active", "hidden"] }).notNull().default("active"),
  createdAt: createdAt(),
});

export const categories = sqliteTable("categories", {
  id: id(),
  parentId: text("parent_id"), // 자기참조 2단 트리 — FK 제약은 자기참조라 생략, 서비스에서 검증
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const products = sqliteTable(
  "products",
  {
    id: id(),
    brandId: text("brand_id")
      .notNull()
      .references(() => brands.id),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    price: integer("price").notNull(), // 정가(원)
    salePrice: integer("sale_price").notNull(), // 판매가(원)
    isSubscribable: integer("is_subscribable", { mode: "boolean" }).notNull().default(false),
    subscriptionDiscountRate: integer("subscription_discount_rate"), // bp, null = 전역 기본값(M2)
    targetSpecies: text("target_species", { enum: ["dog", "cat", "all"] })
      .notNull()
      .default("all"),
    targetAge: text("target_age", { enum: ["puppy", "adult", "senior", "all"] })
      .notNull()
      .default("all"),
    targetWeightMinG: integer("target_weight_min_g"),
    targetWeightMaxG: integer("target_weight_max_g"),
    description: text("description"),
    legalInfo: text("legal_info"), // 상품정보제공고시 JSON 문자열 (법정 표시)
    status: text("status", { enum: ["selling", "soldout", "hidden"] })
      .notNull()
      .default("selling"),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_products_category_status").on(t.categoryId, t.status),
    index("idx_products_species_status").on(t.targetSpecies, t.status),
    index("idx_products_brand").on(t.brandId),
  ],
);

export const productOptions = sqliteTable(
  "product_options",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    name: text("name").notNull(), // 예: "2kg / 연어"
    extraPrice: integer("extra_price").notNull().default(0), // 원
    stock: integer("stock").notNull().default(0), // 재고의 유일한 진실
    status: text("status", { enum: ["active", "hidden"] }).notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_product_options_product").on(t.productId)],
);

export const productImages = sqliteTable(
  "product_images",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    r2Key: text("r2_key").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isThumbnail: integer("is_thumbnail", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("idx_product_images_product").on(t.productId)],
);

export const stockHistories = sqliteTable(
  "stock_histories",
  {
    id: id(),
    productOptionId: text("product_option_id")
      .notNull()
      .references(() => productOptions.id),
    delta: integer("delta").notNull(),
    reason: text("reason", { enum: ["order", "claim_restore", "admin_adjust"] }).notNull(),
    refId: text("ref_id"),
    createdAt: createdAt(),
  },
  (t) => [index("idx_stock_histories_option").on(t.productOptionId)],
);
```

- [ ] **Step 2: 마이그레이션 생성 및 확인**

Run: `npm run db:generate`
Expected: `src/db/migrations/0001_<이름>.sql` 생성. 열어서 확인: CREATE TABLE 6개(brands/categories/products/product_options/product_images/stock_histories), unique 3개(brands_name, categories_slug, products_slug), 인덱스 6개. **기존 0000 마이그레이션은 변경되지 않아야 한다.**

- [ ] **Step 3: 스키마 테스트 작성 → 통과 확인**

`tests/db/catalog-schema.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { brands, categories, products, productOptions } from "@/db/schema";
import { createTestDb } from "../helpers/db";

describe("카탈로그 스키마", () => {
  it("브랜드→카테고리→상품→옵션을 연결해 저장할 수 있다", async () => {
    const db = createTestDb();
    const [brand] = await db.insert(brands).values({ name: "펫브랜드" }).returning();
    const [cat] = await db.insert(categories).values({ name: "사료", slug: "feed" }).returning();
    const [product] = await db
      .insert(products)
      .values({
        brandId: brand.id,
        categoryId: cat.id,
        name: "연어 사료 2kg",
        slug: "salmon-feed-2kg",
        price: 30000,
        salePrice: 27000,
      })
      .returning();
    await db.insert(productOptions).values({ productId: product.id, name: "기본", stock: 10 });

    const [row] = await db.select().from(products).where(eq(products.slug, "salmon-feed-2kg"));
    expect(row.status).toBe("selling");
    expect(row.targetSpecies).toBe("all");
    expect(row.id).toHaveLength(26);
  });

  it("상품 slug unique 제약이 동작한다", async () => {
    const db = createTestDb();
    const [brand] = await db.insert(brands).values({ name: "b" }).returning();
    const [cat] = await db.insert(categories).values({ name: "c", slug: "c" }).returning();
    const base = { brandId: brand.id, categoryId: cat.id, price: 1000, salePrice: 1000 };
    await db.insert(products).values({ ...base, name: "a", slug: "dup" });
    await expect(db.insert(products).values({ ...base, name: "b", slug: "dup" })).rejects.toThrow();
  });
});
```

Run: `npm test`
Expected: PASS (스키마+마이그레이션이 구현이므로 바로 통과가 정상 — 실패하면 Step 1/2에 버그)

- [ ] **Step 4: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`

```bash
git add src/db/schema.ts src/db/migrations tests/db/catalog-schema.test.ts
git commit -m "feat: 카탈로그 DB 스키마 (브랜드·카테고리·상품·옵션·이미지·재고이력)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 4: 브랜드·카테고리 서비스

**Files:**
- Create: `src/services/brand.ts`, `src/services/category.ts`
- Test: `tests/services/brand.test.ts`, `tests/services/category.test.ts`

**Interfaces:**
- Consumes: `Db`, `schema.brands`/`schema.categories`
- Produces:
  - `brandInputSchema` (zod), `type BrandInput`
  - `createBrand(db, input): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NAME_EXISTS" }>` — `Brand`는 `typeof brands.$inferSelect`
  - `updateBrand(db, id, patch: Partial<BrandInput>): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NOT_FOUND" | "NAME_EXISTS" }>`
  - `listBrands(db, opts?: { includeHidden?: boolean }): Promise<Brand[]>`
  - `categoryInputSchema` (zod), `type CategoryInput`
  - `createCategory(db, input): Promise<{ ok: true; category: Category } | { ok: false; code: "SLUG_EXISTS" | "INVALID_PARENT" }>`
  - `updateCategory(db, id, patch): Promise<{ ok: true; category: Category } | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" }>`
  - `listCategoryTree(db): Promise<Array<Category & { children: Category[] }>>`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/brand.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { createBrand, updateBrand, listBrands, brandInputSchema } from "@/services/brand";
import { createTestDb } from "../helpers/db";

const input = { name: "굿보이", commissionRate: 1500, shippingFee: 3000, freeShippingThreshold: 30000 };

describe("brand service", () => {
  it("브랜드를 생성하고 목록에서 조회한다", async () => {
    const db = createTestDb();
    const result = await createBrand(db, brandInputSchema.parse(input));
    expect(result.ok).toBe(true);
    const list = await listBrands(db);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("굿보이");
    expect(list[0].commissionRate).toBe(1500);
  });

  it("이름 중복은 NAME_EXISTS", async () => {
    const db = createTestDb();
    await createBrand(db, brandInputSchema.parse(input));
    expect(await createBrand(db, brandInputSchema.parse(input))).toEqual({
      ok: false,
      code: "NAME_EXISTS",
    });
  });

  it("수정: 존재하지 않으면 NOT_FOUND, 수정 후 값 반영", async () => {
    const db = createTestDb();
    expect(await updateBrand(db, "01X0000000000000000000000A", { shippingFee: 0 })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    const created = await createBrand(db, brandInputSchema.parse(input));
    if (!created.ok) throw new Error("setup");
    const updated = await updateBrand(db, created.brand.id, { shippingFee: 0, status: "hidden" });
    expect(updated.ok && updated.brand.shippingFee === 0 && updated.brand.status === "hidden").toBe(true);
  });

  it("hidden 브랜드는 기본 목록에서 제외, includeHidden으로 포함", async () => {
    const db = createTestDb();
    const created = await createBrand(db, brandInputSchema.parse(input));
    if (!created.ok) throw new Error("setup");
    await updateBrand(db, created.brand.id, { status: "hidden" });
    expect(await listBrands(db)).toHaveLength(0);
    expect(await listBrands(db, { includeHidden: true })).toHaveLength(1);
  });
});

describe("brandInputSchema", () => {
  it("음수 수수료·배송비를 거부한다", () => {
    expect(brandInputSchema.safeParse({ ...input, commissionRate: -1 }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...input, shippingFee: -100 }).success).toBe(false);
  });
});
```

`tests/services/category.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  createCategory,
  updateCategory,
  listCategoryTree,
  categoryInputSchema,
} from "@/services/category";
import { createTestDb } from "../helpers/db";

describe("category service", () => {
  it("루트·자식을 만들고 트리로 조회한다 (sortOrder 정렬)", async () => {
    const db = createTestDb();
    const feed = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 1 });
    if (!feed.ok) throw new Error("setup");
    await createCategory(db, { name: "간식", slug: "snack", parentId: null, sortOrder: 0 });
    await createCategory(db, { name: "건식", slug: "dry-feed", parentId: feed.category.id, sortOrder: 0 });

    const tree = await listCategoryTree(db);
    expect(tree.map((c) => c.slug)).toEqual(["snack", "feed"]);
    expect(tree[1].children.map((c) => c.slug)).toEqual(["dry-feed"]);
  });

  it("slug 중복은 SLUG_EXISTS", async () => {
    const db = createTestDb();
    await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
    expect(
      await createCategory(db, { name: "사료2", slug: "feed", parentId: null, sortOrder: 0 }),
    ).toEqual({ ok: false, code: "SLUG_EXISTS" });
  });

  it("2단 제한: 자식 밑에 또 자식을 만들 수 없다 (INVALID_PARENT)", async () => {
    const db = createTestDb();
    const root = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
    if (!root.ok) throw new Error("setup");
    const child = await createCategory(db, { name: "건식", slug: "dry", parentId: root.category.id, sortOrder: 0 });
    if (!child.ok) throw new Error("setup");
    expect(
      await createCategory(db, { name: "3단", slug: "deep", parentId: child.category.id, sortOrder: 0 }),
    ).toEqual({ ok: false, code: "INVALID_PARENT" });
  });

  it("없는 부모는 INVALID_PARENT", async () => {
    const db = createTestDb();
    expect(
      await createCategory(db, { name: "x", slug: "x", parentId: "01X0000000000000000000000A", sortOrder: 0 }),
    ).toEqual({ ok: false, code: "INVALID_PARENT" });
  });
});

describe("categoryInputSchema", () => {
  it("slug는 소문자·숫자·하이픈만 허용한다", () => {
    const base = { name: "사료", parentId: null, sortOrder: 0 };
    expect(categoryInputSchema.safeParse({ ...base, slug: "Feed!" }).success).toBe(false);
    expect(categoryInputSchema.safeParse({ ...base, slug: "dry-feed-2" }).success).toBe(true);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — 모듈 없음

- [ ] **Step 3: 구현**

`src/services/brand.ts`:

```ts
import { z } from "zod";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/index";
import { brands } from "@/db/schema";

export type Brand = typeof brands.$inferSelect;

export const brandInputSchema = z.object({
  name: z.string().min(1).max(50),
  commissionRate: z.number().int().min(0).max(10000).default(0), // bp
  shippingFee: z.number().int().min(0).default(0),
  freeShippingThreshold: z.number().int().min(0).nullable().default(null),
  bankName: z.string().max(30).optional(),
  bankAccount: z.string().max(30).optional(),
  accountHolder: z.string().max(30).optional(),
  status: z.enum(["active", "hidden"]).default("active"),
});

export type BrandInput = z.infer<typeof brandInputSchema>;

export async function createBrand(
  db: Db,
  input: BrandInput,
): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NAME_EXISTS" }> {
  const [existing] = await db.select().from(brands).where(eq(brands.name, input.name));
  if (existing) return { ok: false, code: "NAME_EXISTS" };
  const [brand] = await db.insert(brands).values(input).returning();
  return { ok: true, brand };
}

export async function updateBrand(
  db: Db,
  id: string,
  patch: Partial<BrandInput>,
): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NOT_FOUND" | "NAME_EXISTS" }> {
  const [existing] = await db.select().from(brands).where(eq(brands.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.name && patch.name !== existing.name) {
    const [dup] = await db.select().from(brands).where(eq(brands.name, patch.name));
    if (dup) return { ok: false, code: "NAME_EXISTS" };
  }
  const [brand] = await db.update(brands).set(patch).where(eq(brands.id, id)).returning();
  return { ok: true, brand };
}

export async function listBrands(db: Db, opts?: { includeHidden?: boolean }): Promise<Brand[]> {
  if (opts?.includeHidden) return db.select().from(brands).orderBy(brands.name);
  return db.select().from(brands).where(eq(brands.status, "active")).orderBy(brands.name);
}
```

`src/services/category.ts`:

```ts
import { z } from "zod";
import { asc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/index";
import { categories } from "@/db/schema";

export type Category = typeof categories.$inferSelect;

export const categoryInputSchema = z.object({
  name: z.string().min(1).max(30),
  slug: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  parentId: z.string().nullable().default(null),
  sortOrder: z.number().int().default(0),
});

export type CategoryInput = z.infer<typeof categoryInputSchema>;

export async function createCategory(
  db: Db,
  input: CategoryInput,
): Promise<{ ok: true; category: Category } | { ok: false; code: "SLUG_EXISTS" | "INVALID_PARENT" }> {
  const [dup] = await db.select().from(categories).where(eq(categories.slug, input.slug));
  if (dup) return { ok: false, code: "SLUG_EXISTS" };
  if (input.parentId !== null) {
    const [parent] = await db.select().from(categories).where(eq(categories.id, input.parentId));
    // 2단 트리 제한: 부모는 존재해야 하고 루트(parentId null)여야 한다
    if (!parent || parent.parentId !== null) return { ok: false, code: "INVALID_PARENT" };
  }
  const [category] = await db.insert(categories).values(input).returning();
  return { ok: true, category };
}

export async function updateCategory(
  db: Db,
  id: string,
  patch: Partial<Pick<CategoryInput, "name" | "slug" | "sortOrder">>,
): Promise<{ ok: true; category: Category } | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" }> {
  const [existing] = await db.select().from(categories).where(eq(categories.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.slug && patch.slug !== existing.slug) {
    const [dup] = await db.select().from(categories).where(eq(categories.slug, patch.slug));
    if (dup) return { ok: false, code: "SLUG_EXISTS" };
  }
  const [category] = await db.update(categories).set(patch).where(eq(categories.id, id)).returning();
  return { ok: true, category };
}

export async function listCategoryTree(db: Db): Promise<Array<Category & { children: Category[] }>> {
  const roots = await db
    .select()
    .from(categories)
    .where(isNull(categories.parentId))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  const all = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  return roots.map((root) => ({
    ...root,
    children: all.filter((c) => c.parentId === root.id),
  }));
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`

```bash
git add src/services/brand.ts src/services/category.ts tests/services/brand.test.ts tests/services/category.test.ts
git commit -m "feat: 브랜드·카테고리 서비스 (2단 트리, slug 검증)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 5: 상품 등록·수정·재고 서비스 (어드민 쓰기)

**Files:**
- Create: `src/services/product.ts`
- Test: `tests/services/product.test.ts`

**Interfaces:**
- Consumes: `Db`, `dbBatch`, `schema.products`/`productOptions`/`productImages`/`stockHistories`/`brands`/`categories`, `ulid`
- Produces:
  - `productBaseSchema`, `productCreateSchema` (base + options + imageKeys), `optionInputSchema` (zod)
  - `createProduct(db, input): Promise<{ ok: true; productId: string } | { ok: false; code: "SLUG_EXISTS" | "BRAND_NOT_FOUND" | "CATEGORY_NOT_FOUND" }>`
  - `updateProduct(db, id, patch): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" }>` — 기본 필드만(옵션·이미지 별도)
  - `addOption(db, productId, input): Promise<{ ok: true; optionId: string } | { ok: false; code: "NOT_FOUND" }>`
  - `updateOption(db, optionId, patch): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }>` — name/extraPrice/status/sortOrder만 (stock은 adjustStock 전용)
  - `adjustStock(db, optionId, delta, reason, refId?): Promise<{ ok: true; stock: number } | { ok: false; code: "NOT_FOUND" | "INSUFFICIENT_STOCK" | "INVALID_DELTA" }>` — 조건부 원자 UPDATE + stock_histories 기록
  - `replaceProductImages(db, productId, keys: string[]): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }>` — 첫 번째 키가 썸네일

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/product.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import {
  createProduct,
  updateProduct,
  addOption,
  adjustStock,
  replaceProductImages,
  productCreateSchema,
} from "@/services/product";
import { createBrand, brandInputSchema } from "@/services/brand";
import { createCategory } from "@/services/category";
import { productOptions, productImages, stockHistories } from "@/db/schema";
import { createTestDb } from "../helpers/db";
import type { Db } from "@/db/index";

async function seed(db: Db) {
  const brand = await createBrand(db, brandInputSchema.parse({ name: "굿보이" }));
  const category = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
  if (!brand.ok || !category.ok) throw new Error("seed");
  return { brandId: brand.brand.id, categoryId: category.category.id };
}

function validInput(over: Record<string, unknown> = {}) {
  return {
    name: "연어 사료",
    slug: "salmon-feed",
    price: 30000,
    salePrice: 27000,
    targetSpecies: "dog",
    options: [
      { name: "2kg", extraPrice: 0, stock: 10, sortOrder: 0 },
      { name: "5kg", extraPrice: 15000, stock: 5, sortOrder: 1 },
    ],
    imageKeys: ["products/a.jpg", "products/b.jpg"],
    ...over,
  };
}

describe("createProduct", () => {
  it("상품+옵션+이미지를 함께 생성한다 (첫 이미지가 썸네일)", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const result = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const options = await db
      .select()
      .from(productOptions)
      .where(eq(productOptions.productId, result.productId));
    expect(options).toHaveLength(2);
    const images = await db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, result.productId));
    expect(images.find((i) => i.sortOrder === 0)?.isThumbnail).toBe(true);
    expect(images.find((i) => i.sortOrder === 1)?.isThumbnail).toBe(false);
  });

  it("slug 중복은 SLUG_EXISTS, 없는 브랜드는 BRAND_NOT_FOUND", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    expect(await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }))).toEqual({
      ok: false,
      code: "SLUG_EXISTS",
    });
    expect(
      await createProduct(
        db,
        productCreateSchema.parse({
          ...validInput({ slug: "other" }),
          brandId: "01X0000000000000000000000A",
          categoryId: ids.categoryId,
        }),
      ),
    ).toEqual({ ok: false, code: "BRAND_NOT_FOUND" });
  });
});

describe("productCreateSchema", () => {
  it("salePrice가 price보다 크면 거부한다", () => {
    expect(
      productCreateSchema.safeParse({
        ...validInput({ price: 1000, salePrice: 2000 }),
        brandId: "b",
        categoryId: "c",
      }).success,
    ).toBe(false);
  });

  it("옵션 없는 상품을 거부한다", () => {
    expect(
      productCreateSchema.safeParse({ ...validInput({ options: [] }), brandId: "b", categoryId: "c" })
        .success,
    ).toBe(false);
  });
});

describe("adjustStock", () => {
  async function seedOption(db: Db, stock: number) {
    const ids = await seed(db);
    const created = await createProduct(
      db,
      productCreateSchema.parse({ ...validInput({ options: [{ name: "기본", extraPrice: 0, stock, sortOrder: 0 }] }), ...ids }),
    );
    if (!created.ok) throw new Error("seed");
    const [option] = await db
      .select()
      .from(productOptions)
      .where(eq(productOptions.productId, created.productId));
    return option;
  }

  it("입고(+)와 차감(-)이 재고에 반영되고 이력이 남는다", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 10);
    const up = await adjustStock(db, option.id, 5, "admin_adjust");
    expect(up).toEqual({ ok: true, stock: 15 });
    const down = await adjustStock(db, option.id, -3, "admin_adjust", "manual");
    expect(down).toEqual({ ok: true, stock: 12 });
    const histories = await db
      .select()
      .from(stockHistories)
      .where(eq(stockHistories.productOptionId, option.id));
    expect(histories.map((h) => h.delta).sort()).toEqual([-3, 5]);
  });

  it("재고를 음수로 만드는 차감은 INSUFFICIENT_STOCK (재고 불변)", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 2);
    expect(await adjustStock(db, option.id, -5, "admin_adjust")).toEqual({
      ok: false,
      code: "INSUFFICIENT_STOCK",
    });
    const [row] = await db.select().from(productOptions).where(eq(productOptions.id, option.id));
    expect(row.stock).toBe(2);
  });

  it("delta 0은 INVALID_DELTA, 없는 옵션은 NOT_FOUND", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 2);
    expect(await adjustStock(db, option.id, 0, "admin_adjust")).toEqual({ ok: false, code: "INVALID_DELTA" });
    expect(await adjustStock(db, "01X0000000000000000000000A", 1, "admin_adjust")).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

describe("updateProduct / addOption / replaceProductImages", () => {
  it("기본 필드 수정과 옵션 추가, 이미지 교체가 동작한다", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { salePrice: 25000, status: "soldout" })).toEqual({ ok: true });
    expect(await updateProduct(db, "01X0000000000000000000000A", { salePrice: 1 })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });

    const added = await addOption(db, created.productId, { name: "10kg", extraPrice: 30000, stock: 3, sortOrder: 2 });
    expect(added.ok).toBe(true);

    expect(await replaceProductImages(db, created.productId, ["products/new.jpg"])).toEqual({ ok: true });
    const images = await db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, created.productId));
    expect(images).toHaveLength(1);
    expect(images[0].isThumbnail).toBe(true);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — 모듈 없음

- [ ] **Step 3: 구현**

`src/services/product.ts`:

```ts
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Db } from "@/db/index";
import { dbBatch } from "@/db/batch";
import { brands, categories, products, productOptions, productImages, stockHistories } from "@/db/schema";

export const optionInputSchema = z.object({
  name: z.string().min(1).max(50),
  extraPrice: z.number().int().min(0).default(0),
  stock: z.number().int().min(0).default(0),
  sortOrder: z.number().int().default(0),
});

// refine 없는 순수 object — .partial()/.extend()가 필요한 곳(어드민 PATCH 등)은 이걸 쓴다
export const productBaseObject = z.object({
  brandId: z.string(),
  categoryId: z.string(),
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  price: z.number().int().min(0),
  salePrice: z.number().int().min(0),
  isSubscribable: z.boolean().default(false),
  subscriptionDiscountRate: z.number().int().min(0).max(10000).nullable().default(null),
  targetSpecies: z.enum(["dog", "cat", "all"]).default("all"),
  targetAge: z.enum(["puppy", "adult", "senior", "all"]).default("all"),
  targetWeightMinG: z.number().int().min(0).nullable().default(null),
  targetWeightMaxG: z.number().int().min(0).nullable().default(null),
  description: z.string().optional(),
  legalInfo: z.record(z.string(), z.string()).optional(), // 상품정보제공고시
  status: z.enum(["selling", "soldout", "hidden"]).default("selling"),
});

const salePriceRule = { fn: (v: { price: number; salePrice: number }) => v.salePrice <= v.price, msg: "판매가는 정가 이하여야 해요" };

export const productBaseSchema = productBaseObject.refine(salePriceRule.fn, { message: salePriceRule.msg });

export const productCreateSchema = productBaseObject
  .extend({
    options: z.array(optionInputSchema).min(1),
    imageKeys: z.array(z.string()).default([]),
  })
  .refine(salePriceRule.fn, { message: salePriceRule.msg });

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

function toRow(input: z.infer<typeof productBaseObject>) {
  const { legalInfo, ...rest } = input;
  return { ...rest, legalInfo: legalInfo ? JSON.stringify(legalInfo) : null };
}

export async function createProduct(
  db: Db,
  input: ProductCreateInput,
): Promise<
  { ok: true; productId: string } | { ok: false; code: "SLUG_EXISTS" | "BRAND_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
> {
  const [dup] = await db.select().from(products).where(eq(products.slug, input.slug));
  if (dup) return { ok: false, code: "SLUG_EXISTS" };
  const [brand] = await db.select().from(brands).where(eq(brands.id, input.brandId));
  if (!brand) return { ok: false, code: "BRAND_NOT_FOUND" };
  const [category] = await db.select().from(categories).where(eq(categories.id, input.categoryId));
  if (!category) return { ok: false, code: "CATEGORY_NOT_FOUND" };

  const productId = ulid();
  const { options, imageKeys, ...base } = input;
  const stmts: Parameters<typeof dbBatch>[1] = [
    db.insert(products).values({ id: productId, ...toRow(base) }),
    db.insert(productOptions).values(options.map((o) => ({ ...o, productId }))),
  ];
  if (imageKeys.length > 0) {
    stmts.push(
      db.insert(productImages).values(
        imageKeys.map((r2Key, i) => ({ productId, r2Key, sortOrder: i, isThumbnail: i === 0 })),
      ),
    );
  }
  await dbBatch(db, stmts);
  return { ok: true, productId };
}

export async function updateProduct(
  db: Db,
  id: string,
  patch: Partial<z.infer<typeof productBaseObject>>,
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" }> {
  const [existing] = await db.select().from(products).where(eq(products.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.slug && patch.slug !== existing.slug) {
    const [dup] = await db.select().from(products).where(eq(products.slug, patch.slug));
    if (dup) return { ok: false, code: "SLUG_EXISTS" };
  }
  const { legalInfo, ...rest } = patch;
  await db
    .update(products)
    .set({ ...rest, ...(legalInfo !== undefined ? { legalInfo: JSON.stringify(legalInfo) } : {}) })
    .where(eq(products.id, id));
  return { ok: true };
}

export async function addOption(
  db: Db,
  productId: string,
  input: z.infer<typeof optionInputSchema>,
): Promise<{ ok: true; optionId: string } | { ok: false; code: "NOT_FOUND" }> {
  const [product] = await db.select().from(products).where(eq(products.id, productId));
  if (!product) return { ok: false, code: "NOT_FOUND" };
  const [row] = await db.insert(productOptions).values({ ...input, productId }).returning();
  return { ok: true, optionId: row.id };
}

export async function updateOption(
  db: Db,
  optionId: string,
  patch: Partial<Pick<z.infer<typeof optionInputSchema>, "name" | "extraPrice" | "sortOrder">> & {
    status?: "active" | "hidden";
  },
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }> {
  const [row] = await db
    .update(productOptions)
    .set(patch)
    .where(eq(productOptions.id, optionId))
    .returning({ id: productOptions.id });
  return row ? { ok: true } : { ok: false, code: "NOT_FOUND" };
}

// 재고 변경의 유일한 경로. 조건부 원자 UPDATE로 음수 재고를 차단한다 (설계서 9장).
// 이력 기록은 UPDATE 성공 후 별도 쓰기 — D1 제약상 완전 원자는 아니지만
// 재고 값 자체의 정합성(음수 불가)은 UPDATE의 WHERE 조건이 보장한다.
export async function adjustStock(
  db: Db,
  optionId: string,
  delta: number,
  reason: "order" | "claim_restore" | "admin_adjust",
  refId?: string,
): Promise<
  { ok: true; stock: number } | { ok: false; code: "NOT_FOUND" | "INSUFFICIENT_STOCK" | "INVALID_DELTA" }
> {
  if (!Number.isInteger(delta) || delta === 0) return { ok: false, code: "INVALID_DELTA" };
  const [updated] = await db
    .update(productOptions)
    .set({ stock: sql`${productOptions.stock} + ${delta}` })
    .where(and(eq(productOptions.id, optionId), sql`${productOptions.stock} + ${delta} >= 0`))
    .returning({ stock: productOptions.stock });
  if (!updated) {
    const [exists] = await db.select().from(productOptions).where(eq(productOptions.id, optionId));
    return { ok: false, code: exists ? "INSUFFICIENT_STOCK" : "NOT_FOUND" };
  }
  await db.insert(stockHistories).values({ productOptionId: optionId, delta, reason, refId });
  return { ok: true, stock: updated.stock };
}

export async function replaceProductImages(
  db: Db,
  productId: string,
  keys: string[],
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }> {
  const [product] = await db.select().from(products).where(eq(products.id, productId));
  if (!product) return { ok: false, code: "NOT_FOUND" };
  const stmts: Parameters<typeof dbBatch>[1] = [
    db.delete(productImages).where(eq(productImages.productId, productId)),
  ];
  if (keys.length > 0) {
    stmts.push(
      db.insert(productImages).values(
        keys.map((r2Key, i) => ({ productId, r2Key, sortOrder: i, isThumbnail: i === 0 })),
      ),
    );
  }
  await dbBatch(db, stmts);
  return { ok: true };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`

```bash
git add src/services/product.ts tests/services/product.test.ts
git commit -m "feat: 상품 등록·수정·재고 서비스 (조건부 원자 재고 차감, 이력 기록)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 6: 상품 조회 서비스 (목록 필터·커서·상세·홈 큐레이션)

**Files:**
- Create: `src/services/catalog-query.ts`
- Test: `tests/services/catalog-query.test.ts`

**Interfaces:**
- Consumes: `Db`, 카탈로그 스키마 전부
- Produces:
  - `type ProductListItem = { id: string; slug: string; name: string; brandName: string; price: number; salePrice: number; status: "selling" | "soldout"; thumbnailKey: string | null }`
  - `type ListProductsParams = { categorySlug?: string; species?: "dog" | "cat"; age?: "puppy" | "adult" | "senior"; weightG?: number; q?: string; sort?: "latest" | "price_asc" | "price_desc"; cursor?: string; limit?: number; includeHidden?: boolean }`
  - `listProducts(db, params): Promise<{ items: ProductListItem[]; nextCursor: string | null }>`
  - `getProductDetail(db, slug): Promise<ProductDetail | null>` — `ProductDetail`은 상품 전체 + `brand: { id, name, shippingFee, freeShippingThreshold }` + `category: { id, name, slug }` + `options`(active만) + `images`(정렬) + `legalInfo`는 파싱된 객체
  - `resolveAgeGroup(birthDate: string | null, now: Date): "puppy" | "adult" | "senior" | null` — YYYY-MM 기준 12개월 미만 puppy / 84개월 미만 adult / 이상 senior
  - `getHomeSections(db, pet?: { species: "dog" | "cat"; birthDate?: string | null; weightG?: number | null }): Promise<{ forPet: ProductListItem[]; newest: ProductListItem[]; brands: Array<{ id: string; name: string }> }>`
- 커서 규칙: `latest`는 마지막 상품 id(ULID 시간순), `price_*`는 `"<salePrice>:<id>"` 복합 커서

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/catalog-query.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  listProducts,
  getProductDetail,
  getHomeSections,
  resolveAgeGroup,
} from "@/services/catalog-query";
import { createBrand, brandInputSchema } from "@/services/brand";
import { createCategory } from "@/services/category";
import { createProduct, productCreateSchema } from "@/services/product";
import { createTestDb } from "../helpers/db";
import type { Db } from "@/db/index";

async function seedCatalog(db: Db) {
  const brand = await createBrand(db, brandInputSchema.parse({ name: "굿보이", shippingFee: 3000, freeShippingThreshold: 30000 }));
  const feed = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
  const toy = await createCategory(db, { name: "장난감", slug: "toy", parentId: null, sortOrder: 1 });
  if (!brand.ok || !feed.ok || !toy.ok) throw new Error("seed");

  const mk = (name: string, slug: string, over: Record<string, unknown>) =>
    createProduct(
      db,
      productCreateSchema.parse({
        brandId: brand.brand.id,
        categoryId: feed.category.id,
        name,
        slug,
        price: 10000,
        salePrice: 10000,
        options: [{ name: "기본", extraPrice: 0, stock: 5, sortOrder: 0 }],
        imageKeys: [`products/${slug}.jpg`],
        ...over,
      }),
    );

  await mk("강아지 사료", "dog-feed", { targetSpecies: "dog", salePrice: 9000 });
  await mk("고양이 사료", "cat-feed", { targetSpecies: "cat", salePrice: 8000 });
  await mk("공용 사료", "all-feed", { salePrice: 7000 });
  await mk("숨김 상품", "hidden-item", { status: "hidden" });
  await mk("퍼피 장난감", "puppy-toy", {
    categoryId: toy.category.id,
    targetSpecies: "dog",
    targetAge: "puppy",
    salePrice: 6000,
  });
  return { brandId: brand.brand.id };
}

describe("listProducts", () => {
  it("hidden은 제외되고 최신순(latest)으로 정렬된다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, {});
    expect(items.map((i) => i.slug)).toEqual(["puppy-toy", "all-feed", "cat-feed", "dog-feed"]);
    expect(items[0].brandName).toBe("굿보이");
    expect(items[0].thumbnailKey).toBe("products/puppy-toy.jpg");
  });

  it("species 필터는 해당 종 + all을 포함한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, { species: "cat" });
    expect(items.map((i) => i.slug).sort()).toEqual(["all-feed", "cat-feed"]);
  });

  it("카테고리 slug 필터가 동작한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, { categorySlug: "toy" });
    expect(items.map((i) => i.slug)).toEqual(["puppy-toy"]);
  });

  it("가격 오름차순 정렬 + 커서 페이지네이션", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const page1 = await listProducts(db, { sort: "price_asc", limit: 2 });
    expect(page1.items.map((i) => i.salePrice)).toEqual([6000, 7000]);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await listProducts(db, { sort: "price_asc", limit: 2, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.salePrice)).toEqual([8000, 9000]);
    expect(page2.nextCursor).toBeNull();
  });

  it("q 검색은 상품명·브랜드명 LIKE", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect((await listProducts(db, { q: "고양이" })).items.map((i) => i.slug)).toEqual(["cat-feed"]);
    expect((await listProducts(db, { q: "굿보이" })).items).toHaveLength(4);
  });

  it("includeHidden이면 hidden도 노출 (어드민)", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect((await listProducts(db, { includeHidden: true })).items).toHaveLength(5);
  });
});

describe("getProductDetail", () => {
  it("브랜드·카테고리·옵션·이미지를 조립하고 legalInfo를 파싱한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const detail = await getProductDetail(db, "dog-feed");
    expect(detail).not.toBeNull();
    expect(detail!.brand.name).toBe("굿보이");
    expect(detail!.brand.shippingFee).toBe(3000);
    expect(detail!.category.slug).toBe("feed");
    expect(detail!.options).toHaveLength(1);
    expect(detail!.images[0].r2Key).toBe("products/dog-feed.jpg");
  });

  it("hidden 상품과 없는 slug는 null", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect(await getProductDetail(db, "hidden-item")).toBeNull();
    expect(await getProductDetail(db, "nope")).toBeNull();
  });
});

describe("resolveAgeGroup", () => {
  const now = new Date("2026-07-01");
  it("12개월 미만 puppy, 84개월 미만 adult, 이상 senior", () => {
    expect(resolveAgeGroup("2026-01", now)).toBe("puppy");
    expect(resolveAgeGroup("2023-06", now)).toBe("adult");
    expect(resolveAgeGroup("2018-01", now)).toBe("senior");
  });
  it("null·비정상 입력은 null", () => {
    expect(resolveAgeGroup(null, now)).toBeNull();
    expect(resolveAgeGroup("invalid", now)).toBeNull();
  });
});

describe("getHomeSections", () => {
  it("펫이 있으면 forPet은 종 필터 결과, 없으면 빈 배열", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const withPet = await getHomeSections(db, { species: "cat" });
    expect(withPet.forPet.map((i) => i.slug).sort()).toEqual(["all-feed", "cat-feed"]);
    expect(withPet.newest.length).toBeGreaterThan(0);
    expect(withPet.brands.map((b) => b.name)).toEqual(["굿보이"]);
    const noPet = await getHomeSections(db);
    expect(noPet.forPet).toEqual([]);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — 모듈 없음

- [ ] **Step 3: 구현**

`src/services/catalog-query.ts`:

```ts
import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lt, lte, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "@/db/index";
import { brands, categories, products, productImages, productOptions } from "@/db/schema";

export type ProductListItem = {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  price: number;
  salePrice: number;
  status: "selling" | "soldout";
  thumbnailKey: string | null;
};

export type ListProductsParams = {
  categorySlug?: string;
  species?: "dog" | "cat";
  age?: "puppy" | "adult" | "senior";
  weightG?: number;
  q?: string;
  sort?: "latest" | "price_asc" | "price_desc";
  cursor?: string;
  limit?: number;
  includeHidden?: boolean;
};

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

export async function listProducts(
  db: Db,
  params: ListProductsParams,
): Promise<{ items: ProductListItem[]; nextCursor: string | null }> {
  const limit = Math.min(params.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
  const sort = params.sort ?? "latest";
  const conds: SQL[] = [];

  if (!params.includeHidden) conds.push(ne(products.status, "hidden"));
  if (params.species) conds.push(inArray(products.targetSpecies, [params.species, "all"]));
  if (params.age) conds.push(inArray(products.targetAge, [params.age, "all"]));
  if (params.weightG !== undefined) {
    conds.push(
      or(isNull(products.targetWeightMinG), lte(products.targetWeightMinG, params.weightG))!,
      or(isNull(products.targetWeightMaxG), gte(products.targetWeightMaxG, params.weightG))!,
    );
  }
  if (params.categorySlug) {
    const [cat] = await db.select().from(categories).where(eq(categories.slug, params.categorySlug));
    if (!cat) return { items: [], nextCursor: null };
    const ids = [cat.id];
    if (cat.parentId === null) {
      const children = await db.select().from(categories).where(eq(categories.parentId, cat.id));
      ids.push(...children.map((c) => c.id));
    }
    conds.push(inArray(products.categoryId, ids));
  }
  if (params.q) {
    conds.push(or(like(products.name, `%${params.q}%`), like(brands.name, `%${params.q}%`))!);
  }
  if (params.cursor) {
    if (sort === "latest") {
      conds.push(lt(products.id, params.cursor));
    } else {
      const sep = params.cursor.indexOf(":");
      const cursorPrice = Number(params.cursor.slice(0, sep));
      const cursorId = params.cursor.slice(sep + 1);
      if (Number.isFinite(cursorPrice) && cursorId) {
        conds.push(
          sort === "price_asc"
            ? or(
                gt(products.salePrice, cursorPrice),
                and(eq(products.salePrice, cursorPrice), lt(products.id, cursorId)),
              )!
            : or(
                lt(products.salePrice, cursorPrice),
                and(eq(products.salePrice, cursorPrice), lt(products.id, cursorId)),
              )!,
        );
      }
    }
  }

  const orderBy =
    sort === "latest"
      ? [desc(products.id)]
      : sort === "price_asc"
        ? [asc(products.salePrice), desc(products.id)]
        : [desc(products.salePrice), desc(products.id)];

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      price: products.price,
      salePrice: products.salePrice,
      status: products.status,
      brandName: brands.name,
    })
    .from(products)
    .innerJoin(brands, eq(products.brandId, brands.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(...orderBy)
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);

  const thumbnails =
    page.length === 0
      ? []
      : await db
          .select({ productId: productImages.productId, r2Key: productImages.r2Key })
          .from(productImages)
          .where(
            and(
              inArray(
                productImages.productId,
                page.map((r) => r.id),
              ),
              eq(productImages.isThumbnail, true),
            ),
          );
  const thumbMap = new Map(thumbnails.map((t) => [t.productId, t.r2Key]));

  const items: ProductListItem[] = page.map((r) => ({
    ...r,
    status: r.status as "selling" | "soldout",
    thumbnailKey: thumbMap.get(r.id) ?? null,
  }));

  const last = page[page.length - 1];
  const nextCursor = !hasMore || !last ? null : sort === "latest" ? last.id : `${last.salePrice}:${last.id}`;
  return { items, nextCursor };
}

export type ProductDetail = Omit<typeof products.$inferSelect, "legalInfo"> & {
  legalInfo: Record<string, string> | null;
  brand: { id: string; name: string; shippingFee: number; freeShippingThreshold: number | null };
  category: { id: string; name: string; slug: string };
  options: Array<typeof productOptions.$inferSelect>;
  images: Array<typeof productImages.$inferSelect>;
};

export async function getProductDetail(db: Db, slug: string): Promise<ProductDetail | null> {
  const [product] = await db.select().from(products).where(eq(products.slug, slug));
  if (!product || product.status === "hidden") return null;

  const [brand] = await db.select().from(brands).where(eq(brands.id, product.brandId));
  const [category] = await db.select().from(categories).where(eq(categories.id, product.categoryId));
  const options = await db
    .select()
    .from(productOptions)
    .where(and(eq(productOptions.productId, product.id), eq(productOptions.status, "active")))
    .orderBy(asc(productOptions.sortOrder));
  const images = await db
    .select()
    .from(productImages)
    .where(eq(productImages.productId, product.id))
    .orderBy(asc(productImages.sortOrder));

  let legalInfo: Record<string, string> | null = null;
  if (product.legalInfo) {
    try {
      legalInfo = JSON.parse(product.legalInfo) as Record<string, string>;
    } catch {
      legalInfo = null;
    }
  }

  return {
    ...product,
    legalInfo,
    brand: {
      id: brand.id,
      name: brand.name,
      shippingFee: brand.shippingFee,
      freeShippingThreshold: brand.freeShippingThreshold,
    },
    category: { id: category.id, name: category.name, slug: category.slug },
    options,
    images,
  };
}

// YYYY-MM 생일 → 연령대. 12개월 미만 puppy / 84개월 미만 adult / 이상 senior (MVP 공통 기준)
export function resolveAgeGroup(
  birthDate: string | null,
  now: Date,
): "puppy" | "adult" | "senior" | null {
  if (!birthDate || !/^\d{4}-\d{2}$/.test(birthDate)) return null;
  const [y, m] = birthDate.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  if (months < 0) return null;
  if (months < 12) return "puppy";
  if (months < 84) return "adult";
  return "senior";
}

// 홈 큐레이션 (설계서 6-7, M1-B1 범위: 프로필 매칭 필터 + 최신순.
// 동일 프로필군 구매 상위 정렬은 주문 데이터가 생기는 M1-C에서 확장)
export async function getHomeSections(
  db: Db,
  pet?: { species: "dog" | "cat"; birthDate?: string | null; weightG?: number | null },
): Promise<{
  forPet: ProductListItem[];
  newest: ProductListItem[];
  brands: Array<{ id: string; name: string }>;
}> {
  const newest = (await listProducts(db, { sort: "latest", limit: 8 })).items;
  let forPet: ProductListItem[] = [];
  if (pet) {
    const age = resolveAgeGroup(pet.birthDate ?? null, new Date());
    forPet = (
      await listProducts(db, {
        species: pet.species,
        age: age ?? undefined,
        weightG: pet.weightG ?? undefined,
        sort: "latest",
        limit: 8,
      })
    ).items;
  }
  const brandList = await db
    .select({ id: brands.id, name: brands.name })
    .from(brands)
    .where(eq(brands.status, "active"))
    .orderBy(asc(brands.name))
    .limit(8);
  return { forPet, newest, brands: brandList };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: 검증 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`

```bash
git add src/services/catalog-query.ts tests/services/catalog-query.test.ts
git commit -m "feat: 상품 조회 서비스 (필터·커서 페이지네이션·상세·홈 큐레이션)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 7: 공개 카탈로그 API 4종

**Files:**
- Create: `src/app/api/v1/categories/route.ts`, `src/app/api/v1/products/route.ts`, `src/app/api/v1/products/[slug]/route.ts`, `src/app/api/v1/home/route.ts`

**Interfaces:**
- Consumes: `listCategoryTree`(Task 4), `listProducts`/`getProductDetail`/`getHomeSections`(Task 6), `getEnv`/`createDb`, `getSessionFromRequest`(홈의 펫 프로필 조회용), `jsonOk`/`jsonError`
- Produces: `GET /api/v1/categories`, `GET /api/v1/products`, `GET /api/v1/products/[slug]`, `GET /api/v1/home` — M1-B2 화면이 소비

- [ ] **Step 1: 구현**

`src/app/api/v1/categories/route.ts`:

```ts
import { jsonOk } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { listCategoryTree } from "@/services/category";

export async function GET(): Promise<Response> {
  const env = await getEnv();
  const db = createDb(env.DB);
  return jsonOk(await listCategoryTree(db));
}
```

`src/app/api/v1/products/route.ts`:

```ts
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { listProducts } from "@/services/catalog-query";

const querySchema = z.object({
  category: z.string().optional(),
  species: z.enum(["dog", "cat"]).optional(),
  age: z.enum(["puppy", "adult", "senior"]).optional(),
  q: z.string().max(50).optional(),
  sort: z.enum(["latest", "price_asc", "price_desc"]).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("INVALID_QUERY", "검색 조건을 확인해 주세요", 400);

  const env = await getEnv();
  const db = createDb(env.DB);
  const { category, ...rest } = parsed.data;
  return jsonOk(await listProducts(db, { ...rest, categorySlug: category }));
}
```

`src/app/api/v1/products/[slug]/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { getProductDetail } from "@/services/catalog-query";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const env = await getEnv();
  const db = createDb(env.DB);
  const detail = await getProductDetail(db, slug);
  if (!detail) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  return jsonOk(detail);
}
```

`src/app/api/v1/home/route.ts` (로그인 상태면 대표 펫으로 맞춤 섹션):

```ts
import { and, eq } from "drizzle-orm";
import { jsonOk } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { getSessionFromRequest } from "@/lib/auth";
import { getHomeSections } from "@/services/catalog-query";
import { pets } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const env = await getEnv();
  const db = createDb(env.DB);

  const session = await getSessionFromRequest(env.SESSION_KV, request);
  let pet: { species: "dog" | "cat"; birthDate: string | null; weightG: number | null } | undefined;
  if (session) {
    const [row] = await db
      .select()
      .from(pets)
      .where(and(eq(pets.userId, session.userId), eq(pets.isPrimary, true)));
    if (row) pet = { species: row.species, birthDate: row.birthDate, weightG: row.weightG };
  }
  return jsonOk(await getHomeSections(db, pet));
}
```

- [ ] **Step 2: 검증**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과, 빌드 라우트 목록에 `/api/v1/categories`, `/api/v1/products`, `/api/v1/products/[slug]`, `/api/v1/home` 표시

- [ ] **Step 3: 커밋**

```bash
git add src/app/api/v1/categories src/app/api/v1/products src/app/api/v1/home
git commit -m "feat: 공개 카탈로그 API (카테고리 트리·상품 목록/상세·홈 큐레이션)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 8: 어드민 카탈로그 API

**Files:**
- Create: `src/app/api/v1/admin/brands/route.ts`, `src/app/api/v1/admin/brands/[id]/route.ts`, `src/app/api/v1/admin/categories/route.ts`, `src/app/api/v1/admin/categories/[id]/route.ts`, `src/app/api/v1/admin/products/route.ts`, `src/app/api/v1/admin/products/[id]/route.ts`, `src/app/api/v1/admin/products/[id]/options/route.ts`, `src/app/api/v1/admin/product-options/[id]/route.ts`, `src/app/api/v1/admin/product-options/[id]/stock/route.ts`

**Interfaces:**
- Consumes: `requireAdminContext`(Task 2), Task 4·5·6의 서비스와 스키마 전부
- Produces: 어드민 API 9파일 — M1-B2 어드민 화면이 소비

서비스 에러 코드 → HTTP 매핑 규칙(전 라우트 공통): `NOT_FOUND`/`BRAND_NOT_FOUND`/`CATEGORY_NOT_FOUND` → 404, `NAME_EXISTS`/`SLUG_EXISTS` → 409, `INVALID_PARENT`/`INVALID_DELTA` → 400, `INSUFFICIENT_STOCK` → 409, zod 파싱 실패 → 400 `INVALID_INPUT`.

- [ ] **Step 1: 브랜드·카테고리 라우트 구현**

`src/app/api/v1/admin/brands/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { brandInputSchema, createBrand, listBrands } from "@/services/brand";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  return jsonOk(await listBrands(ctx.db, { includeHidden: true }));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = brandInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createBrand(ctx.db, parsed.data);
  if (!result.ok) return jsonError("NAME_EXISTS", "이미 있는 브랜드 이름이에요", 409);
  return jsonOk(result.brand, { status: 201 });
}
```

`src/app/api/v1/admin/brands/[id]/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { brandInputSchema, updateBrand } from "@/services/brand";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = brandInputSchema.partial().safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await updateBrand(ctx.db, id, parsed.data);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "브랜드를 찾을 수 없어요", 404);
    return jsonError("NAME_EXISTS", "이미 있는 브랜드 이름이에요", 409);
  }
  return jsonOk(result.brand);
}
```

`src/app/api/v1/admin/categories/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { categoryInputSchema, createCategory, listCategoryTree } from "@/services/category";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  return jsonOk(await listCategoryTree(ctx.db));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = categoryInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createCategory(ctx.db, parsed.data);
  if (!result.ok) {
    if (result.code === "SLUG_EXISTS") return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
    return jsonError("INVALID_PARENT", "상위 카테고리가 올바르지 않아요", 400);
  }
  return jsonOk(result.category, { status: 201 });
}
```

`src/app/api/v1/admin/categories/[id]/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { categoryInputSchema, updateCategory } from "@/services/category";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = categoryInputSchema
    .pick({ name: true, slug: true, sortOrder: true })
    .partial()
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await updateCategory(ctx.db, id, parsed.data);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "카테고리를 찾을 수 없어요", 404);
    return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
  }
  return jsonOk(result.category);
}
```

- [ ] **Step 2: 상품·옵션·재고 라우트 구현**

`src/app/api/v1/admin/products/route.ts`:

```ts
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { listProducts } from "@/services/catalog-query";
import { createProduct, productCreateSchema } from "@/services/product";

const querySchema = z.object({
  q: z.string().max(50).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("INVALID_QUERY", "검색 조건을 확인해 주세요", 400);
  return jsonOk(await listProducts(ctx.db, { ...parsed.data, includeHidden: true }));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = productCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createProduct(ctx.db, parsed.data);
  if (!result.ok) {
    if (result.code === "SLUG_EXISTS") return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
    return jsonError(result.code, "브랜드 또는 카테고리를 찾을 수 없어요", 404);
  }
  return jsonOk({ productId: result.productId }, { status: 201 });
}
```

`src/app/api/v1/admin/products/[id]/route.ts` (상세는 어드민도 slug 대신 id로 — 조회는 수정 폼용 원본 행):

```ts
import { eq } from "drizzle-orm";
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { products, productOptions, productImages } from "@/db/schema";
import { productBaseObject, updateProduct, replaceProductImages } from "@/services/product";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const [product] = await ctx.db.select().from(products).where(eq(products.id, id));
  if (!product) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  const options = await ctx.db.select().from(productOptions).where(eq(productOptions.productId, id));
  const images = await ctx.db.select().from(productImages).where(eq(productImages.productId, id));
  return jsonOk({ ...product, options, images });
}

const patchSchema = z.object({
  base: productBaseObject.partial().optional(),
  imageKeys: z.array(z.string()).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);

  if (parsed.data.base) {
    const result = await updateProduct(ctx.db, id, parsed.data.base);
    if (!result.ok) {
      if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
      return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
    }
  }
  if (parsed.data.imageKeys) {
    const result = await replaceProductImages(ctx.db, id, parsed.data.imageKeys);
    if (!result.ok) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  }
  return jsonOk({ updated: true });
}
```

`src/app/api/v1/admin/products/[id]/options/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { addOption, optionInputSchema } from "@/services/product";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = optionInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await addOption(ctx.db, id, parsed.data);
  if (!result.ok) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  return jsonOk({ optionId: result.optionId }, { status: 201 });
}
```

`src/app/api/v1/admin/product-options/[id]/route.ts`:

```ts
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { updateOption } from "@/services/product";

const patchSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  extraPrice: z.number().int().min(0).optional(),
  sortOrder: z.number().int().optional(),
  status: z.enum(["active", "hidden"]).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await updateOption(ctx.db, id, parsed.data);
  if (!result.ok) return jsonError("NOT_FOUND", "옵션을 찾을 수 없어요", 404);
  return jsonOk({ updated: true });
}
```

`src/app/api/v1/admin/product-options/[id]/stock/route.ts`:

```ts
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { adjustStock } from "@/services/product";

const bodySchema = z.object({
  delta: z.number().int(),
  refId: z.string().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await adjustStock(ctx.db, id, parsed.data.delta, "admin_adjust", parsed.data.refId);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "옵션을 찾을 수 없어요", 404);
    if (result.code === "INVALID_DELTA") return jsonError("INVALID_DELTA", "변경 수량을 확인해 주세요", 400);
    return jsonError("INSUFFICIENT_STOCK", "재고가 부족해요", 409);
  }
  return jsonOk({ stock: result.stock });
}
```

- [ ] **Step 3: 검증**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과, 빌드 라우트 목록에 admin 라우트 9개 표시

- [ ] **Step 4: 커밋**

```bash
git add src/app/api/v1/admin
git commit -m "feat: 어드민 카탈로그 API (브랜드·카테고리·상품·옵션·재고)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 9: 이미지 업로드·서빙 (R2)

**Files:**
- Create: `src/lib/upload.ts`, `src/app/api/v1/admin/uploads/route.ts`, `src/app/api/v1/images/[...key]/route.ts`
- Modify: `src/lib/cf.ts` (`AppEnv`에 `IMAGES_R2: R2Bucket` 추가)
- Test: `tests/lib/upload.test.ts`

**Interfaces:**
- Consumes: `requireAdminContext`(Task 2), `getEnv`(cf.ts), `ulid`
- Produces:
  - `validateUpload(contentType: string | null, size: number): { ok: true; ext: string } | { ok: false; code: "UNSUPPORTED_TYPE" | "TOO_LARGE" }` — jpeg/png/webp, 5MB 이하
  - `POST /api/v1/admin/uploads` (multipart form, 필드명 `file`) → `{ data: { key } }` — 어드민 상품 등록 화면(M1-B2)이 소비
  - `GET /api/v1/images/[...key]` — 상품 이미지 서빙 (불변 캐시)
  - `AppEnv`에 `IMAGES_R2: R2Bucket` (wrangler.jsonc의 기존 `IMAGES_R2` 바인딩과 일치)

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/lib/upload.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { validateUpload, MAX_UPLOAD_BYTES } from "@/lib/upload";

describe("validateUpload", () => {
  it("jpeg/png/webp를 확장자와 함께 허용한다", () => {
    expect(validateUpload("image/jpeg", 1000)).toEqual({ ok: true, ext: "jpg" });
    expect(validateUpload("image/png", 1000)).toEqual({ ok: true, ext: "png" });
    expect(validateUpload("image/webp", 1000)).toEqual({ ok: true, ext: "webp" });
  });

  it("허용 외 타입과 null은 UNSUPPORTED_TYPE", () => {
    expect(validateUpload("image/gif", 1000)).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
    expect(validateUpload(null, 1000)).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
  });

  it("5MB 초과는 TOO_LARGE", () => {
    expect(validateUpload("image/jpeg", MAX_UPLOAD_BYTES + 1)).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(validateUpload("image/jpeg", MAX_UPLOAD_BYTES)).toEqual({ ok: true, ext: "jpg" });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — 모듈 없음

- [ ] **Step 3: 구현**

`src/lib/upload.ts`:

```ts
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function validateUpload(
  contentType: string | null,
  size: number,
): { ok: true; ext: string } | { ok: false; code: "UNSUPPORTED_TYPE" | "TOO_LARGE" } {
  const ext = contentType ? ALLOWED_TYPES[contentType] : undefined;
  if (!ext) return { ok: false, code: "UNSUPPORTED_TYPE" };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, code: "TOO_LARGE" };
  return { ok: true, ext };
}
```

`src/lib/cf.ts`의 `AppEnv`를 다음으로 교체:

```ts
export type AppEnv = { DB: D1Database; SESSION_KV: KVNamespace; IMAGES_R2: R2Bucket };
```

`src/app/api/v1/admin/uploads/route.ts`:

```ts
import { ulid } from "ulidx";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { validateUpload } from "@/lib/upload";

// 설계 편차: presigned URL 대신 Workers 경유 업로드 (S3 키 관리 불필요, 어드민 소량 전용)
export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError("INVALID_INPUT", "파일을 첨부해 주세요", 400);

  const valid = validateUpload(file.type || null, file.size);
  if (!valid.ok) {
    if (valid.code === "TOO_LARGE") return jsonError("TOO_LARGE", "5MB 이하 이미지만 올릴 수 있어요", 413);
    return jsonError("UNSUPPORTED_TYPE", "jpg·png·webp 이미지만 올릴 수 있어요", 415);
  }

  const key = `products/${ulid()}.${valid.ext}`;
  await ctx.env.IMAGES_R2.put(key, file.stream(), {
    httpMetadata: { contentType: file.type },
  });
  return jsonOk({ key }, { status: 201 });
}
```

`src/app/api/v1/images/[...key]/route.ts`:

```ts
import { getEnv } from "@/lib/cf";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ key: string[] }> },
): Promise<Response> {
  const { key } = await params;
  const objectKey = key.join("/");
  const env = await getEnv();
  const object = await env.IMAGES_R2.get(objectKey);
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body as ReadableStream, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: object.httpEtag,
    },
  });
}
```

- [ ] **Step 4: 테스트 통과 + 전체 검증**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과. R2 실동작은 이 환경에서 검증 불가(workerd 크래시) — 배포 시 체크리스트로 HANDOFF에 이미 기록된 항목에 포함됨을 리포트에 명시.

- [ ] **Step 5: 커밋**

```bash
git add src/lib/upload.ts src/lib/cf.ts src/app/api/v1/admin/uploads src/app/api/v1/images tests/lib/upload.test.ts
git commit -m "feat: R2 이미지 업로드·서빙 (Workers 경유, 5MB 제한)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## 계획 범위 밖 (후속 계획서에서)

- **M1-B2 카탈로그 화면**: 어드민 UI(상품/브랜드/카테고리 관리) + 홈(SC-01)/PLP(SC-02)/PDP(SC-04, 구독 토글 제외)/검색 — 이 계획의 API가 확정된 뒤 별도 계획서로 작성
- 홈 큐레이션의 "동일 프로필군 구매 상위" 정렬 — M1-C(주문) 이후
- 구독 토글·구독가 표시 — M2
- Cloudflare Images 리사이징 — 배포 시 설정
- 상품 삭제(soft delete) — 주문 참조 무결성이 걸리므로 M1-C에서 정책과 함께
