import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Db } from "@/db/index";
import { dbBatch } from "@/db/batch";
import { brands, categories, products, productOptions, productImages, stockHistories } from "@/db/schema";

export const optionInputSchema = z.object({
  name: z.string().min(1).max(50),
  extraPrice: z.number().int().min(0).default(0),
  stock: z.number().int().min(0).default(0),
  sortOrder: z.number().int().default(0),
});

// refine 없는 순수 object — .partial()/.extend()가 필요한 곳(어드민 PATCH 등)은 이걸 쓴다
export const productBaseObject = z.object({
  brandId: z.string(),
  categoryId: z.string(),
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  price: z.number().int().min(0),
  salePrice: z.number().int().min(0),
  isSubscribable: z.boolean().default(false),
  subscriptionDiscountRate: z.number().int().min(0).max(10000).nullable().default(null),
  targetSpecies: z.enum(["dog", "cat", "all"]).default("all"),
  targetAge: z.enum(["puppy", "adult", "senior", "all"]).default("all"),
  targetWeightMinG: z.number().int().min(0).nullable().default(null),
  targetWeightMaxG: z.number().int().min(0).nullable().default(null),
  description: z.string().optional(),
  legalInfo: z.record(z.string(), z.string()).optional(), // 상품정보제공고시
  status: z.enum(["selling", "soldout", "hidden"]).default("selling"),
});

const salePriceRule = { fn: (v: { price: number; salePrice: number }) => v.salePrice <= v.price, msg: "판매가는 정가 이하여야 해요" };

export const productBaseSchema = productBaseObject.refine(salePriceRule.fn, { message: salePriceRule.msg });

export const productCreateSchema = productBaseObject
  .extend({
    options: z.array(optionInputSchema).min(1),
    imageKeys: z.array(z.string()).default([]),
  })
  .refine(salePriceRule.fn, { message: salePriceRule.msg });

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

function toRow(input: z.infer<typeof productBaseObject>) {
  const { legalInfo, ...rest } = input;
  return { ...rest, legalInfo: legalInfo ? JSON.stringify(legalInfo) : null };
}

