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
