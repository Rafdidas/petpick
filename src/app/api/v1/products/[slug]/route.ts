import { jsonOk, jsonError } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { getProductDetail } from "@/services/catalog-query";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;
  const env = await getEnv();
  const db = createDb(env.DB);
  const detail = await getProductDetail(db, slug);
  if (!detail) return jsonError("NOT_FOUND", "상품을 찾을 수 없어요", 404);
  return jsonOk(detail);
}
