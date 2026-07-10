import { z } from "zod";
import { eq } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Db } from "@/db/index";
import { dbBatch } from "@/db/batch";
import { users, userAgreements } from "@/db/schema";
import { hashPassword } from "@/services/password";

export type PublicUser = { id: string; email: string; name: string; role: "user" | "admin" };

export type AuthResult =
  | { ok: true; user: PublicUser }
  | { ok: false; code: "EMAIL_EXISTS" | "INVALID_CREDENTIALS" | "EMAIL_CONFLICT" | "WITHDRAWN" };

export const signupInputSchema = z.object({
  email: z.string().email(),
  password: z
    .string()
    .min(8)
    .max(72)
    .regex(/[a-zA-Z]/)
    .regex(/[0-9]/),
  name: z.string().min(1).max(30),
  phone: z.string().regex(/^01[0-9]{8,9}$/).optional(),
  agreements: z.object({
    tos: z.literal(true), // 필수 약관 — 미동의 시 파싱 단계에서 거부
    privacy: z.literal(true),
    marketing: z.boolean(),
  }),
});

export type SignupInput = z.infer<typeof signupInputSchema>;

function toPublic(row: { id: string; email: string; name: string; role: "user" | "admin" }): PublicUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export async function signup(db: Db, input: SignupInput): Promise<AuthResult> {
  const [existing] = await db.select().from(users).where(eq(users.email, input.email));
  if (existing) return { ok: false, code: "EMAIL_EXISTS" };

  const userId = ulid();
  const passwordHash = await hashPassword(input.password);
  await dbBatch(db, [
    db.insert(users).values({
      id: userId,
      email: input.email,
      passwordHash,
      name: input.name,
      phone: input.phone,
    }),
    db.insert(userAgreements).values([
      { userId, type: "tos", agreed: true },
      { userId, type: "privacy", agreed: true },
      { userId, type: "marketing", agreed: input.agreements.marketing },
    ]),
  ]);
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return { ok: true, user: toPublic(row) };
}
