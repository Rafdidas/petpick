import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { listProducts } from "@/services/catalog-query";

const querySchema = z.object({
  category: z.string().optional(),
  species: z.enum(["dog", "cat"]).optional(),
  age: z.enum(["puppy", "adult", "senior"]).optional(),
  q: z.string().max(50).optional(),
  sort: z.enum(["latest", "price_asc", "price_desc"]).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError("INVALID_QUERY", "검색 조건을 확인해 주세요", 400);

  const env = await getEnv();
  const db = createDb(env.DB);
  const { category, ...rest } = parsed.data;
  return jsonOk(await listProducts(db, { ...rest, categorySlug: category }));
}
