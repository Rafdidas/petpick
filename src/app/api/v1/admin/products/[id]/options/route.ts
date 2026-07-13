import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { addOption, optionInputSchema } from "@/services/product";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = optionInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await addOption(ctx.db, id, parsed.data);
  if (!result.ok) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  return jsonOk({ optionId: result.optionId }, { status: 201 });
}
