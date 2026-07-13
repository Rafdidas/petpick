import { and, asc, desc, eq, gt, gte, inArray, isNull, like, lt, lte, ne, or, type SQL } from "drizzle-orm";
import type { Db } from "@/db/index";
import { brands, categories, products, productImages, productOptions } from "@/db/schema";

export type ProductListItem = {
  id: string;
  slug: string;
  name: string;
  brandName: string;
  price: number;
  salePrice: number;
  status: "selling" | "soldout";
  thumbnailKey: string | null;
};

export type ListProductsParams = {
  categorySlug?: string;
  species?: "dog" | "cat";
  age?: "puppy" | "adult" | "senior";
  weightG?: number;
  q?: string;
  sort?: "latest" | "price_asc" | "price_desc";
  cursor?: string;
  limit?: number;
  includeHidden?: boolean;
};

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;

export async function listProducts(
  db: Db,
  params: ListProductsParams,
): Promise<{ items: ProductListItem[]; nextCursor: string | null }> {
  const limit = Math.min(params.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
  const sort = params.sort ?? "latest";
  const conds: SQL[] = [];

  if (!params.includeHidden) conds.push(ne(products.status, "hidden"));
  if (params.species) conds.push(inArray(products.targetSpecies, [params.species, "all"]));
  if (params.age) conds.push(inArray(products.targetAge, [params.age, "all"]));
  if (params.weightG !== undefined) {
    conds.push(
      or(isNull(products.targetWeightMinG), lte(products.targetWeightMinG, params.weightG))!,
      or(isNull(products.targetWeightMaxG), gte(products.targetWeightMaxG, params.weightG))!,
    );
  }
  if (params.categorySlug) {
    const [cat] = await db.select().from(categories).where(eq(categories.slug, params.categorySlug));
    if (!cat) return { items: [], nextCursor: null };
    const ids = [cat.id];
    if (cat.parentId === null) {
      const children = await db.select().from(categories).where(eq(categories.parentId, cat.id));
      ids.push(...children.map((c) => c.id));
    }
    conds.push(inArray(products.categoryId, ids));
  }
  if (params.q) {
    conds.push(or(like(products.name, `%${params.q}%`), like(brands.name, `%${params.q}%`))!);
  }
  if (params.cursor) {
    if (sort === "latest") {
      conds.push(lt(products.id, params.cursor));
    } else {
      const sep = params.cursor.indexOf(":");
      const cursorPrice = Number(params.cursor.slice(0, sep));
      const cursorId = params.cursor.slice(sep + 1);
      if (Number.isFinite(cursorPrice) && cursorId) {
        conds.push(
          sort === "price_asc"
            ? or(
                gt(products.salePrice, cursorPrice),
                and(eq(products.salePrice, cursorPrice), lt(products.id, cursorId)),
              )!
            : or(
                lt(products.salePrice, cursorPrice),
                and(eq(products.salePrice, cursorPrice), lt(products.id, cursorId)),
              )!,
        );
      }
    }
  }

  const orderBy =
    sort === "latest"
      ? [desc(products.id)]
      : sort === "price_asc"
        ? [asc(products.salePrice), desc(products.id)]
        : [desc(products.salePrice), desc(products.id)];

  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: products.name,
      price: products.price,
      salePrice: products.salePrice,
      status: products.status,
      brandName: brands.name,
    })
    .from(products)
    .innerJoin(brands, eq(products.brandId, brands.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(...orderBy)
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);

  const thumbnails =
    page.length === 0
      ? []
      : await db
          .select({ productId: productImages.productId, r2Key: productImages.r2Key })
          .from(productImages)
          .where(
            and(
              inArray(
                productImages.productId,
                page.map((r) => r.id),
              ),
              eq(productImages.isThumbnail, true),
            ),
          );
  const thumbMap = new Map(thumbnails.map((t) => [t.productId, t.r2Key]));

  const items: ProductListItem[] = page.map((r) => ({
    ...r,
    status: r.status as "selling" | "soldout",
    thumbnailKey: thumbMap.get(r.id) ?? null,
  }));

  const last = page[page.length - 1];
  const nextCursor = !hasMore || !last ? null : sort === "latest" ? last.id : `${last.salePrice}:${last.id}`;
  return { items, nextCursor };
}

