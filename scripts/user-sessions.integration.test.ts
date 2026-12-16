import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import EmbeddedPostgres from "embedded-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";

test("user sessions expire, isolate owners and revoke independently", { timeout: 90000 }, async () => {
  const scratch = await mkdtemp(join(tmpdir(), "calibre-user-sessions-"));
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
  if (!address || typeof address === "string") throw new Error("No loopback port");
  const password = randomUUID();
  const pg = new EmbeddedPostgres({ databaseDir: join(scratch, "db"), user: "test_sessions", password,
    port: address.port, persistent: true, postgresFlags: ["-h", "127.0.0.1"], onLog: () => {}, onError: () => {} });
  let started = false;
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    await pg.createDatabase("test_sessions");
    process.env.DATABASE_URL = `postgres://test_sessions:${password}@127.0.0.1:${address.port}/test_sessions`;
    process.env.BETTER_AUTH_SECRET = randomUUID() + randomUUID();
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
    process.env.USER_SESSION_HOURS = "2";
    const { db } = await import("../src/db");
    const { user, session } = await import("../src/db/schema");
    const { auth } = await import("../src/lib/auth");
    const { revokeOwnSession, listActiveSessions } = await import("../src/core/users");
    const { eq } = await import("drizzle-orm");
    await migrate(db, { migrationsFolder: "./drizzle" });
    const admin = { id: "admin", name: "Admin", email: "admin@example.test", role: "SUPER_ADMIN" as const };
    const owner = { id: "owner", name: "Owner", email: "owner@example.test", role: "WORKER" as const };
    const other = { id: "other", name: "Other", email: "other@example.test", role: "WORKER" as const };
    await db.insert(user).values([admin, owner, other]);
    const { hashPassword } = await import("better-auth/crypto");
    const { account } = await import("../src/db/schema");
    const hash = await hashPassword("test-password-123");
    await db.insert(account).values({ id: "account-owner", accountId: owner.id, providerId: "credential", userId: owner.id, password: hash });
    const login = async () => {
      const response = await auth.api.signInEmail({ body: { email: owner.email, password: "test-password-123" }, asResponse: true });
      assert.equal(response.status, 200);
      const cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
      assert.ok(cookie);
      const headers = new Headers({ cookie });
      const result = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
      assert.ok(result);
      return { headers, id: result.session.id, expiresAt: result.session.expiresAt };
    };
    const first = await login();
    const second = await login();
    assert.notEqual(first.id, second.id);
    assert.ok(Math.abs(+first.expiresAt - Date.now() - 7200000) < 15000);
    await assert.rejects(revokeOwnSession(other, "other-current", second.id));
    await assert.rejects(revokeOwnSession(owner, first.id, first.id));
    await assert.rejects(listActiveSessions(owner));
    assert.equal((await listActiveSessions(admin)).length, 2);
    await revokeOwnSession(owner, first.id, second.id);
    assert.equal(await auth.api.getSession({ headers: second.headers, query: { disableCookieCache: true } }), null);
    assert.ok(await auth.api.getSession({ headers: first.headers, query: { disableCookieCache: true } }));
    await db.update(session).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(session.id, first.id));
    assert.equal(await auth.api.getSession({ headers: first.headers, query: { disableCookieCache: true } }), null);
    assert.equal((await listActiveSessions(admin)).length, 0);
  } finally {
    await (globalThis as { pgPool?: Pool }).pgPool?.end();
    if (started) await pg.stop();
    await rm(scratch, { recursive: true, force: true });
  }
});
