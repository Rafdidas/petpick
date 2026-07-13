import { eq } from "drizzle-orm";
import { jsonOk, jsonError } from "@/lib/api";
import { requireUserContext } from "@/lib/handler";
import { users } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireUserContext(request);
  if (ctx instanceof Response) return ctx;

  const [row] = await ctx.db.select().from(users).where(eq(users.id, ctx.session.userId));
  if (!row || row.status === "withdrawn") {
    return jsonError("UNAUTHORIZED", "로그인이 필요해요", 401);
  }
  return jsonOk({ id: row.id, email: row.email, name: row.name, role: row.role });
}
