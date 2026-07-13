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
