import { z } from "zod";
import { asc, eq, isNull } from "drizzle-orm";
import type { Db } from "@/db/index";
import { categories } from "@/db/schema";

export type Category = typeof categories.$inferSelect;

export const categoryInputSchema = z.object({
  name: z.string().min(1).max(30),
  slug: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  parentId: z.string().nullable().default(null),
  sortOrder: z.number().int().default(0),
});

export type CategoryInput = z.infer<typeof categoryInputSchema>;

export async function createCategory(
  db: Db,
  input: CategoryInput,
): Promise<{ ok: true; category: Category } | { ok: false; code: "SLUG_EXISTS" | "INVALID_PARENT" }> {
  const [dup] = await db.select().from(categories).where(eq(categories.slug, input.slug));
  if (dup) return { ok: false, code: "SLUG_EXISTS" };
  if (input.parentId !== null) {
    const [parent] = await db.select().from(categories).where(eq(categories.id, input.parentId));
    // 2단 트리 제한: 부모는 존재해야 하고 루트(parentId null)여야 한다
    if (!parent || parent.parentId !== null) return { ok: false, code: "INVALID_PARENT" };
  }
  const [category] = await db.insert(categories).values(input).returning();
  return { ok: true, category };
}

export async function updateCategory(
  db: Db,
  id: string,
  patch: Partial<Pick<CategoryInput, "name" | "slug" | "sortOrder">>,
): Promise<{ ok: true; category: Category } | { ok: false; code: "NOT_FOUND" | "SLUG_EXISTS" }> {
  const [existing] = await db.select().from(categories).where(eq(categories.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.slug && patch.slug !== existing.slug) {
    const [dup] = await db.select().from(categories).where(eq(categories.slug, patch.slug));
    if (dup) return { ok: false, code: "SLUG_EXISTS" };
  }
  const [category] = await db.update(categories).set(patch).where(eq(categories.id, id)).returning();
  return { ok: true, category };
}

export async function listCategoryTree(db: Db): Promise<Array<Category & { children: Category[] }>> {
  const roots = await db
    .select()
    .from(categories)
    .where(isNull(categories.parentId))
    .orderBy(asc(categories.sortOrder), asc(categories.name));
  const all = await db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
  return roots.map((root) => ({
    ...root,
    children: all.filter((c) => c.parentId === root.id),
  }));
}
