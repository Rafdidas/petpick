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
