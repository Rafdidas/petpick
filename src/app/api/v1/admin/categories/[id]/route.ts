import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { categoryInputSchema, updateCategory } from "@/services/category";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = categoryInputSchema
    .pick({ name: true, slug: true, sortOrder: true })
    .partial()
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await updateCategory(ctx.db, id, parsed.data);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "카테고리를 찾을 수 없어요", 404);
    return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
  }
  return jsonOk(result.category);
}
