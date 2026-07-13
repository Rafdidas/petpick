import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { listProducts } from "@/services/catalog-query";
import { createProduct, productCreateSchema } from "@/services/product";

const querySchema = z.object({
  q: z.string().max(50).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("INVALID_QUERY", "검색 조건을 확인해 주세요", 400);
  return jsonOk(await listProducts(ctx.db, { ...parsed.data, includeHidden: true }));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = productCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createProduct(ctx.db, parsed.data);
  if (!result.ok) {
    if (result.code === "SLUG_EXISTS") return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
    return jsonError(result.code, "브랜드 또는 카테고리를 찾을 수 없어요", 404);
  }
  return jsonOk({ productId: result.productId }, { status: 201 });
}
