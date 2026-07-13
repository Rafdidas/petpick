import { z } from "zod";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { updateOption } from "@/services/product";

const patchSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  extraPrice: z.number().int().min(0).optional(),
  sortOrder: z.number().int().optional(),
  status: z.enum(["active", "hidden"]).optional(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요", 400);
  const result = await updateOption(ctx.db, id, parsed.data);
  if (!result.ok) return jsonError("NOT_FOUND", "옵션을 찾을 수 없어요", 404);
  return jsonOk({ updated: true });
}
