import type { Db } from "./index";

// D1 batch에 넘길 수 있는 것: 아직 실행되지 않은 drizzle 쿼리 빌더 (thenable)
// PromiseLike를 사용하는 이유: `{ then: (...args: never[]) => unknown }` 형태는
// TS1320("await 피연산자는 유효한 promise 이거나 callable then을 갖지 않아야 함")를
// 유발한다 — PromiseLike는 표준 라이브러리가 인식하는 thenable 계약이라 await가 허용된다.
type BatchStmt = PromiseLike<unknown>;

// D1은 interactive transaction이 없어 다중 쓰기는 batch(원자적)로 실행한다.
// 테스트 환경(better-sqlite3 드라이버)에는 batch가 없으므로 순차 실행으로 폴백한다.
export async function dbBatch(db: Db, stmts: BatchStmt[]): Promise<unknown[]> {
  if (stmts.length === 0) return [];
  const maybeBatch = (db as { batch?: (s: unknown[]) => Promise<unknown[]> }).batch;
  if (typeof maybeBatch === "function") {
    return maybeBatch.call(db, stmts);
  }
  const results: unknown[] = [];
  for (const stmt of stmts) {
    results.push(await stmt);
  }
  return results;
}
