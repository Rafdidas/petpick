import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import { brands, categories, products, productOptions } from "@/db/schema";
import { createTestDb } from "../helpers/db";

describe("카탈로그 스키마", () => {
  it("브랜드→카테고리→상품→옵션을 연결해 저장할 수 있다", async () => {
    const db = createTestDb();
    const [brand] = await db.insert(brands).values({ name: "펫브랜드" }).returning();
    const [cat] = await db.insert(categories).values({ name: "사료", slug: "feed" }).returning();
    const [product] = await db
      .insert(products)
      .values({
        brandId: brand.id,
        categoryId: cat.id,
        name: "연어 사료 2kg",
        slug: "salmon-feed-2kg",
        price: 30000,
        salePrice: 27000,
      })
      .returning();
    await db.insert(productOptions).values({ productId: product.id, name: "기본", stock: 10 });

    const [row] = await db.select().from(products).where(eq(products.slug, "salmon-feed-2kg"));
    expect(row.status).toBe("selling");
    expect(row.targetSpecies).toBe("all");
    expect(row.id).toHaveLength(26);
  });

  it("상품 slug unique 제약이 동작한다", async () => {
    const db = createTestDb();
    const [brand] = await db.insert(brands).values({ name: "b" }).returning();
    const [cat] = await db.insert(categories).values({ name: "c", slug: "c" }).returning();
    const base = { brandId: brand.id, categoryId: cat.id, price: 1000, salePrice: 1000 };
    await db.insert(products).values({ ...base, name: "a", slug: "dup" });
    await expect(db.insert(products).values({ ...base, name: "b", slug: "dup" })).rejects.toThrow();
  });
});
