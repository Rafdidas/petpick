import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { login } from "@/services/auth";
import { createSession } from "@/services/session";

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await login(db, parsed.data.email, parsed.data.password);
  if (!result.ok) {
    if (result.code === "WITHDRAWN") {
      return jsonError("WITHDRAWN", "탈퇴한 계정이에요", 403);
    }
    return jsonError("INVALID_CREDENTIALS", "이메일 또는 비밀번호가 올바르지 않아요", 401);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = jsonOk(result.user);
  setSessionCookie(res, token);
  return res;
}
