import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { categoryInputSchema, createCategory, listCategoryTree } from "@/services/category";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  return jsonOk(await listCategoryTree(ctx.db));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = categoryInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createCategory(ctx.db, parsed.data);
  if (!result.ok) {
    if (result.code === "SLUG_EXISTS") return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
    return jsonError("INVALID_PARENT", "상위 카테고리가 올바르지 않아요", 400);
  }
  return jsonOk(result.category, { status: 201 });
}
