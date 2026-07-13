import { describe, it, expect } from "vitest";
import { createSession, getSession, deleteSession, SESSION_TTL_SECONDS } from "@/services/session";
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

  it("role 필드가 없으면 null을 반환한다", async () => {
    const kv = createFakeKv();
    await kv.put("session:norole", JSON.stringify({ userId: "u1" }));
    expect(await getSession(kv, "norole")).toBeNull();
  });

  it("role이 유효하지 않으면 null을 반환한다", async () => {
    const kv = createFakeKv();
    await kv.put("session:badrole", JSON.stringify({ userId: "u1", role: "superadmin" }));
    expect(await getSession(kv, "badrole")).toBeNull();
  });
});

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
