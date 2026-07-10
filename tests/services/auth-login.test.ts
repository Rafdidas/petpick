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
