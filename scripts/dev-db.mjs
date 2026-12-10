// PostgreSQL local SIN Docker (solo desarrollo). Con Docker usa `docker compose up db`.
// Uso: npm run db:local   (queda corriendo; Ctrl+C para detener)
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dir = path.resolve(".pgdata");
const fresh = !existsSync(dir);
const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: "kanban",
  password: "kanban",
  port: Number(process.env.PGPORT ?? 5432),
  persistent: true,
});

if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("kanban");
console.log(`PostgreSQL listo en postgres://kanban:kanban@localhost:${process.env.PGPORT ?? 5432}/kanban`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
