import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import EmbeddedPostgres from "embedded-postgres";
import type { Pool } from "pg";
import { AGENT_KINDS, ROLES, activities, agents, columns, events, projects, runs, session, user } from "../src/db/schema";
import { parseDirectoryQuery } from "../src/lib/admin-directories";

async function freeLoopbackPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Could not allocate a loopback port");
  return address.port;
}

test("directory operations preserve attributed history in an isolated PostgreSQL database", { timeout: 60_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), "calibre-directory-"));
  const port = await freeLoopbackPort();
  const password = randomUUID();
  const pg = new EmbeddedPostgres({ databaseDir: join(scratch, "db"), user: "directory_test", password, port, persistent: true,
    postgresFlags: ["-h", "127.0.0.1"], onLog: () => {}, onError: (error) => t.diagnostic(String(error)),
  });
  let started = false;
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    await pg.createDatabase("directory_test");
    process.env.DATABASE_URL = `postgres://directory_test:${password}@127.0.0.1:${port}/directory_test`;
    const { db } = await import("../src/db");
    const { createAgent, removeAgent, listAgents, listAgentDirectory, setAgentActive } = await import("../src/core/agents");
    const { listUsers, updateUserDetails, updateUser } = await import("../src/core/users");
    const { removeUser } = await import("../src/core/offboarding");
    await migrate(db, { migrationsFolder: "./drizzle" });
    t.diagnostic("Migrations applied to temporary database");

    const admin = { id: "admin", name: "Admin Test", email: "admin@example.test", role: "SUPER_ADMIN" as const };
    const viewer = { id: "viewer", name: "Viewer Test", email: "viewer@example.test", role: "VIEWER" as const };
    const worker = { id: "worker", name: "Worker Test", email: "worker@example.test", role: "WORKER" as const };
    const former = { id: "former", name: "Former Assignee", email: "former@example.test", role: "WORKER" as const };
    const recipient = { id: "recipient", name: "Project Recipient", email: "recipient@example.test", role: "WORKER" as const };
    await db.insert(user).values([admin, viewer, worker, former, recipient]);
    await db.insert(events).values({ actorUserId: admin.id, type: "activity.updated", payload: { assigneeIds: [former.id] } });
    await db.insert(events).values({ actorUserId: admin.id, type: "user.deactivated", payload: { projectsTo: recipient.id } });
    const fresh = await createAgent(admin, { ownerUserId: admin.id, name: "Fresh test", kind: "codex" });
    const historic = await createAgent(admin, { ownerUserId: worker.id, name: "History test", kind: "codex" });
    const changed = await createAgent(admin, { ownerUserId: admin.id, name: "Toggle audit", kind: "codex" });
    await db.execute(sql`alter table events add constraint test_reject_status_audit check (type <> 'agent.deactivated')`);
    try {
      await assert.rejects(setAgentActive(admin, fresh.id, false));
      assert.equal((await db.select().from(agents).where(eq(agents.id, fresh.id)))[0].active, true);
    } finally {
      await db.execute(sql`alter table events drop constraint test_reject_status_audit`);
    }
    await setAgentActive(admin, changed.id, false);
    await removeAgent(admin, changed.id);
    assert.ok((await db.select().from(agents).where(eq(agents.id, changed.id)))[0].archivedAt);
    const [project] = await db.insert(projects).values({ name: "Fixture", key: "TEST", ownerId: admin.id }).returning();
    const [column] = await db.insert(columns).values({ projectId: project.id, name: "Done", phase: "FIN", position: 1 }).returning();
    const [activity] = await db.insert(activities).values({ projectId: project.id, columnId: column.id, title: "History", number: 1, createdById: worker.id }).returning();
    const [run] = await db.insert(runs).values({ activityId: activity.id, status: "running", agentId: historic.id, userId: worker.id }).returning();
    await db.insert(session).values({ id: "worker-session", token: "dummy-session", userId: worker.id, expiresAt: new Date(Date.now() + 3_600_000) });

    await assert.rejects(removeAgent(viewer, fresh.id), { code: "FORBIDDEN" });
    assert.equal((await db.select().from(agents).where(eq(agents.id, fresh.id))).length, 1);
    await assert.rejects(removeAgent(admin, historic.id), { code: "AGENT_BUSY" });
    await db.update(runs).set({ status: "approved" }).where(eq(runs.id, run.id));
    await removeAgent(admin, fresh.id);
    await removeAgent(admin, historic.id);
    assert.equal((await db.select().from(agents).where(eq(agents.id, fresh.id))).length, 0);
    assert.equal((await db.select().from(runs).where(eq(runs.id, run.id)))[0].agentId, historic.id);
    await assert.rejects(setAgentActive(admin, historic.id, true), { code: "ARCHIVED" });
    assert.deepEqual((await listAgentDirectory(admin, parseDirectoryQuery({}, AGENT_KINDS))).rows, []);
    assert.deepEqual((await listAgentDirectory(admin, parseDirectoryQuery({ q: "story", type: "codex", status: "archived" }, AGENT_KINDS))).rows.map((row) => row.id), [historic.id]);
    assert.ok((await listAgents(admin)).some((row) => row.id === historic.id));

    await assert.rejects(updateUserDetails(viewer, worker.id, { name: "Test", email: worker.email }), { code: "FORBIDDEN" });
    await assert.rejects(updateUserDetails(admin, worker.id, { name: "Changed", email: viewer.email }), { code: "DUPLICATE_EMAIL" });
    assert.equal((await db.select().from(user).where(eq(user.id, worker.id)))[0].name, worker.name);
    await updateUserDetails(admin, worker.id, { name: "Worker Updated", email: " NEW@Example.test " });
    const [edited] = await db.select().from(user).where(eq(user.id, worker.id));
    assert.equal(edited.name, "Worker Updated");
    assert.equal(edited.email, "new@example.test");
    assert.equal(edited.emailVerified, false);
    assert.equal((await db.select().from(session).where(eq(session.userId, worker.id))).length, 0);

    await assert.rejects(removeUser(admin, admin.id), { code: "SELF_LOCKOUT" });
    await removeUser(admin, viewer.id);
    await removeUser(admin, worker.id);
    await removeUser(admin, former.id);
    await removeUser(admin, recipient.id);
    assert.equal((await db.select().from(user).where(eq(user.id, viewer.id))).length, 0);
    assert.equal((await db.select().from(activities).where(eq(activities.id, activity.id)))[0].createdById, worker.id);
    await assert.rejects(updateUser(admin, worker.id, { active: true }), { code: "NOT_FOUND" });
    await db.insert(user).values(Array.from({ length: 22 }, (_, i) => ({ id: `fixture-${i}`, name: `Page Fixture ${i}`, email: `page-${i}@example.test` })));
    const page = await listUsers(admin, parseDirectoryQuery({ q: "Page Fixture", type: "WORKER", page: "2" }, ROLES));
    assert.deepEqual([page.page, page.total, page.rows.length], [2, 22, 2]);
    assert.ok(!(await listUsers(admin, parseDirectoryQuery({}, ROLES))).rows.some((row) => row.id === worker.id));
    assert.deepEqual((await listUsers(admin, parseDirectoryQuery({ status: "archived" }, ROLES))).rows.map((row) => row.id), [former.id, recipient.id, worker.id]);
    t.diagnostic("All directory assertions passed");
  } catch (error) {
    t.diagnostic(`Fixture failed: ${String(error)}`);
    throw error;
  } finally {
    await (globalThis as { pgPool?: Pool }).pgPool?.end();
    if (started) await pg.stop();
    await rm(scratch, { recursive: true, force: true });
  }
});
