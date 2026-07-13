import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { brandInputSchema, createBrand, listBrands } from "@/services/brand";

export async function GET(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  return jsonOk(await listBrands(ctx.db, { includeHidden: true }));
}

export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const parsed = brandInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await createBrand(ctx.db, parsed.data);
  if (!result.ok) return jsonError("NAME_EXISTS", "이미 있는 브랜드 이름이에요", 409);
  return jsonOk(result.brand, { status: 201 });
}
