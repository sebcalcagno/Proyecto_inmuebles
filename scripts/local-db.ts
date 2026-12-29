/**
 * Local Postgres for development when Docker isn't available: PGlite (Postgres in WASM)
 * with pgvector, served over the Postgres wire protocol so postgres-js connects as usual.
 * Data lives in .data/pglite. Usage: npm run db:local  (then DATABASE_URL=postgres://postgres@127.0.0.1:5435/postgres)
 */
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const port = Number(process.env.LOCAL_DB_PORT ?? 5435);
const dataDir = process.env.LOCAL_DB_DIR ?? ".data/pglite";

const db = await PGlite.create({ dataDir, extensions: { vector } });
await db.exec("create extension if not exists vector");
const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1", maxConnections: 10 });
await server.start();
console.log(`PGlite escuchando en postgres://postgres@127.0.0.1:${port}/postgres (datos en ${dataDir})`);

const stop = async () => {
  await server.stop();
  await db.close();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
