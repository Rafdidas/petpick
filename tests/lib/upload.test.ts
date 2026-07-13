import { describe, it, expect } from "vitest";
import { validateUpload, MAX_UPLOAD_BYTES } from "@/lib/upload";

describe("validateUpload", () => {
  it("jpeg/png/webp를 확장자와 함께 허용한다", () => {
    expect(validateUpload("image/jpeg", 1000)).toEqual({ ok: true, ext: "jpg" });
    expect(validateUpload("image/png", 1000)).toEqual({ ok: true, ext: "png" });
    expect(validateUpload("image/webp", 1000)).toEqual({ ok: true, ext: "webp" });
  });

  it("허용 외 타입과 null은 UNSUPPORTED_TYPE", () => {
    expect(validateUpload("image/gif", 1000)).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
    expect(validateUpload(null, 1000)).toEqual({ ok: false, code: "UNSUPPORTED_TYPE" });
  });

  it("5MB 초과는 TOO_LARGE", () => {
    expect(validateUpload("image/jpeg", MAX_UPLOAD_BYTES + 1)).toEqual({ ok: false, code: "TOO_LARGE" });
    expect(validateUpload("image/jpeg", MAX_UPLOAD_BYTES)).toEqual({ ok: true, ext: "jpg" });
  });
});
