import { describe, it, expect } from "vitest";
import { eq } from "drizzle-orm";
import {
  listProducts,
  getProductDetail,
  getHomeSections,
  resolveAgeGroup,
} from "@/services/catalog-query";
import { createBrand, brandInputSchema } from "@/services/brand";
import { createCategory } from "@/services/category";
import { createProduct, productCreateSchema } from "@/services/product";
import { products } from "@/db/schema";
import { createTestDb } from "../helpers/db";
import type { Db } from "@/db/index";

async function seedCatalog(db: Db) {
  const brand = await createBrand(db, brandInputSchema.parse({ name: "굿보이", shippingFee: 3000, freeShippingThreshold: 30000 }));
  const feed = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
  const toy = await createCategory(db, { name: "장난감", slug: "toy", parentId: null, sortOrder: 1 });
  if (!brand.ok || !feed.ok || !toy.ok) throw new Error("seed");

  const mk = (name: string, slug: string, over: Record<string, unknown>) =>
    createProduct(
      db,
      productCreateSchema.parse({
        brandId: brand.brand.id,
        categoryId: feed.category.id,
        name,
        slug,
        price: 10000,
        salePrice: 10000,
        options: [{ name: "기본", extraPrice: 0, stock: 5, sortOrder: 0 }],
        imageKeys: [`products/${slug}.jpg`],
        ...over,
      }),
    );

  await mk("강아지 사료", "dog-feed", { targetSpecies: "dog", salePrice: 9000 });
  await mk("고양이 사료", "cat-feed", { targetSpecies: "cat", salePrice: 8000 });
  await mk("공용 사료", "all-feed", { salePrice: 7000 });
  await mk("숨김 상품", "hidden-item", { status: "hidden" });
  await mk("퍼피 장난감", "puppy-toy", {
    categoryId: toy.category.id,
    targetSpecies: "dog",
    targetAge: "puppy",
    salePrice: 6000,
  });
  return { brandId: brand.brand.id };
}

describe("listProducts", () => {
  it("hidden은 제외되고 최신순(latest)으로 정렬된다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, {});
    expect(items.map((i) => i.slug)).toEqual(["puppy-toy", "all-feed", "cat-feed", "dog-feed"]);
    expect(items[0].brandName).toBe("굿보이");
    expect(items[0].thumbnailKey).toBe("products/puppy-toy.jpg");
  });

  it("species 필터는 해당 종 + all을 포함한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, { species: "cat" });
    expect(items.map((i) => i.slug).sort()).toEqual(["all-feed", "cat-feed"]);
  });

  it("카테고리 slug 필터가 동작한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, { categorySlug: "toy" });
    expect(items.map((i) => i.slug)).toEqual(["puppy-toy"]);
  });

  it("가격 오름차순 정렬 + 커서 페이지네이션", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const page1 = await listProducts(db, { sort: "price_asc", limit: 2 });
    expect(page1.items.map((i) => i.salePrice)).toEqual([6000, 7000]);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = await listProducts(db, { sort: "price_asc", limit: 2, cursor: page1.nextCursor! });
    expect(page2.items.map((i) => i.salePrice)).toEqual([8000, 9000]);
    expect(page2.nextCursor).toBeNull();
  });

  it("q 검색은 상품명·브랜드명 LIKE", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect((await listProducts(db, { q: "고양이" })).items.map((i) => i.slug)).toEqual(["cat-feed"]);
    expect((await listProducts(db, { q: "굿보이" })).items).toHaveLength(4);
  });

  it("includeHidden이면 hidden도 노출 (어드민)", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect((await listProducts(db, { includeHidden: true })).items).toHaveLength(5);
  });

  it("includeHidden 조회 시 hidden 상품의 status는 'hidden' 그대로 반환된다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const { items } = await listProducts(db, { includeHidden: true });
    const hidden = items.find((i) => i.slug === "hidden-item");
    expect(hidden).toBeDefined();
    expect(hidden!.status).toBe("hidden");
  });

  it("동일 salePrice 상품들은 커서 페이지네이션에서 중복·누락 없이 모두 조회된다", async () => {
    const db = createTestDb();
    const brand = await createBrand(db, brandInputSchema.parse({ name: "타이브랜드", shippingFee: 0, freeShippingThreshold: null }));
    const cat = await createCategory(db, { name: "간식", slug: "snack", parentId: null, sortOrder: 0 });
    if (!brand.ok || !cat.ok) throw new Error("seed");

    const mkTied = (name: string, slug: string) =>
      createProduct(
        db,
        productCreateSchema.parse({
          brandId: brand.brand.id,
          categoryId: cat.category.id,
          name,
          slug,
          price: 10000,
          salePrice: 10000,
          options: [{ name: "기본", extraPrice: 0, stock: 5, sortOrder: 0 }],
          imageKeys: [],
        }),
      );

    await mkTied("타이 상품 A", "tie-a");
    await mkTied("타이 상품 B", "tie-b");
    await mkTied("타이 상품 C", "tie-c");

    const page1 = await listProducts(db, { sort: "price_asc", limit: 2, categorySlug: "snack" });
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await listProducts(db, {
      sort: "price_asc",
      limit: 2,
      categorySlug: "snack",
      cursor: page1.nextCursor!,
    });
    expect(page2.items.length).toBeGreaterThan(0);

    const page1Ids = page1.items.map((i) => i.id);
    const page2Ids = page2.items.map((i) => i.id);
    const overlap = page1Ids.filter((id) => page2Ids.includes(id));
    expect(overlap).toEqual([]);

    const allIds = new Set([...page1Ids, ...page2Ids]);
    expect(allIds.size).toBe(3);
    const allSlugs = [...page1.items, ...page2.items].map((i) => i.slug).sort();
    expect(allSlugs).toEqual(["tie-a", "tie-b", "tie-c"]);
  });
});

