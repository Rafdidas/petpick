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

export async function createSession(kv: SessionStore, data: SessionData): Promise<string> {
  const token = generateToken();
  await kv.put(keyOf(token), JSON.stringify(data), { expirationTtl: SESSION_TTL_SECONDS });
  return token;
}

export async function getSession(kv: SessionStore, token: string): Promise<SessionData | null> {
  const raw = await kv.get(keyOf(token));
  if (raw === null) return null;
  let data: SessionData;
  try {
    data = JSON.parse(raw) as SessionData;
  } catch {
    return null;
  }
  if (typeof data?.userId !== "string") return null;
  // role 필드가 정확히 "user" 또는 "admin"이어야 함
  if (data.role !== "user" && data.role !== "admin") return null;
  // 슬라이딩 TTL: 접근할 때마다 만료를 30일 뒤로 갱신
  await kv.put(keyOf(token), raw, { expirationTtl: SESSION_TTL_SECONDS });
  return data;
}

export async function deleteSession(kv: SessionStore, token: string): Promise<void> {
  await kv.delete(keyOf(token));
}
