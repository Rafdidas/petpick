import type { SessionStore } from "@/services/session";

export function createFakeKv(): SessionStore & { dump(): Map<string, string> } {
  const store = new Map<string, string>();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
    dump: () => store,
  };
}
