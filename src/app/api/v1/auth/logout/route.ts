import { cookies } from "next/headers";
import { jsonOk } from "@/lib/api";
import { getEnv, clearSessionCookie, SESSION_COOKIE } from "@/lib/cf";
import { deleteSession } from "@/services/session";

export async function POST(): Promise<Response> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    const env = await getEnv();
    await deleteSession(env.SESSION_KV, token);
  }
  const res = jsonOk({ loggedOut: true });
  clearSessionCookie(res);
  return res;
}