describe("getProductDetail", () => {
  it("브랜드·카테고리·옵션·이미지를 조립하고 legalInfo를 파싱한다", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const detail = await getProductDetail(db, "dog-feed");
    expect(detail).not.toBeNull();
    expect(detail!.brand.name).toBe("굿보이");
    expect(detail!.brand.shippingFee).toBe(3000);
    expect(detail!.category.slug).toBe("feed");
    expect(detail!.options).toHaveLength(1);
    expect(detail!.images[0].r2Key).toBe("products/dog-feed.jpg");
  });

  it("hidden 상품과 없는 slug는 null", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    expect(await getProductDetail(db, "hidden-item")).toBeNull();
    expect(await getProductDetail(db, "nope")).toBeNull();
  });

  it("legalInfo가 유효한 JSON이면 파싱된 객체를 반환한다", async () => {
    const db = createTestDb();
    const { brandId } = await seedCatalog(db);
    const cat = await createCategory(db, { name: "간식2", slug: "snack2", parentId: null, sortOrder: 0 });
    if (!cat.ok) throw new Error("seed");
    const legalInfo = { 원산지: "국내산", 중량: "2kg" };
    const created = await createProduct(
      db,
      productCreateSchema.parse({
        brandId,
        categoryId: cat.category.id,
        name: "법정고시 상품",
        slug: "legal-info-item",
        price: 10000,
        salePrice: 10000,
        options: [{ name: "기본", extraPrice: 0, stock: 5, sortOrder: 0 }],
        imageKeys: [],
        legalInfo,
      }),
    );
    if (!created.ok) throw new Error("create");

    const detail = await getProductDetail(db, "legal-info-item");
    expect(detail).not.toBeNull();
    expect(detail!.legalInfo).toEqual(legalInfo);
  });

  it("legalInfo가 손상된 JSON이면 null로 안전하게 처리된다", async () => {
    const db = createTestDb();
    const { brandId } = await seedCatalog(db);
    const cat = await createCategory(db, { name: "간식3", slug: "snack3", parentId: null, sortOrder: 0 });
    if (!cat.ok) throw new Error("seed");
    const created = await createProduct(
      db,
      productCreateSchema.parse({
        brandId,
        categoryId: cat.category.id,
        name: "손상된 법정고시 상품",
        slug: "broken-legal-info-item",
        price: 10000,
        salePrice: 10000,
        options: [{ name: "기본", extraPrice: 0, stock: 5, sortOrder: 0 }],
        imageKeys: [],
      }),
    );
    if (!created.ok) throw new Error("create");
    await db.update(products).set({ legalInfo: "{not valid json" }).where(eq(products.id, created.productId));

    const detail = await getProductDetail(db, "broken-legal-info-item");
    expect(detail).not.toBeNull();
    expect(detail!.legalInfo).toBeNull();
  });
});

describe("resolveAgeGroup", () => {
  const now = new Date("2026-07-01");
  it("12개월 미만 puppy, 84개월 미만 adult, 이상 senior", () => {
    expect(resolveAgeGroup("2026-01", now)).toBe("puppy");
    expect(resolveAgeGroup("2023-06", now)).toBe("adult");
    expect(resolveAgeGroup("2018-01", now)).toBe("senior");
  });
  it("null·비정상 입력은 null", () => {
    expect(resolveAgeGroup(null, now)).toBeNull();
    expect(resolveAgeGroup("invalid", now)).toBeNull();
  });
});

describe("getHomeSections", () => {
  it("펫이 있으면 forPet은 종 필터 결과, 없으면 빈 배열", async () => {
    const db = createTestDb();
    await seedCatalog(db);
    const withPet = await getHomeSections(db, { species: "cat" });
    expect(withPet.forPet.map((i) => i.slug).sort()).toEqual(["all-feed", "cat-feed"]);
    expect(withPet.newest.length).toBeGreaterThan(0);
    expect(withPet.brands.map((b) => b.name)).toEqual(["굿보이"]);
    const noPet = await getHomeSections(db);
    expect(noPet.forPet).toEqual([]);
  });
});
