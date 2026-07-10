import { jsonError } from "@/lib/api";
import { getEnv, SESSION_COOKIE } from "@/lib/cf";
import { getSession, type SessionData, type SessionStore } from "@/services/session";

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=") || null;
  }
  return null;
}

export async function getSessionFromRequest(
  kv: SessionStore,
  request: Request,
): Promise<SessionData | null> {
  const token = parseCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) return null;
  return getSession(kv, token);
}

// 실패 시 에러 Response를 반환한다. 사용 예:
//   const auth = await requireUser(request);
//   if (auth instanceof Response) return auth;
export async function requireUser(request: Request): Promise<SessionData | Response> {
  const env = await getEnv();
  const session = await getSessionFromRequest(env.SESSION_KV, request);
  if (!session) return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  return session;
}

export async function requireAdmin(request: Request): Promise<SessionData | Response> {
  const result = await requireUser(request);
  if (result instanceof Response) return result;
  if (result.role !== "admin") return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  return result;
}
