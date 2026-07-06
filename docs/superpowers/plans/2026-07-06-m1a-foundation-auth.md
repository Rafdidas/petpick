# M1-A 기반·인증 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 테스트 인프라 + 회원 도메인 DB 스키마 + 자체 세션 인증(이메일/비밀번호 + 카카오 OAuth) + 로그인·가입 화면을 구축한다.

**Architecture:** 서비스 레이어(`src/services/`)는 DB/KV 인스턴스를 인자로 받는 순수 함수 집합으로 작성하고 단위 테스트로 커버한다. Route Handler(`src/app/api/v1/`)는 파싱·인증·응답만 담당하는 얇은 글루 코드다. 세션은 랜덤 토큰(httpOnly 쿠키) + KV 저장(TTL 30일 슬라이딩), JWT는 쓰지 않는다.

**Tech Stack:** Next.js 16 (App Router) · Drizzle ORM (D1/SQLite) · Vitest + better-sqlite3(인메모리 테스트 DB) · zod · ulidx · WebCrypto(PBKDF2)

## Global Constraints

- 근거 문서: `docs/superpowers/specs/2026-07-06-petpick-phase1-design.md`(설계서), `docs/superpowers/specs/2026-07-06-petpick-phase1-screens.md`(화면설계서), `docs/DESIGN.md`(디자인 시스템)
- API 응답 포맷: 성공 `{ data }` / 실패 `{ error: { code, message } }` (설계서 5장)
- id는 텍스트 ULID, 시각은 `*_at` INTEGER(unix epoch), 금액은 INTEGER(원) (설계서 4장)
- D1은 interactive transaction 미지원 — 다중 쓰기는 `dbBatch()` 헬퍼 사용 (설계서 9장)
- 스타일: SCSS + BEM, 모듈 CSS 금지. 모노크롬 토큰(`src/styles/abstracts/_variables.scss`)만 사용, 이모지 금지, radius 0/2/4만, 마이크로카피 `~요` 체 (docs/DESIGN.md)
- 카카오 동일 이메일 기존 계정 자동 통합 금지 — `EMAIL_CONFLICT` 처리 (설계서 9장 인증·보안)
- 세션 쿠키 이름 `pp_session`: httpOnly·Secure·SameSite=Lax·Path=/·30일
- 이 환경에서는 workerd(Miniflare)가 크래시하므로(HANDOFF.md 4장) 테스트는 workerd에 의존하지 않는다 — 서비스 레이어는 better-sqlite3 인메모리로 테스트, Route Handler는 타입체크+빌드로 검증
- 커밋 메시지는 한국어 conventional commits, 마지막에 `Co-Authored-By: Claude <noreply@anthropic.com>` 줄 추가
- 각 태스크 완료 시점에 `npm run lint`와 `npx tsc --noEmit`이 에러 0이어야 한다

## 파일 구조 (이 계획서가 만들거나 수정하는 것)

```
vitest.config.ts                      # 신규 — 테스트 설정 (@ alias)
src/lib/api.ts                        # 신규 — jsonOk/jsonError 응답 헬퍼
src/lib/cf.ts                         # 신규 — Cloudflare env(DB·KV) 접근
src/lib/auth.ts                       # 신규 — getSessionUser/requireUser/requireAdmin
src/lib/kakao.ts                      # 신규 — 카카오 OAuth HTTP 클라이언트 (mock 가능한 얇은 레이어)
src/db/schema.ts                      # 수정 — users/user_agreements/pets/addresses 테이블
src/db/index.ts                       # 신규 — createDb, Db 타입
src/db/batch.ts                       # 신규 — dbBatch (D1 batch / 테스트 폴백)
src/db/migrations/0000_*.sql          # 생성 — drizzle-kit generate
src/services/password.ts              # 신규 — hashPassword/verifyPassword (PBKDF2)
src/services/session.ts               # 신규 — createSession/getSession/deleteSession
src/services/auth.ts                  # 신규 — signup/login/kakaoLogin
src/app/api/v1/auth/signup/route.ts   # 신규
src/app/api/v1/auth/login/route.ts    # 신규
src/app/api/v1/auth/logout/route.ts   # 신규
src/app/api/v1/auth/kakao/route.ts    # 신규
src/app/api/v1/auth/kakao/callback/route.ts # 신규
src/app/api/v1/me/route.ts            # 신규 — 인증 확인용
src/app/(shop)/login/page.tsx         # 신규 — SC-08
src/app/(shop)/signup/page.tsx        # 신규 — SC-09
src/components/auth/LoginForm.tsx     # 신규 — 클라이언트 컴포넌트
src/components/auth/SignupForm.tsx    # 신규 — 클라이언트 컴포넌트
src/styles/pages/auth.scss            # 신규 — 로그인/가입 화면 스타일
tests/helpers/db.ts                   # 신규 — 인메모리 테스트 DB
tests/helpers/kv.ts                   # 신규 — 인메모리 KV 페이크
tests/**/*.test.ts                    # 각 태스크의 테스트
```

---

### Task 1: 테스트 인프라 + API 응답 헬퍼

**Files:**
- Create: `vitest.config.ts`, `src/lib/api.ts`, `tests/lib/api.test.ts`
- Modify: `package.json` (deps + scripts)

**Interfaces:**
- Produces: `jsonOk<T>(data: T, init?: ResponseInit): Response`, `jsonError(code: string, message: string, status: number): Response` — 이후 모든 Route Handler가 사용

- [ ] **Step 1: 의존성 설치**

```bash
npm install zod ulidx
npm install -D vitest better-sqlite3 @types/better-sqlite3
```

Expected: 에러 없이 설치 완료. `node -e "const D=require('better-sqlite3'); new D(':memory:').close(); console.log('ok')"` 실행 시 `ok` 출력 (네이티브 프리빌드 확인 — 실패하면 `npm install -D better-sqlite3 --build-from-source` 재시도).

- [ ] **Step 2: vitest 설정 + npm script**

`vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
```

`package.json`의 scripts에 추가:

```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 3: 실패하는 테스트 작성**

`tests/lib/api.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { jsonOk, jsonError } from "@/lib/api";

describe("api helpers", () => {
  it("jsonOk은 { data } 포맷으로 감싼다", async () => {
    const res = jsonOk({ hello: "world" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { hello: "world" } });
  });

  it("jsonOk은 status 오버라이드를 지원한다", () => {
    expect(jsonOk({ id: "1" }, { status: 201 }).status).toBe(201);
  });

  it("jsonError는 { error: { code, message } } 포맷과 status를 반환한다", async () => {
    const res = jsonError("EMAIL_EXISTS", "이미 가입된 이메일이에요", 409);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: "EMAIL_EXISTS", message: "이미 가입된 이메일이에요" },
    });
  });
});
```

- [ ] **Step 4: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module '@/lib/api'` 또는 유사 오류

- [ ] **Step 5: 구현**

`src/lib/api.ts`:

```ts
export function jsonOk<T>(data: T, init?: ResponseInit): Response {
  return Response.json({ data }, { status: 200, ...init });
}

export function jsonError(code: string, message: string, status: number): Response {
  return Response.json({ error: { code, message } }, { status });
}
```

