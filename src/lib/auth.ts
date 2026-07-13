import { SESSION_COOKIE } from "@/lib/cf";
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
