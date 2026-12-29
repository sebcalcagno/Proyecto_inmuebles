import { drizzle } from "drizzle-orm/postgres-js";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";

/** Any Postgres driver Drizzle supports: postgres-js in the app, PGlite in tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** db.execute() returns an array with postgres-js and { rows } with PGlite. */
export function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

/**
 * DB_LOCAL_PGLITE=true when DATABASE_URL points at `npm run db:local` (PGlite over a socket):
 * one connection, and no background type fetch, whose pipelined Sync breaks PGlite's
 * multiplexer. Real Postgres/Neon gets a pool and postgres-js defaults.
 */
const pglite = () => process.env.DB_LOCAL_PGLITE === "true";
const options = (max?: number) => ({
  max: max ?? (pglite() ? 1 : Number(process.env.DB_POOL_MAX ?? 5)),
  prepare: false, // Neon's pooler (PgBouncer) doesn't support named statements
  fetch_types: !pglite(),
  onnotice: () => {},
});

const globalForDb = globalThis as unknown as { __bpDb?: { db: Db; sql: postgres.Sql; url: string } };

/** One pooled connection per process (Next dev reloads modules; the agent runs in its own process). */
export function getDb(url = process.env.DATABASE_URL): Db {
  if (!url) throw new Error("DATABASE_URL no está configurada");
  if (globalForDb.__bpDb?.url === url) return globalForDb.__bpDb.db;
  const sql = postgres(url, options());
  const db = drizzle(sql, { schema });
  globalForDb.__bpDb = { db, sql, url };
  return db;
}

export function createDb(url: string, max?: number): { db: Db; close: () => Promise<void> } {
  const sql = postgres(url, options(max));
  return { db: drizzle(sql, { schema }), close: () => sql.end({ timeout: 5 }) };
}

export { schema };
