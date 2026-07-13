import { z } from "zod";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/index";
import { brands } from "@/db/schema";

export type Brand = typeof brands.$inferSelect;

export const brandInputSchema = z.object({
  name: z.string().min(1).max(50),
  commissionRate: z.number().int().min(0).max(10000).default(0), // bp
  shippingFee: z.number().int().min(0).default(0),
  freeShippingThreshold: z.number().int().min(0).nullable().default(null),
  bankName: z.string().max(30).optional(),
  bankAccount: z.string().max(30).optional(),
  accountHolder: z.string().max(30).optional(),
  status: z.enum(["active", "hidden"]).default("active"),
});

export type BrandInput = z.infer<typeof brandInputSchema>;

export async function createBrand(
  db: Db,
  input: BrandInput,
): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NAME_EXISTS" }> {
  const [existing] = await db.select().from(brands).where(eq(brands.name, input.name));
  if (existing) return { ok: false, code: "NAME_EXISTS" };
  const [brand] = await db.insert(brands).values(input).returning();
  return { ok: true, brand };
}

export async function updateBrand(
  db: Db,
  id: string,
  patch: Partial<BrandInput>,
): Promise<{ ok: true; brand: Brand } | { ok: false; code: "NOT_FOUND" | "NAME_EXISTS" }> {
  const [existing] = await db.select().from(brands).where(eq(brands.id, id));
  if (!existing) return { ok: false, code: "NOT_FOUND" };
  if (patch.name && patch.name !== existing.name) {
    const [dup] = await db.select().from(brands).where(eq(brands.name, patch.name));
    if (dup) return { ok: false, code: "NAME_EXISTS" };
  }
  const [brand] = await db.update(brands).set(patch).where(eq(brands.id, id)).returning();
  return { ok: true, brand };
}

export async function listBrands(db: Db, opts?: { includeHidden?: boolean }): Promise<Brand[]> {
  if (opts?.includeHidden) return db.select().from(brands).orderBy(brands.name);
  return db.select().from(brands).where(eq(brands.status, "active")).orderBy(brands.name);
}