- [ ] **Step 6: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (3 passed)

- [ ] **Step 7: 린트·타입체크 후 커밋**

```bash
npm run lint && npx tsc --noEmit
git add vitest.config.ts src/lib/api.ts tests/lib/api.test.ts package.json package-lock.json
git commit -m "test: Vitest 인프라 및 API 응답 헬퍼 추가

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 2: 회원 도메인 DB 스키마 + 테스트 DB 헬퍼

**Files:**
- Modify: `src/db/schema.ts` (자리표시자 → 실제 테이블)
- Create: `src/db/index.ts`, `src/db/batch.ts`, `tests/helpers/db.ts`, `tests/db/schema.test.ts`
- 생성됨: `src/db/migrations/0000_*.sql` (drizzle-kit)

**Interfaces:**
- Produces:
  - `schema.users`, `schema.userAgreements`, `schema.pets`, `schema.addresses` (Drizzle 테이블)
  - `createDb(d1: D1Database): Db`, `type Db` — 모든 서비스 함수의 첫 인자 타입
  - `dbBatch(db: Db, stmts: BatchStmt[]): Promise<unknown[]>` — 다중 쓰기 원자 실행
  - `createTestDb(): Db` (tests/helpers/db.ts) — 마이그레이션 적용된 인메모리 DB

- [ ] **Step 1: 스키마 작성**

`src/db/schema.ts` (전체 교체):

```ts
// Drizzle 스키마 단일 소스. Next.js API 라우트와 workers/cron이 모두 이 파일을 import한다.
// 테이블 정의 근거: docs/superpowers/specs/2026-07-06-petpick-phase1-design.md 4장
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";

const id = (name = "id") =>
  text(name)
    .primaryKey()
    .$defaultFn(() => ulid());

const createdAt = () =>
  integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date());

// ── 회원 ──────────────────────────────────────────────

export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"), // 소셜 전용 가입 시 null
  name: text("name").notNull(),
  phone: text("phone"),
  kakaoId: text("kakao_id").unique(),
  gradeId: text("grade_id"), // grades 테이블은 M3에서 생성 — FK도 그때 연결
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  status: text("status", { enum: ["active", "dormant", "withdrawn"] })
    .notNull()
    .default("active"),
  createdAt: createdAt(),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});

export const userAgreements = sqliteTable(
  "user_agreements",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: text("type", { enum: ["tos", "privacy", "marketing"] }).notNull(),
    agreed: integer("agreed", { mode: "boolean" }).notNull(),
    agreedAt: integer("agreed_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("idx_user_agreements_user").on(t.userId)],
);

export const pets = sqliteTable(
  "pets",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    species: text("species", { enum: ["dog", "cat"] }).notNull(),
    breed: text("breed"),
    birthDate: text("birth_date"), // YYYY-MM
    weightG: integer("weight_g"),
    neutered: integer("neutered", { mode: "boolean" }),
    notes: text("notes"),
    isPrimary: integer("is_primary", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("idx_pets_user").on(t.userId)],
);

export const addresses = sqliteTable(
  "addresses",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    recipient: text("recipient").notNull(),
    phone: text("phone").notNull(),
    postcode: text("postcode").notNull(),
    addr1: text("addr1").notNull(),
    addr2: text("addr2"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("idx_addresses_user").on(t.userId)],
);
```

- [ ] **Step 2: DB 클라이언트 + dbBatch 작성**

`src/db/index.ts`:

```ts
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema";

export type Db = DrizzleD1Database<typeof schema>;

export function createDb(d1: D1Database): Db {
  return drizzle(d1, { schema });
}
```

`src/db/batch.ts`:

```ts
import type { Db } from "./index";

// D1 batch에 넘길 수 있는 것: 아직 실행되지 않은 drizzle 쿼리 빌더 (thenable)
type BatchStmt = { then: (...args: never[]) => unknown };

// D1은 interactive transaction이 없어 다중 쓰기는 batch(원자적)로 실행한다.
// 테스트 환경(better-sqlite3 드라이버)에는 batch가 없으므로 순차 실행으로 폴백한다.
export async function dbBatch(db: Db, stmts: BatchStmt[]): Promise<unknown[]> {
  if (stmts.length === 0) return [];
  const maybeBatch = (db as { batch?: (s: unknown[]) => Promise<unknown[]> }).batch;
  if (typeof maybeBatch === "function") {
    return maybeBatch.call(db, stmts);
  }
  const results: unknown[] = [];
  for (const stmt of stmts) {
    results.push(await stmt);
  }
  return results;
}
```

`workers/cron/src/index.ts`의 스키마 주석은 그대로 두어도 된다(스키마 파일 경로 변화 없음).

- [ ] **Step 3: 마이그레이션 생성**

Run: `npm run db:generate`
Expected: `src/db/migrations/0000_<이름>.sql` 생성, users/user_agreements/pets/addresses CREATE TABLE 포함. 생성된 SQL을 열어 4개 테이블·unique(email, kakao_id)·인덱스 3개가 있는지 눈으로 확인.

- [ ] **Step 4: 테스트 DB 헬퍼 + 실패하는 테스트 작성**

`tests/helpers/db.ts`:

```ts
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "@/db/schema";
import type { Db } from "@/db/index";

// better-sqlite3 인메모리 DB에 실제 마이그레이션을 적용해 반환한다.
// D1과 드라이버는 다르지만 쿼리 인터페이스가 같아 서비스 레이어 테스트에 사용한다.
export function createTestDb(): Db {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: "src/db/migrations" });
  return db as unknown as Db;
}
```

`tests/db/schema.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { users, userAgreements } from "@/db/schema";
import { dbBatch } from "@/db/batch";
import { createTestDb } from "../helpers/db";

