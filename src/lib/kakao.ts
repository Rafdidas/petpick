import type { KakaoProfile } from "@/services/auth";

export function buildKakaoAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL("https://kauth.kakao.com/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return url.toString();
}

// 인가 코드 → 토큰 → 사용자 정보. 실패 시 throw — 콜백 라우트에서 잡아 에러 리다이렉트.
export async function exchangeKakaoCode(
  clientId: string,
  redirectUri: string,
  code: string,
): Promise<KakaoProfile> {
  const tokenRes = await fetch("https://kauth.kakao.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
    }),
  });
  if (!tokenRes.ok) throw new Error(`kakao token exchange failed: ${tokenRes.status}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const meRes = await fetch("https://kapi.kakao.com/v2/user/me", {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  if (!meRes.ok) throw new Error(`kakao user fetch failed: ${meRes.status}`);
  const me = (await meRes.json()) as {
    id: number;
    kakao_account?: { email?: string; profile?: { nickname?: string } };
  };
  return {
    kakaoId: String(me.id),
    email: me.kakao_account?.email ?? null,
    nickname: me.kakao_account?.profile?.nickname ?? "카카오회원",
  };
}
