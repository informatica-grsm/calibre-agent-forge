// Crea el primer Super Admin si no existe ningún usuario.
// Variables: SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, SEED_ADMIN_NAME
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import pg from "pg";

const email = process.env.SEED_ADMIN_EMAIL;
const password = process.env.SEED_ADMIN_PASSWORD;
const name = process.env.SEED_ADMIN_NAME ?? "Super Admin";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const { rows } = await pool.query('select count(*)::int as n from "user"');

if (rows[0].n > 0) {
  console.log("Ya existen usuarios: seed omitido");
} else if (!email || !password) {
  console.log("Sin usuarios y sin SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD: no se creó el Super Admin");
} else {
  const id = randomUUID();
  await pool.query(
    `insert into "user" (id, name, email, email_verified, role, must_change_password) values ($1, $2, $3, true, 'SUPER_ADMIN', true)`,
    [id, name, email.toLowerCase()],
  );
  await pool.query(
    `insert into account (id, account_id, provider_id, user_id, password) values ($1, $2, 'credential', $2, $3)`,
    [randomUUID(), id, await hashPassword(password)],
  );
  console.log(`Super Admin creado: ${email}`);
}
await pool.end();
