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