describe("회원 도메인 스키마", () => {
  it("users에 insert하면 ULID id와 created_at이 자동 생성된다", async () => {
    const db = createTestDb();
    await db.insert(users).values({ email: "a@b.com", name: "테스터" });
    const [row] = await db.select().from(users).where(eq(users.email, "a@b.com"));
    expect(row.id).toHaveLength(26); // ULID
    expect(row.role).toBe("user");
    expect(row.status).toBe("active");
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it("email unique 제약이 동작한다", async () => {
    const db = createTestDb();
    await db.insert(users).values({ email: "dup@b.com", name: "a" });
    await expect(
      db.insert(users).values({ email: "dup@b.com", name: "b" }),
    ).rejects.toThrow();
  });

  it("dbBatch는 여러 쓰기를 실행한다 (테스트 환경 폴백 경로)", async () => {
    const db = createTestDb();
    await db.insert(users).values({ id: "01USER0000000000000000000A", email: "c@d.com", name: "c" });
    await dbBatch(db, [
      db.insert(userAgreements).values({ userId: "01USER0000000000000000000A", type: "tos", agreed: true }),
      db.insert(userAgreements).values({ userId: "01USER0000000000000000000A", type: "privacy", agreed: true }),
    ]);
    const rows = await db.select().from(userAgreements);
    expect(rows).toHaveLength(2);
  });
});
```

- [ ] **Step 5: 테스트 실행 → 통과 확인**

Run: `npm test`
Expected: PASS (기존 3 + 신규 3). 실패하면 스키마/마이그레이션/헬퍼를 수정한다 (스키마와 마이그레이션이 이 태스크의 구현이므로, 여기서는 테스트가 바로 통과하는 것이 정상).

- [ ] **Step 6: 린트·타입체크 후 커밋**

```bash
npm run lint && npx tsc --noEmit
git add src/db tests package.json
git rm --cached src/db/migrations/.gitkeep 2>/dev/null; rm -f src/db/migrations/.gitkeep
git add src/db/migrations
git commit -m "feat: 회원 도메인 DB 스키마 및 테스트 DB 인프라

users/user_agreements/pets/addresses 테이블, dbBatch 헬퍼,
better-sqlite3 인메모리 테스트 DB 헬퍼.

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 3: 비밀번호 해시 서비스 (PBKDF2)

**Files:**
- Create: `src/services/password.ts`, `tests/services/password.test.ts`

**Interfaces:**
- Produces: `hashPassword(password: string): Promise<string>` (포맷 `pbkdf2$<iter>$<saltB64>$<hashB64>`), `verifyPassword(password: string, stored: string): Promise<boolean>`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/password.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword } from "@/services/password";

describe("password service", () => {
  it("해시는 pbkdf2 포맷 문자열을 반환하고 원문과 다르다", async () => {
    const hash = await hashPassword("secret1234");
    expect(hash.startsWith("pbkdf2$")).toBe(true);
    expect(hash).not.toContain("secret1234");
  });

  it("같은 비밀번호도 매번 다른 해시(랜덤 salt)를 생성한다", async () => {
    const [a, b] = await Promise.all([hashPassword("x"), hashPassword("x")]);
    expect(a).not.toBe(b);
  });

  it("올바른 비밀번호는 검증에 성공한다", async () => {
    const hash = await hashPassword("secret1234");
    expect(await verifyPassword("secret1234", hash)).toBe(true);
  });

  it("틀린 비밀번호는 검증에 실패한다", async () => {
    const hash = await hashPassword("secret1234");
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("손상된 저장값은 false를 반환한다 (예외를 던지지 않음)", async () => {
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module '@/services/password'`

- [ ] **Step 3: 구현**

`src/services/password.ts`:

```ts
// PBKDF2(WebCrypto) — Cloudflare Workers와 Node 20+ 양쪽에서 동작한다.
// Workers의 PBKDF2 반복 한도(100k)에 맞춘 값. Argon2 도입 시 포맷 프리픽스로 구분.
const ITERATIONS = 100_000;
const KEY_LENGTH = 32;

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

function fromBase64(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "base64"));
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    KEY_LENGTH * 8,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations <= 0) return false;
  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64(parts[2]);
    expected = fromBase64(parts[3]);
  } catch {
    return false;
  }
  const actual = await pbkdf2(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  // 상수 시간 비교
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (password 5개 포함 전체 통과)

- [ ] **Step 5: 린트·타입체크 후 커밋**

```bash
npm run lint && npx tsc --noEmit
git add src/services/password.ts tests/services/password.test.ts
git commit -m "feat: PBKDF2 비밀번호 해시 서비스

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 4: 세션 서비스 (KV)

**Files:**
- Create: `src/services/session.ts`, `tests/helpers/kv.ts`, `tests/services/session.test.ts`

**Interfaces:**
- Produces:
  - `interface SessionStore { get(key: string): Promise<string | null>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>; delete(key: string): Promise<void>; }` — Cloudflare `KVNamespace`가 구조적으로 만족
  - `type SessionData = { userId: string; role: "user" | "admin" }`
  - `createSession(kv: SessionStore, data: SessionData): Promise<string>` — 토큰 반환
  - `getSession(kv: SessionStore, token: string): Promise<SessionData | null>` — 접근 시 TTL 슬라이딩 갱신
  - `deleteSession(kv: SessionStore, token: string): Promise<void>`
  - `SESSION_TTL_SECONDS = 2_592_000` (30일)
  - `createFakeKv()` (tests/helpers/kv.ts) — Map 기반 페이크

- [ ] **Step 1: KV 페이크 + 실패하는 테스트 작성**

`tests/helpers/kv.ts`:

```ts
import type { SessionStore } from "@/services/session";

export function createFakeKv(): SessionStore & { dump(): Map<string, string> } {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
    dump: () => store,
  };
}
```

`tests/services/session.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { createSession, getSession, deleteSession } from "@/services/session";
import { createFakeKv } from "../helpers/kv";

describe("session service", () => {
  it("세션 생성 후 토큰으로 조회할 수 있다", async () => {
    const kv = createFakeKv();
    const token = await createSession(kv, { userId: "u1", role: "user" });
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(await getSession(kv, token)).toEqual({ userId: "u1", role: "user" });
  });

  it("토큰은 매번 다르다", async () => {
    const kv = createFakeKv();
    const a = await createSession(kv, { userId: "u1", role: "user" });
    const b = await createSession(kv, { userId: "u1", role: "user" });
    expect(a).not.toBe(b);
  });

  it("없는 토큰은 null을 반환한다", async () => {
    const kv = createFakeKv();
    expect(await getSession(kv, "nope")).toBeNull();
  });

  it("삭제하면 조회되지 않는다", async () => {
    const kv = createFakeKv();
    const token = await createSession(kv, { userId: "u1", role: "admin" });
    await deleteSession(kv, token);
    expect(await getSession(kv, token)).toBeNull();
  });

  it("손상된 세션 값은 null을 반환한다", async () => {
    const kv = createFakeKv();
    await kv.put("session:bad", "not-json");
    expect(await getSession(kv, "bad")).toBeNull();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module '@/services/session'`

- [ ] **Step 3: 구현**

`src/services/session.ts`:

```ts
// 자체 세션: 랜덤 토큰 → KV(TTL 30일 슬라이딩). JWT 미사용 (설계서 9장).
export interface SessionStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export type SessionData = { userId: string; role: "user" | "admin" };

export const SESSION_TTL_SECONDS = 2_592_000; // 30일

const keyOf = (token: string) => `session:${token}`;

function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Buffer.from(bytes).toString("base64url");
}

export async function createSession(kv: SessionStore, data: SessionData): Promise<string> {
  const token = generateToken();
  await kv.put(keyOf(token), JSON.stringify(data), { expirationTtl: SESSION_TTL_SECONDS });
  return token;
}

export async function getSession(kv: SessionStore, token: string): Promise<SessionData | null> {
  const raw = await kv.get(keyOf(token));
  if (raw === null) return null;
  let data: SessionData;
  try {
    data = JSON.parse(raw) as SessionData;
  } catch {
    return null;
  }
  if (typeof data?.userId !== "string") return null;
  // 슬라이딩 TTL: 접근할 때마다 만료를 30일 뒤로 갱신
  await kv.put(keyOf(token), raw, { expirationTtl: SESSION_TTL_SECONDS });
  return data;
}

export async function deleteSession(kv: SessionStore, token: string): Promise<void> {
  await kv.delete(keyOf(token));
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (session 5개 포함 전체 통과)

- [ ] **Step 5: 린트·타입체크 후 커밋**

```bash
npm run lint && npx tsc --noEmit
git add src/services/session.ts tests/helpers/kv.ts tests/services/session.test.ts
git commit -m "feat: KV 기반 세션 서비스 (30일 슬라이딩 TTL)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 5: 회원가입 서비스 + API

**Files:**
- Create: `src/services/auth.ts`, `src/lib/cf.ts`, `src/app/api/v1/auth/signup/route.ts`, `tests/services/auth-signup.test.ts`

**Interfaces:**
- Consumes: `createTestDb`(Task 2), `hashPassword/verifyPassword`(Task 3), `dbBatch`(Task 2)
- Produces:
  - `type PublicUser = { id: string; email: string; name: string; role: "user" | "admin" }`
  - `type AuthResult = { ok: true; user: PublicUser } | { ok: false; code: "EMAIL_EXISTS" | "INVALID_CREDENTIALS" | "EMAIL_CONFLICT" | "WITHDRAWN" }`
  - `signupInputSchema` (zod), `type SignupInput`
  - `signup(db: Db, input: SignupInput): Promise<AuthResult>`
  - `getEnv(): Promise<{ DB: D1Database; SESSION_KV: KVNamespace }>` (src/lib/cf.ts)
  - `setSessionCookie(res: Response, token: string): void`, `clearSessionCookie(res: Response): void`, `SESSION_COOKIE = "pp_session"` (src/lib/cf.ts에 함께 둔다)

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/auth-signup.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { signup, signupInputSchema } from "@/services/auth";
import { users, userAgreements } from "@/db/schema";
import { createTestDb } from "../helpers/db";

// z.literal(true) 타입과 맞추기 위해 as const 필수 — 없으면 tsc가 boolean 확장으로 실패한다
const validInput = {
  email: "new@petpick.kr",
  password: "secret1234",
  name: "김펫픽",
  agreements: { tos: true as const, privacy: true as const, marketing: false },
};

describe("signup", () => {
  it("가입 성공 시 PublicUser를 반환하고 비밀번호는 해시로 저장된다", async () => {
    const db = createTestDb();
    const result = await signup(db, validInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.user.email).toBe("new@petpick.kr");
    const [row] = await db.select().from(users).where(eq(users.email, "new@petpick.kr"));
    expect(row.passwordHash).not.toBeNull();
    expect(row.passwordHash).not.toContain("secret1234");
  });

  it("필수 약관 동의 이력(tos·privacy)과 마케팅 선택값이 저장된다", async () => {
    const db = createTestDb();
    const result = await signup(db, validInput);
    if (!result.ok) throw new Error("signup failed");
    const rows = await db
      .select()
      .from(userAgreements)
      .where(eq(userAgreements.userId, result.user.id));
    const byType = Object.fromEntries(rows.map((r) => [r.type, r.agreed]));
    expect(byType).toEqual({ tos: true, privacy: true, marketing: false });
  });

  it("중복 이메일은 EMAIL_EXISTS를 반환한다", async () => {
    const db = createTestDb();
    await signup(db, validInput);
    const result = await signup(db, { ...validInput, name: "다른사람" });
    expect(result).toEqual({ ok: false, code: "EMAIL_EXISTS" });
  });
});

describe("signupInputSchema", () => {
  it("8자 미만 비밀번호를 거부한다", () => {
    expect(signupInputSchema.safeParse({ ...validInput, password: "short1" }).success).toBe(false);
  });

  it("필수 약관 미동의를 거부한다", () => {
    expect(
      signupInputSchema.safeParse({
        ...validInput,
        agreements: { tos: true, privacy: false, marketing: false },
      }).success,
    ).toBe(false);
  });

  it("잘못된 이메일 형식을 거부한다", () => {
    expect(signupInputSchema.safeParse({ ...validInput, email: "not-an-email" }).success).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module '@/services/auth'`

- [ ] **Step 3: 서비스 구현**

`src/services/auth.ts`:

```ts
import { z } from "zod";
import { eq } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Db } from "@/db/index";
import { dbBatch } from "@/db/batch";
import { users, userAgreements } from "@/db/schema";
import { hashPassword } from "@/services/password";

export type PublicUser = { id: string; email: string; name: string; role: "user" | "admin" };

export type AuthResult =
  | { ok: true; user: PublicUser }
  | { ok: false; code: "EMAIL_EXISTS" | "INVALID_CREDENTIALS" | "EMAIL_CONFLICT" | "WITHDRAWN" };

export const signupInputSchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8)
    .max(72)
    .regex(/[a-zA-Z]/)
    .regex(/[0-9]/),
  name: z.string().min(1).max(30),
  phone: z.string().regex(/^01[0-9]{8,9}$/).optional(),
  agreements: z.object({
    tos: z.literal(true), // 필수 약관 — 미동의 시 파싱 단계에서 거부
    privacy: z.literal(true),
    marketing: z.boolean(),
  }),
});

export type SignupInput = z.infer<typeof signupInputSchema>;

function toPublic(row: { id: string; email: string; name: string; role: "user" | "admin" }): PublicUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function signup(db: Db, input: SignupInput): Promise<AuthResult> {
  const [existing] = await db.select().from(users).where(eq(users.email, input.email));
  if (existing) return { ok: false, code: "EMAIL_EXISTS" };

  const userId = ulid();
  const passwordHash = await hashPassword(input.password);
  await dbBatch(db, [
    db.insert(users).values({
      id: userId,
      email: input.email,
      passwordHash,
      name: input.name,
      phone: input.phone,
    }),
    db.insert(userAgreements).values([
      { userId, type: "tos", agreed: true },
      { userId, type: "privacy", agreed: true },
      { userId, type: "marketing", agreed: input.agreements.marketing },
    ]),
  ]);
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return { ok: true, user: toPublic(row) };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (signup 6개 포함 전체 통과)

- [ ] **Step 5: Cloudflare env 헬퍼 + 쿠키 헬퍼 구현**

`src/lib/cf.ts`:

```ts
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SESSION_TTL_SECONDS } from "@/services/session";

export type AppEnv = { DB: D1Database; SESSION_KV: KVNamespace };

export async function getEnv(): Promise<AppEnv> {
  const { env } = await getCloudflareContext({ async: true });
  return env as unknown as AppEnv;
}

export const SESSION_COOKIE = "pp_session";

export function setSessionCookie(res: Response, token: string): void {
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
  );
}
```

D1Database/KVNamespace 전역 타입이 루트 tsconfig에 없으므로 `@cloudflare/workers-types`를 참조에 추가한다 — `tsconfig.json`의 `compilerOptions`에:

```json
"types": ["@cloudflare/workers-types", "node"]
```

(추가 후 `npx tsc --noEmit`으로 기존 코드가 깨지지 않는지 확인. `Response.json` 등 DOM lib와의 충돌이 나면 `types` 대신 `src/lib/cf.ts` 상단에 `/// <reference types="@cloudflare/workers-types" />`를 붙이는 방식으로 전환한다.)

- [ ] **Step 6: Route Handler 구현**

`src/app/api/v1/auth/signup/route.ts`:

```ts
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { signup, signupInputSchema } from "@/services/auth";
import { createSession } from "@/services/session";

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = signupInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  }

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await signup(db, parsed.data);
  if (!result.ok) {
    return jsonError("EMAIL_EXISTS", "이미 가입된 이메일이에요", 409);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = jsonOk(result.user, { status: 201 });
  setSessionCookie(res, token);
  return res;
}
```

- [ ] **Step 7: 빌드·린트·타입체크 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과 (build는 라우트가 정적 분석만 통과하면 됨)

```bash
git add src/services/auth.ts src/lib/cf.ts src/app/api/v1/auth tests/services/auth-signup.test.ts tsconfig.json
git commit -m "feat: 회원가입 서비스 및 API (약관 동의 이력 포함)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 6: 로그인·로그아웃 서비스 + API

**Files:**
- Modify: `src/services/auth.ts` (login 추가)
- Create: `src/app/api/v1/auth/login/route.ts`, `src/app/api/v1/auth/logout/route.ts`, `tests/services/auth-login.test.ts`

**Interfaces:**
- Consumes: `signup`(Task 5 — 테스트 셋업용), `verifyPassword`(Task 3), `deleteSession`(Task 4)
- Produces: `login(db: Db, email: string, password: string): Promise<AuthResult>`

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/auth-login.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { signup, login } from "@/services/auth";
import { users } from "@/db/schema";
import { createTestDb } from "../helpers/db";

const input = {
  email: "user@petpick.kr",
  password: "secret1234",
  name: "김펫픽",
  agreements: { tos: true as const, privacy: true as const, marketing: false },
};

describe("login", () => {
  it("올바른 이메일·비밀번호로 로그인된다", async () => {
    const db = createTestDb();
    await signup(db, input);
    const result = await login(db, input.email, input.password);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.user.email).toBe(input.email);
  });

  it("틀린 비밀번호는 INVALID_CREDENTIALS", async () => {
    const db = createTestDb();
    await signup(db, input);
    expect(await login(db, input.email, "wrongpass1")).toEqual({
      ok: false,
      code: "INVALID_CREDENTIALS",
    });
  });

  it("없는 이메일도 INVALID_CREDENTIALS (존재 여부 노출 금지)", async () => {
    const db = createTestDb();
    expect(await login(db, "ghost@petpick.kr", "whatever1")).toEqual({
      ok: false,
      code: "INVALID_CREDENTIALS",
    });
  });

  it("소셜 전용 계정(password_hash null)은 INVALID_CREDENTIALS", async () => {
    const db = createTestDb();
    await db.insert(users).values({ email: "kakao@petpick.kr", name: "카카오유저", kakaoId: "k1" });
    expect(await login(db, "kakao@petpick.kr", "whatever1")).toEqual({
      ok: false,
      code: "INVALID_CREDENTIALS",
    });
  });

  it("탈퇴 회원은 WITHDRAWN", async () => {
    const db = createTestDb();
    await signup(db, input);
    await db.update(users).set({ status: "withdrawn" }).where(eq(users.email, input.email));
    expect(await login(db, input.email, input.password)).toEqual({ ok: false, code: "WITHDRAWN" });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `login` export 없음

- [ ] **Step 3: login 구현**

`src/services/auth.ts`에 추가:

```ts
import { verifyPassword } from "@/services/password"; // 파일 상단 import에 병합

export async function login(db: Db, email: string, password: string): Promise<AuthResult> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  if (!row || row.passwordHash === null) return { ok: false, code: "INVALID_CREDENTIALS" };
  const valid = await verifyPassword(password, row.passwordHash);
  if (!valid) return { ok: false, code: "INVALID_CREDENTIALS" };
  if (row.status === "withdrawn") return { ok: false, code: "WITHDRAWN" };
  return { ok: true, user: toPublic(row) };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (login 5개 포함 전체 통과)

- [ ] **Step 5: Route Handler 구현**

`src/app/api/v1/auth/login/route.ts`:

```ts
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { login } from "@/services/auth";
import { createSession } from "@/services/session";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await login(db, parsed.data.email, parsed.data.password);
  if (!result.ok) {
    if (result.code === "WITHDRAWN") {
      return jsonError("WITHDRAWN", "탈퇴한 계정이에요", 403);
    }
    return jsonError("INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않아요", 401);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = jsonOk(result.user);
  setSessionCookie(res, token);
  return res;
}
```

`src/app/api/v1/auth/logout/route.ts`:

```ts
import { cookies } from "next/headers";
import { jsonOk } from "@/lib/api";
import { getEnv, clearSessionCookie, SESSION_COOKIE } from "@/lib/cf";
import { deleteSession } from "@/services/session";

export async function POST(): Promise<Response> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    const env = await getEnv();
    await deleteSession(env.SESSION_KV, token);
  }
  const res = jsonOk({ loggedOut: true });
  clearSessionCookie(res);
  return res;
}
```

- [ ] **Step 6: 빌드·린트·타입체크 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과

```bash
git add src/services/auth.ts src/app/api/v1/auth tests/services/auth-login.test.ts
git commit -m "feat: 로그인·로그아웃 서비스 및 API

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 7: 인증 헬퍼 + GET /api/v1/me

**Files:**
- Create: `src/lib/auth.ts`, `src/app/api/v1/me/route.ts`, `tests/lib/auth.test.ts`

**Interfaces:**
- Consumes: `getSession`(Task 4), `SESSION_COOKIE`(Task 5)
- Produces:
  - `getSessionFromRequest(kv: SessionStore, request: Request): Promise<SessionData | null>` — 쿠키 헤더 파싱 + KV 조회 (순수, 테스트 대상)
  - `requireUser(request: Request): Promise<SessionData | Response>` — 실패 시 401 Response 반환
  - `requireAdmin(request: Request): Promise<SessionData | Response>` — user면 403, 미인증이면 401

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/lib/auth.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { getSessionFromRequest } from "@/lib/auth";
import { createSession } from "@/services/session";
import { createFakeKv } from "../helpers/kv";

function reqWithCookie(cookie?: string): Request {
  return new Request("http://localhost/api/v1/me", {
    headers: cookie ? { cookie } : {},
  });
}

describe("getSessionFromRequest", () => {
  it("유효한 pp_session 쿠키로 세션을 찾는다", async () => {
    const kv = createFakeKv();
    const token = await createSession(kv, { userId: "u1", role: "user" });
    const session = await getSessionFromRequest(kv, reqWithCookie(`pp_session=${token}`));
    expect(session).toEqual({ userId: "u1", role: "user" });
  });

  it("다른 쿠키가 섞여 있어도 pp_session만 파싱한다", async () => {
    const kv = createFakeKv();
    const token = await createSession(kv, { userId: "u1", role: "admin" });
    const session = await getSessionFromRequest(
      kv,
      reqWithCookie(`_ga=abc; pp_session=${token}; theme=dark`),
    );
    expect(session?.role).toBe("admin");
  });

  it("쿠키가 없으면 null", async () => {
    const kv = createFakeKv();
    expect(await getSessionFromRequest(kv, reqWithCookie())).toBeNull();
  });

  it("만료·삭제된 토큰이면 null", async () => {
    const kv = createFakeKv();
    expect(await getSessionFromRequest(kv, reqWithCookie("pp_session=expired-token"))).toBeNull();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `Cannot find module '@/lib/auth'`

- [ ] **Step 3: 구현**

`src/lib/auth.ts`:

```ts
import { jsonError } from "@/lib/api";
import { getEnv, SESSION_COOKIE } from "@/lib/cf";
import { getSession, type SessionData, type SessionStore } from "@/services/session";

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=") || null;
  }
  return null;
}

export async function getSessionFromRequest(
  kv: SessionStore,
  request: Request,
): Promise<SessionData | null> {
  const token = parseCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) return null;
  return getSession(kv, token);
}

// 실패 시 에러 Response를 반환한다. 사용 예:
//   const auth = await requireUser(request);
//   if (auth instanceof Response) return auth;
export async function requireUser(request: Request): Promise<SessionData | Response> {
  const env = await getEnv();
  const session = await getSessionFromRequest(env.SESSION_KV, request);
  if (!session) return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  return session;
}

export async function requireAdmin(request: Request): Promise<SessionData | Response> {
  const result = await requireUser(request);
  if (result instanceof Response) return result;
  if (result.role !== "admin") return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  return result;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (auth 4개 포함 전체 통과)

- [ ] **Step 5: GET /api/v1/me 구현**

`src/app/api/v1/me/route.ts`:

```ts
import { eq } from "drizzle-orm";
import { jsonOk, jsonError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { users } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if (auth instanceof Response) return auth;

  const env = await getEnv();
  const db = createDb(env.DB);
  const [row] = await db.select().from(users).where(eq(users.id, auth.userId));
  if (!row || row.status === "withdrawn") {
    return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  }
  return jsonOk({ id: row.id, email: row.email, name: row.name, role: row.role });
}
```

- [ ] **Step 6: 빌드·린트·타입체크 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과

```bash
git add src/lib/auth.ts src/app/api/v1/me tests/lib/auth.test.ts
git commit -m "feat: 인증 헬퍼(requireUser/requireAdmin) 및 GET /api/v1/me

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 8: 카카오 OAuth

**Files:**
- Create: `src/lib/kakao.ts`, `src/app/api/v1/auth/kakao/route.ts`, `src/app/api/v1/auth/kakao/callback/route.ts`, `tests/services/auth-kakao.test.ts`
- Modify: `src/services/auth.ts` (kakaoLogin 추가)

**Interfaces:**
- Consumes: `dbBatch`(Task 2), `toPublic`·`AuthResult`(Task 5), `createSession`(Task 4), `setSessionCookie`(Task 5)
- Produces:
  - `type KakaoProfile = { kakaoId: string; email: string | null; nickname: string }`
  - `kakaoLogin(db: Db, profile: KakaoProfile): Promise<AuthResult>` — 기존 kakao_id면 로그인, 동일 이메일 기존 계정이면 `EMAIL_CONFLICT`, 신규면 가입(약관 tos/privacy 기록)
  - `buildKakaoAuthorizeUrl(clientId: string, redirectUri: string, state: string): string`
  - `exchangeKakaoCode(clientId: string, redirectUri: string, code: string): Promise<KakaoProfile>` (HTTP — 테스트에서 mock)
- 환경변수: `KAKAO_REST_API_KEY`, `KAKAO_REDIRECT_URI` (로컬은 `.dev.vars`, 배포는 `wrangler secret`/vars — `.dev.vars`는 이미 .gitignore에 있음)

- [ ] **Step 1: 실패하는 테스트 작성**

`tests/services/auth-kakao.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { signup, kakaoLogin } from "@/services/auth";
import { users, userAgreements } from "@/db/schema";
import { createTestDb } from "../helpers/db";
import { buildKakaoAuthorizeUrl } from "@/lib/kakao";

describe("kakaoLogin", () => {
  it("신규 카카오 사용자는 자동 가입된다 (password_hash null, 약관 기록)", async () => {
    const db = createTestDb();
    const result = await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [row] = await db.select().from(users).where(eq(users.kakaoId, "k123"));
    expect(row.passwordHash).toBeNull();
    const agreements = await db
      .select()
      .from(userAgreements)
      .where(eq(userAgreements.userId, row.id));
    expect(agreements.map((a) => a.type).sort()).toEqual(["marketing", "privacy", "tos"]);
  });

  it("기존 카카오 사용자는 재로그인된다 (중복 생성 없음)", async () => {
    const db = createTestDb();
    await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    const again = await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    expect(again.ok).toBe(true);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("동일 이메일의 이메일 가입 계정이 있으면 EMAIL_CONFLICT (자동 통합 금지)", async () => {
    const db = createTestDb();
    await signup(db, {
      email: "dup@petpick.kr",
      password: "secret1234",
      name: "기존회원",
      agreements: { tos: true, privacy: true, marketing: false },
    });
    const result = await kakaoLogin(db, { kakaoId: "k999", email: "dup@petpick.kr", nickname: "카카오" });
    expect(result).toEqual({ ok: false, code: "EMAIL_CONFLICT" });
  });

  it("이메일 미제공 카카오 계정도 가입된다 (대체 이메일 생성)", async () => {
    const db = createTestDb();
    const result = await kakaoLogin(db, { kakaoId: "k777", email: null, nickname: "이메일없음" });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(users).where(eq(users.kakaoId, "k777"));
    expect(row.email).toBe("kakao_k777@placeholder.petpick");
  });
});

describe("buildKakaoAuthorizeUrl", () => {
  it("client_id·redirect_uri·state를 포함한 인가 URL을 만든다", () => {
    const url = new URL(buildKakaoAuthorizeUrl("cid", "http://localhost:3000/cb", "st4te"));
    expect(url.origin + url.pathname).toBe("https://kauth.kakao.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/cb");
    expect(url.searchParams.get("state")).toBe("st4te");
    expect(url.searchParams.get("response_type")).toBe("code");
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `npm test`
Expected: FAIL — `kakaoLogin`, `@/lib/kakao` 없음

- [ ] **Step 3: kakaoLogin 서비스 구현**

`src/services/auth.ts`에 추가:

```ts
export type KakaoProfile = { kakaoId: string; email: string | null; nickname: string };

export async function kakaoLogin(db: Db, profile: KakaoProfile): Promise<AuthResult> {
  const [byKakao] = await db.select().from(users).where(eq(users.kakaoId, profile.kakaoId));
  if (byKakao) {
    if (byKakao.status === "withdrawn") return { ok: false, code: "WITHDRAWN" };
    return { ok: true, user: toPublic(byKakao) };
  }

  // 카카오가 이메일을 안 줄 수 있다 — 그 경우 충돌 불가능한 대체 이메일로 가입
  const email = profile.email ?? `kakao_${profile.kakaoId}@placeholder.petpick`;
  const [byEmail] = await db.select().from(users).where(eq(users.email, email));
  if (byEmail) {
    // 동일 이메일 기존 계정 자동 통합 금지 (설계서 9장) — 로그인 후 마이페이지에서 연동
    return { ok: false, code: "EMAIL_CONFLICT" };
  }

  const userId = ulid();
  await dbBatch(db, [
    db.insert(users).values({
      id: userId,
      email,
      kakaoId: profile.kakaoId,
      name: profile.nickname,
    }),
    // 카카오 가입도 약관 동의 이력 필수 — 로그인 버튼 하단 고지 문구로 동의 갈음 (SC-08)
    db.insert(userAgreements).values([
      { userId, type: "tos", agreed: true },
      { userId, type: "privacy", agreed: true },
      { userId, type: "marketing", agreed: false },
    ]),
  ]);
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return { ok: true, user: toPublic(row) };
}
```

- [ ] **Step 4: 카카오 HTTP 클라이언트 구현**

`src/lib/kakao.ts`:

```ts
import type { KakaoProfile } from "@/services/auth";

export function buildKakaoAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL("https://kauth.kakao.com/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

// 인가 코드 → 토큰 → 사용자 정보. 실패 시 throw — 콜백 라우트에서 잡아 에러 리다이렉트.
export async function exchangeKakaoCode(
  clientId: string,
  redirectUri: string,
  code: string,
): Promise<KakaoProfile> {
  const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
    }),
  });
  if (!tokenRes.ok) throw new Error(`kakao token exchange failed: ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!meRes.ok) throw new Error(`kakao user fetch failed: ${meRes.status}`);
  const me = (await meRes.json()) as {
    id: number;
    kakao_account?: { email?: string; profile?: { nickname?: string } };
  };
  return {
    kakaoId: String(me.id),
    email: me.kakao_account?.email ?? null,
    nickname: me.kakao_account?.profile?.nickname ?? "카카오회원",
  };
}
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `npm test`
Expected: PASS (kakao 5개 포함 전체 통과)

- [ ] **Step 6: Route Handler 2개 구현**

`src/app/api/v1/auth/kakao/route.ts`:

```ts
import { buildKakaoAuthorizeUrl } from "@/lib/kakao";

export async function GET(request: Request): Promise<Response> {
  const clientId = process.env.KAKAO_REST_API_KEY;
  const redirectUri = process.env.KAKAO_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return Response.json(
      { error: { code: "NOT_CONFIGURED", message: "카카오 로그인이 아직 설정되지 않았어요" } },
      { status: 503 },
    );
  }
  const state = crypto.randomUUID();
  const res = new Response(null, {
    status: 302,
    headers: { Location: buildKakaoAuthorizeUrl(clientId, redirectUri, state) },
  });
  res.headers.append(
    "Set-Cookie",
    `pp_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=300`,
  );
  return res;
}
```

`src/app/api/v1/auth/kakao/callback/route.ts`:

```ts
import { parseCookie } from "@/lib/auth";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { kakaoLogin } from "@/services/auth";
import { createSession } from "@/services/session";
import { exchangeKakaoCode } from "@/lib/kakao";

function redirectTo(path: string): Response {
  return new Response(null, { status: 302, headers: { Location: path } });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = parseCookie(request.headers.get("cookie"), "pp_oauth_state");
  if (!code || !state || state !== cookieState) {
    return redirectTo("/login?error=kakao");
  }

  const clientId = process.env.KAKAO_REST_API_KEY;
  const redirectUri = process.env.KAKAO_REDIRECT_URI;
  if (!clientId || !redirectUri) return redirectTo("/login?error=kakao");

  let profile;
  try {
    profile = await exchangeKakaoCode(clientId, redirectUri, code);
  } catch {
    return redirectTo("/login?error=kakao");
  }

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await kakaoLogin(db, profile);
  if (!result.ok) {
    // EMAIL_CONFLICT: 이미 이메일로 가입된 계정 — 이메일 로그인 유도 (SC-08)
    const reason = result.code === "EMAIL_CONFLICT" ? "email-exists" : "kakao";
    return redirectTo(`/login?error=${reason}`);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = redirectTo("/");
  setSessionCookie(res, token);
  return res;
}
```

- [ ] **Step 7: 빌드·린트·타입체크 후 커밋**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과

```bash
git add src/lib/kakao.ts src/services/auth.ts src/app/api/v1/auth/kakao tests/services/auth-kakao.test.ts
git commit -m "feat: 카카오 OAuth 로그인 (자동 통합 금지, EMAIL_CONFLICT 처리)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 9: 로그인·회원가입 화면 (SC-08 · SC-09)

**Files:**
- Create: `src/app/(shop)/login/page.tsx`, `src/app/(shop)/signup/page.tsx`, `src/components/auth/LoginForm.tsx`, `src/components/auth/SignupForm.tsx`, `src/styles/pages/auth.scss`
- 삭제: `src/components/.gitkeep` (첫 컴포넌트 생성)

**Interfaces:**
- Consumes: `POST /api/v1/auth/login`(Task 6), `POST /api/v1/auth/signup`(Task 5), `GET /api/v1/auth/kakao`(Task 8)의 요청/응답 포맷
- Produces: `/login`, `/signup` 페이지 (화면설계서 SC-08·SC-09)

- [ ] **Step 1: SCSS 작성**

`src/styles/pages/auth.scss`:

```scss
@use "../abstracts/variables" as *;
@use "../abstracts/mixins" as *;

.auth {
  max-width: 360px;
  margin-inline: auto;
  padding: $sp-margin $sp-page;

  &__logo {
    font-size: $text-card-title;
    font-weight: 800;
    text-align: center;
    margin-bottom: $sp-xl;
  }

  &__field {
    margin-bottom: $sp-base;
  }

  &__label {
    display: block;
    font-size: $text-caption;
    font-weight: 700;
    margin-bottom: $sp-xs;
  }

  &__input {
    width: 100%;
    height: 52px;
    padding: 0 $sp-base;
    border: 1px solid $color-hairline;
    border-radius: $radius-md;
    font-size: $text-body;

    &--error {
      border-color: $color-error;
    }
  }

  &__help {
    font-size: $text-product;
    color: $color-muted;
    margin-top: $sp-xs;
  }

  &__error {
    font-size: $text-caption;
    color: $color-error;
    margin-top: $sp-xs;
  }

  &__submit {
    width: 100%;
    height: 52px;
    background: $color-ink;
    color: $color-canvas;
    border-radius: $radius-sm;
    font-size: $text-body;
    font-weight: 700;
    margin-top: $sp-sm;

    &:disabled {
      opacity: 0.4;
    }
  }

  // 카카오 공식 버튼 컬러 — 모노크롬 시스템의 유일한 허용 예외 (화면설계서 SC-08)
  &__kakao {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 52px;
    background: #fee500;
    color: rgba(0, 0, 0, 0.85);
    border-radius: $radius-md;
    font-size: $text-body;
    font-weight: 700;
    margin-top: $sp-md;
  }

  &__notice {
    font-size: $text-product;
    color: $color-muted;
    margin-top: $sp-sm;
    line-height: 1.5;
  }

  &__links {
    display: flex;
    justify-content: center;
    gap: $sp-base;
    margin-top: $sp-lg;
    font-size: $text-cta;

    a {
      color: $color-muted;
    }
  }

  &__agreements {
    margin-block: $sp-base;
    display: flex;
    flex-direction: column;
    gap: $sp-sm;
  }

  &__agreement {
    display: flex;
    align-items: center;
    gap: $sp-sm;
    font-size: $text-cta;

    input {
      width: 18px;
      height: 18px;
      accent-color: $color-ink;
    }
  }
}
```

- [ ] **Step 2: 로그인 폼 컴포넌트**

`src/components/auth/LoginForm.tsx`:

```tsx
"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const ERROR_MESSAGES: Record<string, string> = {
  kakao: "카카오 로그인에 실패했어요. 다시 시도해 주세요",
  "email-exists": "이미 이메일로 가입된 계정이에요. 이메일로 로그인 후 연동할 수 있어요",
};

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(
    ERROR_MESSAGES[searchParams.get("error") ?? ""] ?? null,
  );
  const [pending, setPending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await fetch("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    setPending(false);
    if (res.ok) {
      router.push("/");
      router.refresh();
      return;
    }
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    setError(body?.error?.message ?? "로그인에 실패했어요");
  }

  return (
    <form className="auth__form" onSubmit={handleSubmit}>
      <div className="auth__field">
        <label className="auth__label" htmlFor="email">이메일</label>
        <input
          id="email"
          className="auth__input"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="password">비밀번호</label>
        <input
          id="password"
          className="auth__input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </div>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__submit" type="submit" disabled={pending}>
        로그인
      </button>
      <a className="auth__kakao" href="/api/v1/auth/kakao" role="button">
        카카오로 시작하기
      </a>
      <p className="auth__notice">
        카카오로 시작하면 이용약관과 개인정보처리방침에 동의한 것으로 봐요
      </p>
      <div className="auth__links">
        <a href="/signup">회원가입</a>
      </div>
    </form>
  );
}
```

- [ ] **Step 3: 가입 폼 컴포넌트**

`src/components/auth/SignupForm.tsx`:

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function SignupForm() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const [agreements, setAgreements] = useState({ tos: false, privacy: false, marketing: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const allChecked = agreements.tos && agreements.privacy && agreements.marketing;

  function toggleAll() {
    const next = !allChecked;
    setAgreements({ tos: next, privacy: next, marketing: next });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!agreements.tos || !agreements.privacy) {
      setError("필수 약관에 동의해 주세요");
      return;
    }
    setPending(true);
    setError(null);
    const res = await fetch("/api/v1/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, agreements }),
    });
    setPending(false);
    if (res.ok) {
      router.push("/");
      router.refresh();
      return;
    }
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    setError(body?.error?.message ?? "가입에 실패했어요");
  }

  return (
    <form className="auth__form" onSubmit={handleSubmit}>
      <div className="auth__field">
        <label className="auth__label" htmlFor="email">이메일</label>
        <input id="email" className="auth__input" type="email" value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" required />
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="password">비밀번호</label>
        <input id="password" className="auth__input" type="password" value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" required />
        <p className="auth__help">영문과 숫자를 포함해 8자 이상이어야 해요</p>
      </div>
      <div className="auth__field">
        <label className="auth__label" htmlFor="name">이름</label>
        <input id="name" className="auth__input" type="text" value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required />
      </div>
      <div className="auth__agreements">
        <label className="auth__agreement">
          <input type="checkbox" checked={allChecked} onChange={toggleAll} />
          전체 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.tos}
            onChange={(e) => setAgreements({ ...agreements, tos: e.target.checked })} />
          (필수) 이용약관 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.privacy}
            onChange={(e) => setAgreements({ ...agreements, privacy: e.target.checked })} />
          (필수) 개인정보 수집·이용 동의
        </label>
        <label className="auth__agreement">
          <input type="checkbox" checked={agreements.marketing}
            onChange={(e) => setAgreements({ ...agreements, marketing: e.target.checked })} />
          (선택) 마케팅 정보 수신 동의
        </label>
      </div>
      {error && <p className="auth__error" role="alert">{error}</p>}
      <button className="auth__submit" type="submit" disabled={pending}>
        가입하기
      </button>
      <div className="auth__links">
        <a href="/login">이미 계정이 있어요</a>
      </div>
    </form>
  );
}
```

- [ ] **Step 4: 페이지 작성**

`src/app/(shop)/login/page.tsx`:

```tsx
import { Suspense } from "react";
import LoginForm from "@/components/auth/LoginForm";
import "@/styles/pages/auth.scss";

// SC-08 로그인 (화면설계서 2장)
export default function LoginPage() {
  return (
    <main className="auth">
      <h1 className="auth__logo">펫픽</h1>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
```

`src/app/(shop)/signup/page.tsx`:

```tsx
import SignupForm from "@/components/auth/SignupForm";
import "@/styles/pages/auth.scss";

// SC-09 회원가입 (화면설계서 2장)
export default function SignupPage() {
  return (
    <main className="auth">
      <h1 className="auth__logo">회원가입</h1>
      <SignupForm />
    </main>
  );
}
```

- [ ] **Step 5: 빌드·수동 확인**

Run: `npm test && npm run lint && npx tsc --noEmit && npm run build`
Expected: 모두 통과. 빌드 라우트 목록에 `/login`, `/signup` 표시.

수동 스모크(가능한 환경에서): `npm run dev` 후 `/login`·`/signup` 렌더 확인 — 폼 레이아웃·에러 문구가 화면설계서 SC-08/09와 일치하는지. (이 환경에서는 workerd 크래시 로그가 떠도 페이지 렌더는 정상 — HANDOFF.md 4장)

- [ ] **Step 6: 커밋**

```bash
git rm --cached src/components/.gitkeep 2>/dev/null; rm -f src/components/.gitkeep
git add src/app/"(shop)"/login src/app/"(shop)"/signup src/components/auth src/styles/pages/auth.scss
git commit -m "feat: 로그인·회원가입 화면 (SC-08, SC-09)

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## 계획 범위 밖 (후속 계획서에서)

- M1-B: 브랜드·카테고리·상품 스키마 + 어드민 상품 관리 + PLP/PDP/홈
- M1-C: 장바구니·주문·토스 결제·shipment·클레임 + 어드민 주문 관리
- M1-D: 펫 프로필·배송지 API와 화면, 마이페이지, 알림 레이어, GNB/푸터
- 비밀번호 재설정(이메일 발송 의존 — M1-D 알림 레이어 이후)
- 카카오 계정 연동(마이페이지) — M1-D
- rate limiting(Cloudflare WAF 설정 — 코드 아님, 배포 시 체크리스트)
