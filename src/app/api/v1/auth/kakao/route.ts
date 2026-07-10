import { buildKakaoAuthorizeUrl } from "@/lib/kakao";

export async function GET(request: Request): Promise<Response> {
  const clientId = process.env.KAKAO_REST_API_KEY;
  const redirectUri = process.env.KAKAO_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return Response.json(
      { error: { code: "NOT_CONFIGURED", message: "카카오 로그인이 아직 설정되지 않았어요" } },
      { status: 503 },
    );
  }
  const state = crypto.randomUUID();
  const res = new Response(null, {
    status: 302,
    headers: { Location: buildKakaoAuthorizeUrl(clientId, redirectUri, state) },
  });
  res.headers.append(
    "Set-Cookie",
    `pp_oauth_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=300`,
  );
  return res;
}
