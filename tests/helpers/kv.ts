import type { SessionStore } from "@/services/session";

export type PutRecord = { key: string; value: string; opts?: { expirationTtl?: number } };

export function createFakeKv(): SessionStore & {
  dump(): Map<string, string>;
  putLog: PutRecord[];
} {
  const store = new Map<string, string>();
  const putLog: PutRecord[] = [];
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value, opts) {
      store.set(key, value);
      putLog.push({ key, value, opts });
    },
    async delete(key) {
      store.delete(key);
    },
    dump: () => store,
    putLog,
  };
}
