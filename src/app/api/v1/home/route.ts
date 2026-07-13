import { and, eq } from "drizzle-orm";
import { jsonOk } from "@/lib/api";
import { getEnv } from "@/lib/cf";
import { createDb } from "@/db/index";
import { getSessionFromRequest } from "@/lib/auth";
import { getHomeSections } from "@/services/catalog-query";
import { pets } from "@/db/schema";

export async function GET(request: Request): Promise<Response> {
  const env = await getEnv();
  const db = createDb(env.DB);

  const session = await getSessionFromRequest(env.SESSION_KV, request);
  let pet: { species: "dog" | "cat"; birthDate: string | null; weightG: number | null } | undefined;
  if (session) {
    const [row] = await db
      .select()
      .from(pets)
      .where(and(eq(pets.userId, session.userId), eq(pets.isPrimary, true)));
    if (row) pet = { species: row.species, birthDate: row.birthDate, weightG: row.weightG };
  }
  return jsonOk(await getHomeSections(db, pet));
}
