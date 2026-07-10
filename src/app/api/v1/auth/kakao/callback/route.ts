import { parseCookie } from "@/lib/auth";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { kakaoLogin } from "@/services/auth";
import { createSession } from "@/services/session";
import { exchangeKakaoCode } from "@/lib/kakao";

function redirectTo(path: string): Response {
  return new Response(null, { status: 302, headers: { Location: path } });
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = parseCookie(request.headers.get("cookie"), "pp_oauth_state");
  if (!code || !state || state !== cookieState) {
    return redirectTo("/login?error=kakao");
  }

  const clientId = process.env.KAKAO_REST_API_KEY;
  const redirectUri = process.env.KAKAO_REDIRECT_URI;
  if (!clientId || !redirectUri) return redirectTo("/login?error=kakao");

  let profile;
  try {
    profile = await exchangeKakaoCode(clientId, redirectUri, code);
  } catch {
    return redirectTo("/login?error=kakao");
  }

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await kakaoLogin(db, profile);
  if (!result.ok) {
    // EMAIL_CONFLICT: 이미 이메일로 가입된 계정 — 이메일 로그인 유도 (SC-08)
    const reason = result.code === "EMAIL_CONFLICT" ? "email-exists" : "kakao";
    return redirectTo(`/login?error=${reason}`);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = redirectTo("/");
  setSessionCookie(res, token);
  return res;
}
