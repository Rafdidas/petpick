import { ulid } from "ulidx";
import { jsonOk, jsonError } from "@/lib/api";
import { requireAdminContext } from "@/lib/handler";
import { validateUpload } from "@/lib/upload";

// 설계 편차: presigned URL 대신 Workers 경유 업로드 (S3 키 관리 불필요, 어드민 소량 전용)
export async function POST(request: Request): Promise<Response> {
  const ctx = await requireAdminContext(request);
  if (ctx instanceof Response) return ctx;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return jsonError("INVALID_INPUT", "파일을 첨부해 주세요", 400);

  const valid = validateUpload(file.type || null, file.size);
  if (!valid.ok) {
    if (valid.code === "TOO_LARGE") return jsonError("TOO_LARGE", "5MB 이하 이미지만 올릴 수 있어요", 413);
    return jsonError("UNSUPPORTED_TYPE", "jpg·png·webp 이미지만 올릴 수 있어요", 415);
  }

  const key = `products/${ulid()}.${valid.ext}`;
  await ctx.env.IMAGES_R2.put(key, file.stream(), {
    httpMetadata: { contentType: file.type },
  });
  return jsonOk({ key }, { status: 201 });
}
