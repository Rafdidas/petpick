import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { signup, kakaoLogin } from "@/services/auth";
import { users, userAgreements } from "@/db/schema";
import { createTestDb } from "../helpers/db";
import { buildKakaoAuthorizeUrl } from "@/lib/kakao";

describe("kakaoLogin", () => {
  it("신규 카카오 사용자는 자동 가입된다 (password_hash null, 약관 기록)", async () => {
    const db = createTestDb();
    const result = await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [row] = await db.select().from(users).where(eq(users.kakaoId, "k123"));
    expect(row.passwordHash).toBeNull();
    const agreements = await db
      .select()
      .from(userAgreements)
      .where(eq(userAgreements.userId, row.id));
    expect(agreements.map((a) => a.type).sort()).toEqual(["marketing", "privacy", "tos"]);
  });

  it("기존 카카오 사용자는 재로그인된다 (중복 생성 없음)", async () => {
    const db = createTestDb();
    await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    const again = await kakaoLogin(db, { kakaoId: "k123", email: "kakao@petpick.kr", nickname: "냥집사" });
    expect(again.ok).toBe(true);
    expect(await db.select().from(users)).toHaveLength(1);
  });

  it("동일 이메일의 이메일 가입 계정이 있으면 EMAIL_CONFLICT (자동 통합 금지)", async () => {
    const db = createTestDb();
    await signup(db, {
      email: "dup@petpick.kr",
      password: "secret1234",
      name: "기존회원",
      agreements: { tos: true, privacy: true, marketing: false },
    });
    const result = await kakaoLogin(db, { kakaoId: "k999", email: "dup@petpick.kr", nickname: "카카오" });
    expect(result).toEqual({ ok: false, code: "EMAIL_CONFLICT" });
  });

  it("이메일 미제공 카카오 계정도 가입된다 (대체 이메일 생성)", async () => {
    const db = createTestDb();
    const result = await kakaoLogin(db, { kakaoId: "k777", email: null, nickname: "이메일없음" });
    expect(result.ok).toBe(true);
    const [row] = await db.select().from(users).where(eq(users.kakaoId, "k777"));
    expect(row.email).toBe("kakao_k777@placeholder.petpick");
  });

  it("동시에 같은 kakao_id로 로그인하면 둘 다 성공하고 사용자는 하나만 생성된다 (throw 없음)", async () => {
    const db = createTestDb();
    // 두 kakaoLogin() 호출 모두 아직 아무도 insert하지 않은 시점에 byKakao 체크를
    // 통과할 수 있다 — SELECT-then-INSERT가 원자적이지 않기 때문. 이 테스트는
    // users.kakao_id의 unique 제약 위반이 kakaoLogin() 밖으로 새어나가지 않고
    // 정상 로그인 결과로 수렴하는지 검증한다.
    const profile = { kakaoId: "k555", email: "race@petpick.kr", nickname: "동시로그인" };
    const [first, second] = await Promise.all([kakaoLogin(db, profile), kakaoLogin(db, profile)]);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.user.id).toBe(second.user.id);

    const rows = await db.select().from(users).where(eq(users.kakaoId, "k555"));
    expect(rows).toHaveLength(1);
  });
});

describe("buildKakaoAuthorizeUrl", () => {
  it("client_id·redirect_uri·state를 포함한 인가 URL을 만든다", () => {
    const url = new URL(buildKakaoAuthorizeUrl("cid", "http://localhost:3000/cb", "st4te"));
    expect(url.origin + url.pathname).toBe("https://kauth.kakao.com/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:3000/cb");
    expect(url.searchParams.get("state")).toBe("st4te");
    expect(url.searchParams.get("response_type")).toBe("code");
  });
});
