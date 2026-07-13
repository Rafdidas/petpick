import { jsonError } from "@/lib/api";
import { getEnv, type AppEnv } from "@/lib/cf";
import { getSessionFromRequest } from "@/lib/auth";
import { createDb, type Db } from "@/db/index";
import { isActiveAdmin } from "@/services/auth";
import type { SessionData } from "@/services/session";

export type AuthedContext = { env: AppEnv; db: Db; session: SessionData };

// env를 한 번만 해석해 db·session과 함께 핸들러에 넘긴다. 사용 예:
//   const ctx = await requireUserContext(request);
//   if (ctx instanceof Response) return ctx;
export async function requireUserContext(request: Request): Promise<AuthedContext | Response> {
  const env = await getEnv();
  const session = await getSessionFromRequest(env.SESSION_KV, request);
  if (!session) return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  return { env, db: createDb(env.DB), session };
}

// 관리자 게이트: 세션 role 확인 후 DB의 role/status를 실시간 재확인한다.
export async function requireAdminContext(request: Request): Promise<AuthedContext | Response> {
  const ctx = await requireUserContext(request);
  if (ctx instanceof Response) return ctx;
  if (ctx.session.role !== "admin") return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  if (!(await isActiveAdmin(ctx.db, ctx.session.userId))) {
    return jsonError("FORBIDDEN", "접근 권한이 없어요", 403);
  }
  return ctx;
}
