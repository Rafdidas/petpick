import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import {
  createProduct,
  updateProduct,
  addOption,
  adjustStock,
  replaceProductImages,
  productCreateSchema,
} from "@/services/product";
import { createBrand, brandInputSchema } from "@/services/brand";
import { createCategory } from "@/services/category";
import { products, productOptions, productImages, stockHistories } from "@/db/schema";
import { createTestDb } from "../helpers/db";
import type { Db } from "@/db/index";

async function seed(db: Db) {
  const brand = await createBrand(db, brandInputSchema.parse({ name: "굿보이" }));
  const category = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
  if (!brand.ok || !category.ok) throw new Error("seed");
  return { brandId: brand.brand.id, categoryId: category.category.id };
}

function validInput(over: Record<string, unknown> = {}) {
  return {
    name: "연어 사료",
    slug: "salmon-feed",
    price: 30000,
    salePrice: 27000,
    targetSpecies: "dog",
    options: [
      { name: "2kg", extraPrice: 0, stock: 10, sortOrder: 0 },
      { name: "5kg", extraPrice: 15000, stock: 5, sortOrder: 1 },
    ],
    imageKeys: ["products/a.jpg", "products/b.jpg"],
    ...over,
  };
}

describe("createProduct", () => {
  it("상품+옵션+이미지를 함께 생성한다 (첫 이미지가 썸네일)", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const result = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const options = await db
      .select()
      .from(productOptions)
      .where(eq(productOptions.productId, result.productId));
    expect(options).toHaveLength(2);
    const images = await db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, result.productId));
    expect(images.find((i) => i.sortOrder === 0)?.isThumbnail).toBe(true);
    expect(images.find((i) => i.sortOrder === 1)?.isThumbnail).toBe(false);
  });

  it("slug 중복은 SLUG_EXISTS, 없는 브랜드는 BRAND_NOT_FOUND", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    expect(await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }))).toEqual({
      ok: false,
      code: "SLUG_EXISTS",
    });
    expect(
      await createProduct(
        db,
        productCreateSchema.parse({
          ...validInput({ slug: "other" }),
          brandId: "01X0000000000000000000000A",
          categoryId: ids.categoryId,
        }),
      ),
    ).toEqual({ ok: false, code: "BRAND_NOT_FOUND" });
  });
});

describe("productCreateSchema", () => {
  it("salePrice가 price보다 크면 거부한다", () => {
    expect(
      productCreateSchema.safeParse({
        ...validInput({ price: 1000, salePrice: 2000 }),
        brandId: "b",
        categoryId: "c",
      }).success,
    ).toBe(false);
  });

  it("옵션 없는 상품을 거부한다", () => {
    expect(
      productCreateSchema.safeParse({ ...validInput({ options: [] }), brandId: "b", categoryId: "c" })
        .success,
    ).toBe(false);
  });
});

describe("adjustStock", () => {
  async function seedOption(db: Db, stock: number) {
    const ids = await seed(db);
    const created = await createProduct(
      db,
      productCreateSchema.parse({ ...validInput({ options: [{ name: "기본", extraPrice: 0, stock, sortOrder: 0 }] }), ...ids }),
    );
    if (!created.ok) throw new Error("seed");
    const [option] = await db
      .select()
      .from(productOptions)
      .where(eq(productOptions.productId, created.productId));
    return option;
  }

  it("입고(+)와 차감(-)이 재고에 반영되고 이력이 남는다", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 10);
    const up = await adjustStock(db, option.id, 5, "admin_adjust");
    expect(up).toEqual({ ok: true, stock: 15 });
    const down = await adjustStock(db, option.id, -3, "admin_adjust", "manual");
    expect(down).toEqual({ ok: true, stock: 12 });
    const histories = await db
      .select()
      .from(stockHistories)
      .where(eq(stockHistories.productOptionId, option.id));
    expect(histories.map((h) => h.delta).sort()).toEqual([-3, 5]);
  });

  it("재고를 음수로 만드는 차감은 INSUFFICIENT_STOCK (재고 불변)", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 2);
    expect(await adjustStock(db, option.id, -5, "admin_adjust")).toEqual({
      ok: false,
      code: "INSUFFICIENT_STOCK",
    });
    const [row] = await db.select().from(productOptions).where(eq(productOptions.id, option.id));
    expect(row.stock).toBe(2);
  });

  it("delta 0은 INVALID_DELTA, 없는 옵션은 NOT_FOUND", async () => {
    const db = createTestDb();
    const option = await seedOption(db, 2);
    expect(await adjustStock(db, option.id, 0, "admin_adjust")).toEqual({ ok: false, code: "INVALID_DELTA" });
    expect(await adjustStock(db, "01X0000000000000000000000A", 1, "admin_adjust")).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
  });
});

describe("updateProduct / addOption / replaceProductImages", () => {
  it("기본 필드 수정과 옵션 추가, 이미지 교체가 동작한다", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { salePrice: 25000, status: "soldout" })).toEqual({ ok: true });
    expect(await updateProduct(db, "01X0000000000000000000000A", { salePrice: 1 })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });

    const added = await addOption(db, created.productId, { name: "10kg", extraPrice: 30000, stock: 3, sortOrder: 2 });
    expect(added.ok).toBe(true);

    expect(await replaceProductImages(db, created.productId, ["products/new.jpg"])).toEqual({ ok: true });
    const images = await db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, created.productId));
    expect(images).toHaveLength(1);
    expect(images[0].isThumbnail).toBe(true);
  });

  it("salePrice를 기존 price보다 높게 수정하면 PRICE_INVALID (DB 값 불변)", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { salePrice: 999999 })).toEqual({
      ok: false,
      code: "PRICE_INVALID",
    });
    const [row] = await db.select().from(products).where(eq(products.id, created.productId));
    expect(row.salePrice).toBe(27000);
  });

  it("price를 기존 salePrice보다 낮게 수정하면 PRICE_INVALID", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { price: 500 })).toEqual({
      ok: false,
      code: "PRICE_INVALID",
    });
  });

  it("price와 salePrice를 함께 유효한 조합으로 낮추면 성공한다", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { price: 20000, salePrice: 18000 })).toEqual({
      ok: true,
    });
  });

  it("가격이 아닌 필드만 수정하는 경우 기존 가격 불변식과 무관하게 성공한다", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { status: "soldout" })).toEqual({ ok: true });
  });

  it("존재하지 않는 brandId로 수정하면 BRAND_NOT_FOUND", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { brandId: "01X0000000000000000000000A" })).toEqual({
      ok: false,
      code: "BRAND_NOT_FOUND",
    });
  });

  it("존재하지 않는 categoryId로 수정하면 CATEGORY_NOT_FOUND", async () => {
    const db = createTestDb();
    const ids = await seed(db);
    const created = await createProduct(db, productCreateSchema.parse({ ...validInput(), ...ids }));
    if (!created.ok) throw new Error("seed");

    expect(await updateProduct(db, created.productId, { categoryId: "01X0000000000000000000000A" })).toEqual({
      ok: false,
      code: "CATEGORY_NOT_FOUND",
    });
  });
});
