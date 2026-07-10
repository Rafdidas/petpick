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
