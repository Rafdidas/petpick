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
