import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "@/db/schema";
import type { Db } from "@/db/index";

// better-sqlite3 인메모리 DB에 실제 마이그레이션을 적용해 반환한다.
// D1과 드라이버는 다르지만 쿼리 인터페이스가 같아 서비스 레이어 테스트에 사용한다.
export function createTestDb(): Db {
  const sqlite = new Database(":memory:");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: "src/db/migrations" });
  return db as unknown as Db;
}
