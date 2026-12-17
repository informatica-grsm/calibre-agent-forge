// Aplica las migraciones pendientes de ./drizzle.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  // Mantiene el bloqueo en la misma sesión hasta que termine el migrador.
  await client.query("select pg_advisory_lock(hashtext($1))", ["calibre:drizzle:migrations"]);
  await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  console.log("Migraciones verificadas; esquema al día");
} finally {
  await client.end();
}
