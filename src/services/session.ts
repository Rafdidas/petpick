// 자체 세션: 랜덤 토큰 → KV(TTL 30일 슬라이딩). JWT 미사용 (설계서 9장).
export interface SessionStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export type SessionData = { userId: string; role: "user" | "admin" };

export const SESSION_TTL_SECONDS = 2_592_000; // 30일

const keyOf = (token: string) => `session:${token}`;

function generateToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Buffer.from(bytes).toString("base64url");
}

// 저장 형식: SessionData + expiresAt(epoch 초). expiresAt은 갱신 판단용이며
// 실제 만료는 KV TTL이 담당한다. 공개 반환 타입은 SessionData 그대로.
const REFRESH_THRESHOLD_SECONDS = SESSION_TTL_SECONDS / 2;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function createSession(kv: SessionStore, data: SessionData): Promise<string> {
  const token = generateToken();
  const stored = { ...data, expiresAt: nowSeconds() + SESSION_TTL_SECONDS };
  await kv.put(keyOf(token), JSON.stringify(stored), { expirationTtl: SESSION_TTL_SECONDS });
  return token;
}

export async function getSession(kv: SessionStore, token: string): Promise<SessionData | null> {
  const raw = await kv.get(keyOf(token));
  if (raw === null) return null;
  let data: SessionData & { expiresAt?: number };
  try {
    data = JSON.parse(raw) as SessionData & { expiresAt?: number };
  } catch {
    return null;
  }
  if (typeof data?.userId !== "string") return null;
  if (data.role !== "user" && data.role !== "admin") return null;

  // 남은 수명이 절반 미만일 때만 재기록 — KV 키당 쓰기 제한·과금 대응.
  // expiresAt이 없는 레거시 값은 즉시 갱신해 새 형식으로 이관한다.
  const expiresAt = typeof data.expiresAt === "number" ? data.expiresAt : 0;
  if (expiresAt - nowSeconds() < REFRESH_THRESHOLD_SECONDS) {
    const stored = {
      userId: data.userId,
      role: data.role,
      expiresAt: nowSeconds() + SESSION_TTL_SECONDS,
    };
    await kv.put(keyOf(token), JSON.stringify(stored), { expirationTtl: SESSION_TTL_SECONDS });
  }
  return { userId: data.userId, role: data.role };
}

export async function deleteSession(kv: SessionStore, token: string): Promise<void> {
  await kv.delete(keyOf(token));
}
