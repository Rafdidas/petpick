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
