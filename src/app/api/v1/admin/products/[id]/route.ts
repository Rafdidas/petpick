import { eq } from "drizzle-orm";
import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { products, productOptions, productImages } from "@/db/schema";
import { productBaseObject, updateProduct, replaceProductImages } from "@/services/product";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const [product] = await ctx.db.select().from(products).where(eq(products.id, id));
  if (!product) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  const options = await ctx.db.select().from(productOptions).where(eq(productOptions.productId, id));
  const images = await ctx.db.select().from(productImages).where(eq(productImages.productId, id));
  return jsonOk({ ...product, options, images });
}

const patchSchema = z.object({
  base: productBaseObject.partial().optional(),
  imageKeys: z.array(z.string()).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);

  if (parsed.data.base) {
    const result = await updateProduct(ctx.db, id, parsed.data.base);
    if (!result.ok) {
      if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
      if (result.code === "SLUG_EXISTS") return jsonError("SLUG_EXISTS", "이미 있는 slug예요", 409);
      if (result.code === "PRICE_INVALID") return jsonError("PRICE_INVALID", "판매가는 정가 이하여야 해요", 400);
      return jsonError(result.code, "브랜드 또는 카테고리를 찾을 수 없어요", 404);
    }
  }
  if (parsed.data.imageKeys) {
    const result = await replaceProductImages(ctx.db, id, parsed.data.imageKeys);
    if (!result.ok) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  }
  return jsonOk({ updated: true });
}
