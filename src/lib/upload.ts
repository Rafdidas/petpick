export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function validateUpload(
  contentType: string | null,
  size: number,
): { ok: true; ext: string } | { ok: false; code: "UNSUPPORTED_TYPE" | "TOO_LARGE" } {
  const ext = contentType ? ALLOWED_TYPES[contentType] : undefined;
  if (!ext) return { ok: false, code: "UNSUPPORTED_TYPE" };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, code: "TOO_LARGE" };
  return { ok: true, ext };
}
