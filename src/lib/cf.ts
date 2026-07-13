import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SESSION_TTL_SECONDS } from "@/services/session";

export type AppEnv = { DB: D1Database; SESSION_KV: KVNamespace; IMAGES_R2: R2Bucket };

export async function getEnv(): Promise<AppEnv> {
  const { env } = await getCloudflareContext({ async: true });
  return env as unknown as AppEnv;
}

export const SESSION_COOKIE = "pp_session";

export function setSessionCookie(res: Response, token: string): void {
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`,
  );
}

export function clearSessionCookie(res: Response): void {
  res.headers.append(
    "Set-Cookie",
    `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
  );
}