export type ProductDetail = Omit<typeof products.$inferSelect, "legalInfo"> & {
  legalInfo: Record<string, string> | null;
  brand: { id: string; name: string; shippingFee: number; freeShippingThreshold: number | null };
  category: { id: string; name: string; slug: string };
  options: Array<typeof productOptions.$inferSelect>;
  images: Array<typeof productImages.$inferSelect>;
};

export async function getProductDetail(db: Db, slug: string): Promise<ProductDetail | null> {
  const [product] = await db.select().from(products).where(eq(products.slug, slug));
  if (!product || product.status === "hidden") return null;

  const [brand] = await db.select().from(brands).where(eq(brands.id, product.brandId));
  const [category] = await db.select().from(categories).where(eq(categories.id, product.categoryId));
  const options = await db
    .select()
    .from(productOptions)
    .where(and(eq(productOptions.productId, product.id), eq(productOptions.status, "active")))
    .orderBy(asc(productOptions.sortOrder));
  const images = await db
    .select()
    .from(productImages)
    .where(eq(productImages.productId, product.id))
    .orderBy(asc(productImages.sortOrder));

  let legalInfo: Record<string, string> | null = null;
  if (product.legalInfo) {
    try {
      legalInfo = JSON.parse(product.legalInfo) as Record<string, string>;
    } catch {
      legalInfo = null;
    }
  }

  return {
    ...product,
    legalInfo,
    brand: {
      id: brand.id,
      name: brand.name,
      shippingFee: brand.shippingFee,
      freeShippingThreshold: brand.freeShippingThreshold,
    },
    category: { id: category.id, name: category.name, slug: category.slug },
    options,
    images,
  };
}

// YYYY-MM 생일 → 연령대. 12개월 미만 puppy / 84개월 미만 adult / 이상 senior (MVP 공통 기준)
export function resolveAgeGroup(
  birthDate: string | null,
  now: Date,
): "puppy" | "adult" | "senior" | null {
  if (!birthDate || !/^\d{4}-\d{2}$/.test(birthDate)) return null;
  const [y, m] = birthDate.split("-").map(Number);
  if (m < 1 || m > 12) return null;
  const months = (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m);
  if (months < 0) return null;
  if (months < 12) return "puppy";
  if (months < 84) return "adult";
  return "senior";
}

// 홈 큐레이션 (설계서 6-7, M1-B1 범위: 프로필 매칭 필터 + 최신순.
// 동일 프로필군 구매 상위 정렬은 주문 데이터가 생기는 M1-C에서 확장)
export async function getHomeSections(
  db: Db,
  pet?: { species: "dog" | "cat"; birthDate?: string | null; weightG?: number | null },
): Promise<{
  forPet: ProductListItem[];
  newest: ProductListItem[];
  brands: Array<{ id: string; name: string }>;
}> {
  const newest = (await listProducts(db, { sort: "latest", limit: 8 })).items;
  let forPet: ProductListItem[] = [];
  if (pet) {
    const age = resolveAgeGroup(pet.birthDate ?? null, new Date());
    forPet = (
      await listProducts(db, {
        species: pet.species,
        age: age ?? undefined,
        weightG: pet.weightG ?? undefined,
        sort: "latest",
        limit: 8,
      })
    ).items;
  }
  const brandList = await db
    .select({ id: brands.id, name: brands.name })
    .from(brands)
    .where(eq(brands.status, "active"))
    .orderBy(asc(brands.name))
    .limit(8);
  return { forPet, newest, brands: brandList };
}
