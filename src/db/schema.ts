// Drizzle 스키마 단일 소스. Next.js API 라우트와 workers/cron이 모두 이 파일을 import한다.
// 테이블 정의 근거: docs/superpowers/specs/2026-07-06-petpick-phase1-design.md 4장
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
import { ulid } from "ulidx";

const id = (name = "id") =>
  text(name)
    .primaryKey()
    .$defaultFn(() => ulid());

const createdAt = () =>
  integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date());

// ── 회원 ──────────────────────────────────────────────

export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"), // 소셜 전용 가입 시 null
  name: text("name").notNull(),
  phone: text("phone"),
  kakaoId: text("kakao_id").unique(),
  gradeId: text("grade_id"), // grades 테이블은 M3에서 생성 — FK도 그때 연결
  role: text("role", { enum: ["user", "admin"] }).notNull().default("user"),
  status: text("status", { enum: ["active", "dormant", "withdrawn"] })
    .notNull()
    .default("active"),
  createdAt: createdAt(),
  deletedAt: integer("deleted_at", { mode: "timestamp" }),
});

export const userAgreements = sqliteTable(
  "user_agreements",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: text("type", { enum: ["tos", "privacy", "marketing"] }).notNull(),
    agreed: integer("agreed", { mode: "boolean" }).notNull(),
    agreedAt: integer("agreed_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("idx_user_agreements_user").on(t.userId)],
);

export const pets = sqliteTable(
  "pets",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    species: text("species", { enum: ["dog", "cat"] }).notNull(),
    breed: text("breed"),
    birthDate: text("birth_date"), // YYYY-MM
    weightG: integer("weight_g"),
    neutered: integer("neutered", { mode: "boolean" }),
    notes: text("notes"),
    isPrimary: integer("is_primary", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("idx_pets_user").on(t.userId)],
);

export const addresses = sqliteTable(
  "addresses",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    recipient: text("recipient").notNull(),
    phone: text("phone").notNull(),
    postcode: text("postcode").notNull(),
    addr1: text("addr1").notNull(),
    addr2: text("addr2"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("idx_addresses_user").on(t.userId)],
);

// ── 카탈로그 ──────────────────────────────────────────

export const brands = sqliteTable("brands", {
  id: id(),
  name: text("name").notNull().unique(),
  commissionRate: integer("commission_rate").notNull().default(0), // bp (15% = 1500)
  shippingFee: integer("shipping_fee").notNull().default(0), // 원
  freeShippingThreshold: integer("free_shipping_threshold"), // 원, null = 무료배송 없음
  bankName: text("bank_name"),
  bankAccount: text("bank_account"),
  accountHolder: text("account_holder"),
  status: text("status", { enum: ["active", "hidden"] }).notNull().default("active"),
  createdAt: createdAt(),
});

export const categories = sqliteTable("categories", {
  id: id(),
  parentId: text("parent_id"), // 자기참조 2단 트리 — FK 제약은 자기참조라 생략, 서비스에서 검증
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const products = sqliteTable(
  "products",
  {
    id: id(),
    brandId: text("brand_id")
      .notNull()
      .references(() => brands.id),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    price: integer("price").notNull(), // 정가(원)
    salePrice: integer("sale_price").notNull(), // 판매가(원)
    isSubscribable: integer("is_subscribable", { mode: "boolean" }).notNull().default(false),
    subscriptionDiscountRate: integer("subscription_discount_rate"), // bp, null = 전역 기본값(M2)
    targetSpecies: text("target_species", { enum: ["dog", "cat", "all"] })
      .notNull()
      .default("all"),
    targetAge: text("target_age", { enum: ["puppy", "adult", "senior", "all"] })
      .notNull()
      .default("all"),
    targetWeightMinG: integer("target_weight_min_g"),
    targetWeightMaxG: integer("target_weight_max_g"),
    description: text("description"),
    legalInfo: text("legal_info"), // 상품정보제공고시 JSON 문자열 (법정 표시)
    status: text("status", { enum: ["selling", "soldout", "hidden"] })
      .notNull()
      .default("selling"),
    createdAt: createdAt(),
  },
  (t) => [
    index("idx_products_category_status").on(t.categoryId, t.status),
    index("idx_products_species_status").on(t.targetSpecies, t.status),
    index("idx_products_brand").on(t.brandId),
  ],
);

export const productOptions = sqliteTable(
  "product_options",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    name: text("name").notNull(), // 예: "2kg / 연어"
    extraPrice: integer("extra_price").notNull().default(0), // 원
    stock: integer("stock").notNull().default(0), // 재고의 유일한 진실
    status: text("status", { enum: ["active", "hidden"] }).notNull().default("active"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("idx_product_options_product").on(t.productId)],
);

export const productImages = sqliteTable(
  "product_images",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    r2Key: text("r2_key").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isThumbnail: integer("is_thumbnail", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [index("idx_product_images_product").on(t.productId)],
);

export const stockHistories = sqliteTable(
  "stock_histories",
  {
    id: id(),
    productOptionId: text("product_option_id")
      .notNull()
      .references(() => productOptions.id),
    delta: integer("delta").notNull(),
    reason: text("reason", { enum: ["order", "claim_restore", "admin_adjust"] }).notNull(),
    refId: text("ref_id"),
    createdAt: createdAt(),
  },
  (t) => [index("idx_stock_histories_option").on(t.productOptionId)],
);
