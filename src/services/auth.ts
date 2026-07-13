import { z } from "zod";
import { eq } from "drizzle-orm";
import { ulid } from "ulidx";
import type { Db } from "@/db/index";
import { dbBatch } from "@/db/batch";
import { users, userAgreements } from "@/db/schema";
import { hashPassword, verifyPassword } from "@/services/password";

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
  try {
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
  } catch (err) {
    // SELECT-then-INSERT는 원자적이지 않다 — 두 요청이 동시에 같은 이메일로
    // 가입을 시도하면 둘 다 existing 체크를 통과한 뒤 users.email의 unique
    // 제약 위반으로 하나만 insert에 성공할 수 있다. 재조회해서 진짜로 경쟁에서
    // 진 것이면 EMAIL_EXISTS로 처리하고, 그게 아니면(다른 원인) 원래 에러를 던진다.
    const [raced] = await db.select().from(users).where(eq(users.email, input.email));
    if (raced) return { ok: false, code: "EMAIL_EXISTS" };
    throw err;
  }
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return { ok: true, user: toPublic(row) };
}

export async function login(db: Db, email: string, password: string): Promise<AuthResult> {
  const [row] = await db.select().from(users).where(eq(users.email, email));
  if (!row || row.passwordHash === null) return { ok: false, code: "INVALID_CREDENTIALS" };
  const valid = await verifyPassword(password, row.passwordHash);
  if (!valid) return { ok: false, code: "INVALID_CREDENTIALS" };
  if (row.status === "withdrawn") return { ok: false, code: "WITHDRAWN" };
  return { ok: true, user: toPublic(row) };
}

export type KakaoProfile = { kakaoId: string; email: string | null; nickname: string };

export async function kakaoLogin(db: Db, profile: KakaoProfile): Promise<AuthResult> {
  const [byKakao] = await db.select().from(users).where(eq(users.kakaoId, profile.kakaoId));
  if (byKakao) {
    if (byKakao.status === "withdrawn") return { ok: false, code: "WITHDRAWN" };
    return { ok: true, user: toPublic(byKakao) };
  }

  // 카카오가 이메일을 안 줄 수 있다 — 그 경우 충돌 불가능한 대체 이메일로 가입
  const email = profile.email ?? `kakao_${profile.kakaoId}@placeholder.petpick`;
  const [byEmail] = await db.select().from(users).where(eq(users.email, email));
  if (byEmail) {
    // 동일 이메일 기존 계정 자동 통합 금지 (설계서 9장) — 로그인 후 마이페이지에서 연동
    return { ok: false, code: "EMAIL_CONFLICT" };
  }

  const userId = ulid();
  try {
    await dbBatch(db, [
      db.insert(users).values({
        id: userId,
        email,
        kakaoId: profile.kakaoId,
        name: profile.nickname,
      }),
      // 카카오 가입도 약관 동의 이력 필수 — 로그인 버튼 하단 고지 문구로 동의 갈음 (SC-08)
      db.insert(userAgreements).values([
        { userId, type: "tos", agreed: true },
        { userId, type: "privacy", agreed: true },
        { userId, type: "marketing", agreed: false },
      ]),
    ]);
  } catch (err) {
    // SELECT-then-INSERT는 원자적이지 않다 — 두 요청이 동시에 같은 kakao_id로
    // 로그인을 시도하면 둘 다 byKakao 체크를 통과한 뒤 users.kakao_id의 unique
    // 제약 위반으로 하나만 insert에 성공할 수 있다. kakaoId로 재조회해서 진짜로
    // 경쟁에서 진 것이면(동일 kakao_id 로그인이 이미 성공한 것) 정상 로그인으로
    // 처리하고, 그게 아니면(다른 원인) 원래 에러를 던진다.
    const [raced] = await db.select().from(users).where(eq(users.kakaoId, profile.kakaoId));
    if (raced) return { ok: true, user: toPublic(raced) };
    throw err;
  }
  const [row] = await db.select().from(users).where(eq(users.id, userId));
  return { ok: true, user: toPublic(row) };
}

// 관리자 판정은 세션 캐시가 아닌 DB를 실시간 확인한다 — 강등·탈퇴 즉시 반영.
export async function isActiveAdmin(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, userId));
  return row?.role === "admin" && row?.status === "active";
}
