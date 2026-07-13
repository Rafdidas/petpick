import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { adjustStock } from "@/services/product";

const bodySchema = z.object({
  delta: z.number().int(),
  refId: z.string().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await adjustStock(ctx.db, id, parsed.data.delta, "admin_adjust", parsed.data.refId);
  if (!result.ok) {
    if (result.code === "NOT_FOUND") return jsonError("NOT_FOUND", "옵션을 찾을 수 없어요", 404);
    if (result.code === "INVALID_DELTA") return jsonError("INVALID_DELTA", "변경 수량을 확인해 주세요", 400);
    return jsonError("INSUFFICIENT_STOCK", "재고가 부족해요", 409);
  }
  return jsonOk({ stock: result.stock });
}
