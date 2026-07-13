import { describe, it, expect } from "vitest";
import { createBrand, updateBrand, listBrands, brandInputSchema } from "@/services/brand";
import { createTestDb } from "../helpers/db";

const input = { name: "굿보이", commissionRate: 1500, shippingFee: 3000, freeShippingThreshold: 30000 };

describe("brand service", () => {
  it("브랜드를 생성하고 목록에서 조회한다", async () => {
    const db = createTestDb();
    const result = await createBrand(db, brandInputSchema.parse(input));
    expect(result.ok).toBe(true);
    const list = await listBrands(db);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("굿보이");
    expect(list[0].commissionRate).toBe(1500);
  });

  it("이름 중복은 NAME_EXISTS", async () => {
    const db = createTestDb();
    await createBrand(db, brandInputSchema.parse(input));
    expect(await createBrand(db, brandInputSchema.parse(input))).toEqual({
      ok: false,
      code: "NAME_EXISTS",
    });
  });

  it("수정: 존재하지 않으면 NOT_FOUND, 수정 후 값 반영", async () => {
    const db = createTestDb();
    expect(await updateBrand(db, "01X0000000000000000000000A", { shippingFee: 0 })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    const created = await createBrand(db, brandInputSchema.parse(input));
    if (!created.ok) throw new Error("setup");
    const updated = await updateBrand(db, created.brand.id, { shippingFee: 0, status: "hidden" });
    expect(updated.ok && updated.brand.shippingFee === 0 && updated.brand.status === "hidden").toBe(true);
  });

  it("hidden 브랜드는 기본 목록에서 제외, includeHidden으로 포함", async () => {
    const db = createTestDb();
    const created = await createBrand(db, brandInputSchema.parse(input));
    if (!created.ok) throw new Error("setup");
    await updateBrand(db, created.brand.id, { status: "hidden" });
    expect(await listBrands(db)).toHaveLength(0);
    expect(await listBrands(db, { includeHidden: true })).toHaveLength(1);
  });
});

describe("brandInputSchema", () => {
  it("음수 수수료·배송비를 거부한다", () => {
    expect(brandInputSchema.safeParse({ ...input, commissionRate: -1 }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...input, shippingFee: -100 }).success).toBe(false);
  });
});
