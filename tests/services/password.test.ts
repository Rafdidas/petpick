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
