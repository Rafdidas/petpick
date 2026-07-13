import { describe, it, expect } from "vitest";
import {
  createCategory,
  updateCategory,
  listCategoryTree,
  categoryInputSchema,
} from "@/services/category";
import { createTestDb } from "../helpers/db";

describe("category service", () => {
  it("루트·자식을 만들고 트리로 조회한다 (sortOrder 정렬)", async () => {
    const db = createTestDb();
    const feed = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 1 });
    if (!feed.ok) throw new Error("setup");
    await createCategory(db, { name: "간식", slug: "snack", parentId: null, sortOrder: 0 });
    await createCategory(db, { name: "건식", slug: "dry-feed", parentId: feed.category.id, sortOrder: 0 });

    const tree = await listCategoryTree(db);
    expect(tree.map((c) => c.slug)).toEqual(["snack", "feed"]);
    expect(tree[1].children.map((c) => c.slug)).toEqual(["dry-feed"]);
  });

  it("slug 중복은 SLUG_EXISTS", async () => {
    const db = createTestDb();
    await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
    expect(
      await createCategory(db, { name: "사료2", slug: "feed", parentId: null, sortOrder: 0 }),
    ).toEqual({ ok: false, code: "SLUG_EXISTS" });
  });

  it("2단 제한: 자식 밑에 또 자식을 만들 수 없다 (INVALID_PARENT)", async () => {
    const db = createTestDb();
    const root = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
    if (!root.ok) throw new Error("setup");
    const child = await createCategory(db, { name: "건식", slug: "dry", parentId: root.category.id, sortOrder: 0 });
    if (!child.ok) throw new Error("setup");
    expect(
      await createCategory(db, { name: "3단", slug: "deep", parentId: child.category.id, sortOrder: 0 }),
    ).toEqual({ ok: false, code: "INVALID_PARENT" });
  });

  it("없는 부모는 INVALID_PARENT", async () => {
    const db = createTestDb();
    expect(
      await createCategory(db, { name: "x", slug: "x", parentId: "01X0000000000000000000000A", sortOrder: 0 }),
    ).toEqual({ ok: false, code: "INVALID_PARENT" });
  });

  it("수정: 존재하지 않으면 NOT_FOUND, 수정 후 값 반영", async () => {
    const db = createTestDb();
    expect(await updateCategory(db, "01X0000000000000000000000A", { name: "수정됨" })).toEqual({
      ok: false,
      code: "NOT_FOUND",
    });
    const created = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 1 });
    if (!created.ok) throw new Error("setup");
    const updated = await updateCategory(db, created.category.id, { name: "간식", sortOrder: 5 });
    expect(updated.ok && updated.category.name === "간식" && updated.category.sortOrder === 5).toBe(true);
  });

  it("수정: slug 중복은 SLUG_EXISTS", async () => {
    const db = createTestDb();
    const first = await createCategory(db, { name: "사료", slug: "feed", parentId: null, sortOrder: 0 });
    if (!first.ok) throw new Error("setup");
    const second = await createCategory(db, { name: "간식", slug: "snack", parentId: null, sortOrder: 1 });
    if (!second.ok) throw new Error("setup");
    expect(await updateCategory(db, second.category.id, { slug: "feed" })).toEqual({
      ok: false,
      code: "SLUG_EXISTS",
    });
  });
});

describe("categoryInputSchema", () => {
  it("slug는 소문자·숫자·하이픈만 허용한다", () => {
    const base = { name: "사료", parentId: null, sortOrder: 0 };
    expect(categoryInputSchema.safeParse({ ...base, slug: "Feed!" }).success).toBe(false);
    expect(categoryInputSchema.safeParse({ ...base, slug: "dry-feed-2" }).success).toBe(true);
  });
});
