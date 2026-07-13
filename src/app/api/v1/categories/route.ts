import { jsonOk } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { listCategoryTree } from "@/services/category";

export async function GET(): Promise<Response> {
  const env = await getEnv();
  const db = createDb(env.DB);
  return jsonOk(await listCategoryTree(db));
}
