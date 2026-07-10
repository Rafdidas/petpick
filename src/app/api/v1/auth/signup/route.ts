import { jsonOk, jsonError } from "@/lib/api";
import { getEnv, setSessionCookie } from "@/lib/cf";
import { createDb } from "@/db/index";
import { signup, signupInputSchema } from "@/services/auth";
import { createSession } from "@/services/session";

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const parsed = signupInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  }

  const env = await getEnv();
  const db = createDb(env.DB);
  const result = await signup(db, parsed.data);
  if (!result.ok) {
    return jsonError("EMAIL_EXISTS", "이미 가입된 이메일이에요", 409);
  }

  const token = await createSession(env.SESSION_KV, {
    userId: result.user.id,
    role: result.user.role,
  });
  const res = jsonOk(result.user, { status: 201 });
  setSessionCookie(res, token);
  return res;
}
