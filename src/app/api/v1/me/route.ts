import { eq } from "drizzle-orm";
import { jsonOk, jsonError } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { users } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if (auth instanceof Response) return auth;

  const env = await getEnv();
  const db = createDb(env.DB);
  const [row] = await db.select().from(users).where(eq(users.id, auth.userId));
  if (!row || row.status === "withdrawn") {
    return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  }
  return jsonOk({ id: row.id, email: row.email, name: row.name, role: row.role });
}