export async function createProduct(
  db: Db,
  input: ProductCreateInput,
): Promise<
  { ok: true; productId: string } | { ok: false; code: "SLUG_EXISTS" | "BRAND_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
> {
  const [dup] = await db.select().from(products).where(eq(products.slug, input.slug));
  if (dup) return { ok: false, code: "SLUG_EXISTS" };
  const [brand] = await db.select().from(brands).where(eq(brands.id, input.brandId));
  if (!brand) return { ok: false, code: "BRAND_NOT_FOUND" };
  const [category] = await db.select().from(categories).where(eq(categories.id, input.categoryId));
  if (!category) return { ok: false, code: "CATEGORY_NOT_FOUND" };

  const productId = ulid();
  const { options, imageKeys, ...base } = input;
  const stmts: Parameters<typeof dbBatch>[1] = [
    db.insert(products).values({ id: productId, ...toRow(base) }),
    db.insert(productOptions).values(options.map((o) => ({ ...o, productId }))),
  ];
  if (imageKeys.length > 0) {
    stmts.push(
      db.insert(productImages).values(
        imageKeys.map((r2Key, i) => ({ productId, r2Key, sortOrder: i, isThumbnail: i === 0 })),
      ),
    );
  }
  await dbBatch(db, stmts);
  return { ok: true, productId };
}

export async function updateProduct(
  db: Db,
  id: string,
  patch: Partial<z.infer<typeof productBaseObject>>,
): Promise<
  | { ok: true }
  | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" | "PRICE_INVALID" | "BRAND_NOT_FOUND" | "CATEGORY_NOT_FOUND" }
> {
  const [existing] = await db.select().from(products).where(eq(products.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.slug && patch.slug !== existing.slug) {
    const [dup] = await db.select().from(products).where(eq(products.slug, patch.slug));
    if (dup) return { ok: false, code: "SLUG_EXISTS" };
  }
  if (patch.price !== undefined || patch.salePrice !== undefined) {
    const effectivePrice = patch.price ?? existing.price;
    const effectiveSalePrice = patch.salePrice ?? existing.salePrice;
    if (!salePriceRule.fn({ price: effectivePrice, salePrice: effectiveSalePrice })) {
      return { ok: false, code: "PRICE_INVALID" };
    }
  }
  if (patch.brandId !== undefined) {
    const [brand] = await db.select().from(brands).where(eq(brands.id, patch.brandId));
    if (!brand) return { ok: false, code: "BRAND_NOT_FOUND" };
  }
  if (patch.categoryId !== undefined) {
    const [category] = await db.select().from(categories).where(eq(categories.id, patch.categoryId));
    if (!category) return { ok: false, code: "CATEGORY_NOT_FOUND" };
  }
  const { legalInfo, ...rest } = patch;
  await db
    .update(products)
    .set({ ...rest, ...(legalInfo !== undefined ? { legalInfo: JSON.stringify(legalInfo) } : {}) })
    .where(eq(products.id, id));
  return { ok: true };
}

export async function addOption(
  db: Db,
  productId: string,
  input: z.infer<typeof optionInputSchema>,
): Promise<{ ok: true; optionId: string } | { ok: false; code: "NOT_FOUND" }> {
  const [product] = await db.select().from(products).where(eq(products.id, productId));
  if (!product) return { ok: false, code: "NOT_FOUND" };
  const [row] = await db.insert(productOptions).values({ ...input, productId }).returning();
  return { ok: true, optionId: row.id };
}

export async function updateOption(
  db: Db,
  optionId: string,
  patch: Partial<Pick<z.infer<typeof optionInputSchema>, "name" | "extraPrice" | "sortOrder">> & {
    status?: "active" | "hidden";
  },
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }> {
  const [row] = await db
    .update(productOptions)
    .set(patch)
    .where(eq(productOptions.id, optionId))
    .returning({ id: productOptions.id });
  return row ? { ok: true } : { ok: false, code: "NOT_FOUND" };
}

// 재고 변경의 유일한 경로. 조건부 원자 UPDATE로 음수 재고를 차단한다 (설계서 9장).
// 이력 기록은 UPDATE 성공 후 별도 쓰기 — D1 제약상 완전 원자는 아니지만
// 재고 값 자체의 정합성(음수 불가)은 UPDATE의 WHERE 조건이 보장한다.
export async function adjustStock(
  db: Db,
  optionId: string,
  delta: number,
  reason: "order" | "claim_restore" | "admin_adjust",
  refId?: string,
): Promise<
  { ok: true; stock: number } | { ok: false; code: "NOT_FOUND" | "INSUFFICIENT_STOCK" | "INVALID_DELTA" }
> {
  if (!Number.isInteger(delta) || delta === 0) return { ok: false, code: "INVALID_DELTA" };
  const [updated] = await db
    .update(productOptions)
    .set({ stock: sql`${productOptions.stock} + ${delta}` })
    .where(and(eq(productOptions.id, optionId), sql`${productOptions.stock} + ${delta} >= 0`))
    .returning({ stock: productOptions.stock });
  if (!updated) {
    const [exists] = await db.select().from(productOptions).where(eq(productOptions.id, optionId));
    return { ok: false, code: exists ? "INSUFFICIENT_STOCK" : "NOT_FOUND" };
  }
  await db.insert(stockHistories).values({ productOptionId: optionId, delta, reason, refId });
  return { ok: true, stock: updated.stock };
}

export async function replaceProductImages(
  db: Db,
  productId: string,
  keys: string[],
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" }> {
  const [product] = await db.select().from(products).where(eq(products.id, productId));
  if (!product) return { ok: false, code: "NOT_FOUND" };
  const stmts: Parameters<typeof dbBatch>[1] = [
    db.delete(productImages).where(eq(productImages.productId, productId)),
  ];
  if (keys.length > 0) {
    stmts.push(
      db.insert(productImages).values(
        keys.map((r2Key, i) => ({ productId, r2Key, sortOrder: i, isThumbnail: i === 0 })),
      ),
    );
  }
  await dbBatch(db, stmts);
  return { ok: true };
}
