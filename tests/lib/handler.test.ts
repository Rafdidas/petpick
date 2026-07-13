import { describe, it, expect, vi, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "../helpers/db";
import { createFakeKv } from "../helpers/kv";
import { createSession } from "@/services/session";
import { users } from "@/db/schema";
import type { Db } from "@/db/index";

// requireUserContext/requireAdminContext는 내부에서 getEnv()(Cloudflare 런타임 필요)와
// createDb(D1Database)(진짜 D1 바인딩 필요)를 호출한다. 테스트 환경엔 둘 다 없으므로
// @/lib/cf의 getEnv와 @/db/index의 createDb를 vi.doMock으로 대체해 각각
// 페이크 KV(createFakeKv)와 실제 better-sqlite3 기반 테스트 DB(createTestDb)를
// 반환하게 한다. vi.mock(최상위, hoisted)은 테스트마다 다른 db/kv 인스턴스를 넣기
// 어렵고 호이스팅 시점에 테스트 DB가 아직 준비되지 않아 충돌하므로, 대신
// vi.doMock(비호이스팅) + 매 테스트 vi.resetModules() 후 동적 import()로
// src/lib/handler.ts를 매번 새로 로드하는 방식을 쓴다. 이렇게 하면 테스트별로
// 독립된 DB/KV 상태를 가진 handler 모듈을 얻을 수 있다.
async function loadHandler(db: Db, kv: ReturnType<typeof createFakeKv>) {
  vi.doMock("@/lib/cf", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/cf")>();
    return {
      ...actual,
      getEnv: async () => ({ DB: {} as unknown as D1Database, SESSION_KV: kv }),
    };
  });
  vi.doMock("@/db/index", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/db/index")>();
    return {
      ...actual,
      // 실제 D1Database 인자는 무시하고 미리 만들어둔 테스트 DB를 그대로 반환한다.
      createDb: () => db,
    };
  });
  return import("@/lib/handler");
}

function reqWithCookie(token?: string): Request {
  return new Request("http://localhost/test", {
    headers: token ? { cookie: `pp_session=${token}` } : {},
  });
}

async function seedUser(db: Db, over: Partial<typeof users.$inferInsert>) {
  const [row] = await db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@t.kr`, name: "t", ...over })
    .returning();
  return row;
}

describe("requireUserContext / requireAdminContext", () => {
  beforeEach(() => {
    // 모듈 캐시를 비워야 다음 doMock이 적용된 새 handler 모듈을 다시 import한다.
    vi.resetModules();
  });

  it("pp_session 쿠키가 없으면 401을 반환한다", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    const { requireUserContext } = await loadHandler(db, kv);

    const res = await requireUserContext(reqWithCookie());

    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(401);
  });

  it("role: user DB 행에 대한 유효한 세션이면 AuthedContext를 반환한다", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    const row = await seedUser(db, { role: "user" });
    const token = await createSession(kv, { userId: row.id, role: "user" });
    const { requireUserContext } = await loadHandler(db, kv);

    const ctx = await requireUserContext(reqWithCookie(token));

    expect(ctx).not.toBeInstanceOf(Response);
    if (ctx instanceof Response) throw new Error("unreachable");
    expect(ctx.session.userId).toBe(row.id);
    expect(ctx.session.role).toBe("user");
    // 페이크가 아니라 실제로 넘겨준 테스트 DB가 그대로 쓰였는지도 확인한다.
    const [dbRow] = await ctx.db.select().from(users).where(eq(users.id, row.id));
    expect(dbRow.id).toBe(row.id);
  });

  it("세션 role이 user면 DB를 보기 전에 403을 반환한다 (세션 게이트)", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    // DB 상으로는 진짜 활성 admin이더라도, 세션에 캐시된 role이 user면
    // isActiveAdmin까지 갈 필요 없이 세션 체크에서 바로 막혀야 한다.
    const row = await seedUser(db, { role: "admin" });
    const token = await createSession(kv, { userId: row.id, role: "user" });
    const { requireAdminContext } = await loadHandler(db, kv);

    const res = await requireAdminContext(reqWithCookie(token));

    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(403);
  });

  it("[회귀] 세션은 admin이지만 DB에서 강등된 경우 403을 반환한다 (DB 재확인 게이트)", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    // 세션 생성 이후 DB에서 role이 user로 강등된 상황을 재현한다 (30일 슬라이딩
    // 세션이 캐시한 옛 role을 그대로 신뢰하면 안 되는 시나리오).
    const row = await seedUser(db, { role: "user" });
    const token = await createSession(kv, { userId: row.id, role: "admin" });
    const { requireAdminContext } = await loadHandler(db, kv);

    const res = await requireAdminContext(reqWithCookie(token));

    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(403);
  });

  it("[회귀] 세션은 admin이지만 DB에서 탈퇴 처리된 경우 403을 반환한다 (DB 재확인 게이트)", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    const row = await seedUser(db, { role: "admin" });
    await db.update(users).set({ status: "withdrawn" }).where(eq(users.id, row.id));
    const token = await createSession(kv, { userId: row.id, role: "admin" });
    const { requireAdminContext } = await loadHandler(db, kv);

    const res = await requireAdminContext(reqWithCookie(token));

    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(403);
  });

  it("세션과 DB 모두 role: admin, status: active면 AuthedContext를 반환한다", async () => {
    const db = createTestDb();
    const kv = createFakeKv();
    const row = await seedUser(db, { role: "admin" });
    const token = await createSession(kv, { userId: row.id, role: "admin" });
    const { requireAdminContext } = await loadHandler(db, kv);

    const ctx = await requireAdminContext(reqWithCookie(token));

    expect(ctx).not.toBeInstanceOf(Response);
    if (ctx instanceof Response) throw new Error("unreachable");
    expect(ctx.session.userId).toBe(row.id);
    expect(ctx.session.role).toBe("admin");
  });
});
