import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import EmbeddedPostgres from "embedded-postgres";
import type { Pool } from "pg";
import { activities, columns, projects, runs, user } from "../src/db/schema";

async function freeLoopbackPort() {
  const server = createServer();
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  if (!address || typeof address === "string") throw new Error("Could not allocate a loopback port");
  return address.port;
}

test("work sessions show on any column of a phase without moving the activity", { timeout: 90_000 }, async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), "calibre-sessions-"));
  const port = await freeLoopbackPort();
  const password = randomUUID();
  const pg = new EmbeddedPostgres({
    databaseDir: join(scratch, "db"),
    user: "sessions_test",
    password,
    port,
    persistent: true,
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: () => {},
    onError: (error) => t.diagnostic(String(error)),
  });
  let started = false;
  try {
    await pg.initialise();
    await pg.start();
    started = true;
    await pg.createDatabase("sessions_test");
    process.env.DATABASE_URL = `postgres://sessions_test:${password}@127.0.0.1:${port}/sessions_test`;
    const { db } = await import("../src/db");
    const { createAgent } = await import("../src/core/agents");
    const { endSession, expireLeases, heartbeat, reorderActivity, startSession, transition } = await import("../src/core/workflow");
    await migrate(db, { migrationsFolder: "./drizzle" });

    const admin = { id: "admin", name: "Admin", email: "admin@example.test", role: "SUPER_ADMIN" as const };
    const tester = { id: "tester", name: "Tester", email: "tester@example.test", role: "WORKER" as const };
    const other = { id: "other", name: "Other", email: "other@example.test", role: "WORKER" as const };
    const viewer = { id: "viewer", name: "Viewer", email: "viewer@example.test", role: "VIEWER" as const };
    await db.insert(user).values([admin, tester, other, viewer]);
    const agent = await createAgent(admin, { ownerUserId: admin.id, name: "QA bot", kind: "codex" });

    const [project] = await db.insert(projects).values({ name: "Fixture", key: "SES", ownerId: admin.id }).returning();
    // Only the four phases are fixed: the board has a custom "QA" column inside the REVISION phase.
    const [inicio, proceso, revision, qa, fin] = await db
      .insert(columns)
      .values([
        { projectId: project.id, name: "Inicio", phase: "INICIO", position: 0 },
        { projectId: project.id, name: "Proceso", phase: "PROCESO", position: 1 },
        { projectId: project.id, name: "Revisión", phase: "REVISION", position: 2 },
        { projectId: project.id, name: "QA", phase: "REVISION", position: 3 },
        { projectId: project.id, name: "Terminado", phase: "FIN", position: 4 },
      ])
      .returning();
    const make = async (columnId: string, number: number, assignee = tester.id) => {
      const [a] = await db.insert(activities).values({ projectId: project.id, columnId, title: `A${number}`, number, createdById: admin.id }).returning();
      const { activityAssignees } = await import("../src/db/schema");
      await db.insert(activityAssignees).values({ activityId: a.id, userId: assignee });
      return a;
    };
    const running = async (activityId: string) => db.select().from(runs).where(and(eq(runs.activityId, activityId), eq(runs.status, "running")));
    const columnOf = async (activityId: string) => (await db.select().from(activities).where(eq(activities.id, activityId)))[0].columnId;

    // 1. A session in REVISION is a running run of kind "qa"; nobody else can start another.
    const inReview = await make(revision.id, 1);
    await startSession(tester, inReview.id, { kind: "qa" });
    let live = await running(inReview.id);
    assert.equal(live.length, 1);
    assert.equal(live[0].kind, "qa");
    assert.equal(live[0].userId, tester.id);
    await assert.rejects(startSession(admin, inReview.id, { kind: "review" }), { code: "SESSION_ACTIVE" });

    // 2. Moving between columns of the same phase (custom "QA" column) keeps the session alive.
    await reorderActivity(tester, inReview.id, qa.id, 0);
    assert.equal(await columnOf(inReview.id), qa.id);
    assert.equal((await running(inReview.id)).length, 1);

    // 3. Heartbeat works in REVISION and reports progress on the session.
    await heartbeat(admin, inReview.id, agent.id, { progress: 40, note: "probando login" });
    live = await running(inReview.id);
    assert.equal(live[0].progress, 40);
    assert.equal(live[0].agentId, agent.id);

    // 4. Only the owner or an Admin can close it; closing does not move the activity.
    await assert.rejects(endSession(other, inReview.id), { code: "NOT_FOUND" });
    await endSession(tester, inReview.id);
    assert.equal((await running(inReview.id)).length, 0);
    assert.equal(await columnOf(inReview.id), qa.id);
    await assert.rejects(endSession(tester, inReview.id), { code: "NO_ACTIVE_RUN" });

    // 5. Phase rules: not in PROCESO (use claim), not in FIN, not for viewers.
    const working = await make(proceso.id, 2);
    await assert.rejects(startSession(tester, working.id, { kind: "review" }), { code: "USE_CLAIM" });
    const done = await make(fin.id, 3);
    await assert.rejects(startSession(tester, done.id, { kind: "review" }), { code: "NOT_IN_PROGRESS" });
    await assert.rejects(startSession(viewer, inReview.id, { kind: "review" }), { code: "FORBIDDEN" });

    // 6. A session is allowed in INICIO and is closed by the next phase change (claim).
    const start = await make(inicio.id, 4);
    await startSession(tester, start.id, { kind: "review" });
    assert.equal((await running(start.id))[0].kind, "review");
    await transition(tester, start.id, { toColumnId: proceso.id, index: 0 });
    live = await running(start.id);
    assert.equal(live.length, 1, "only the new work run is running");
    assert.equal(live[0].kind, "work");

    // 7. An expired review/QA session closes without moving the activity; an expired work run still returns to INICIO.
    const sessionOnly = await make(revision.id, 5);
    await startSession(tester, sessionOnly.id, { kind: "qa" }, "mcp");
    await db.update(runs).set({ leaseExpiresAt: new Date(Date.now() - 60_000) }).where(and(eq(runs.activityId, sessionOnly.id), eq(runs.status, "running")));
    await db.update(runs).set({ leaseExpiresAt: new Date(Date.now() - 60_000) }).where(and(eq(runs.activityId, start.id), eq(runs.status, "running")));
    await expireLeases();
    assert.equal((await running(sessionOnly.id)).length, 0);
    assert.equal(await columnOf(sessionOnly.id), revision.id, "review session expiry must not move the activity");
    assert.equal(await columnOf(start.id), inicio.id, "work run expiry still releases to INICIO");
    // Una devolución conserva la caducidad MCP, incluso cuando la devuelve una persona.
    const returned = await make(revision.id, 6);
    await db.insert(runs).values({
      activityId: returned.id, userId: admin.id, agentId: agent.id,
      status: "submitted", leaseExpiresAt: new Date(), endedAt: new Date(),
    });
    await transition(admin, returned.id, { toColumnId: proceso.id, index: 0, reason: "Corregir" });
    const [correction] = await running(returned.id);
    assert.ok(correction.leaseExpiresAt && correction.leaseExpiresAt.getTime() > Date.now());
    const old = new Date(Date.now() - 86400000);
    await db.update(runs).set({ leaseExpiresAt: null, startedAt: old }).where(eq(runs.id, correction.id));
    const manual = await make(inicio.id, 7);
    await transition(admin, manual.id, { toColumnId: proceso.id, index: 0 });
    await db.update(runs).set({ startedAt: old }).where(eq(runs.activityId, manual.id));
    const webAgent = await make(inicio.id, 9);
    await transition(admin, webAgent.id, { toColumnId: proceso.id, index: 0, agentId: agent.id });
    assert.ok((await running(webAgent.id))[0].leaseExpiresAt);
    await db.update(runs).set({ leaseExpiresAt: null, heartbeatAt: null, startedAt: old }).where(eq(runs.activityId, webAgent.id));
    const webQA = await make(revision.id, 10);
    await startSession(admin, webQA.id, { kind: "qa", agentId: agent.id });
    assert.ok((await running(webQA.id))[0].leaseExpiresAt);
    await db.update(runs).set({ leaseExpiresAt: null, heartbeatAt: null, startedAt: old }).where(eq(runs.activityId, webQA.id));

    const { getDashboard, listMyRunning } = await import("../src/core/dashboard");
    const { listProjectsOverview } = await import("../src/core/board");
    const overview = await listProjectsOverview(admin);
    assert.equal(overview.find((p) => p.id === project.id)?.running, 0, "Manually worked and expired tasks must not count as working agents");
    const dashboard = await getDashboard(admin);
    assert.ok(dashboard.running.some((r) => r.id === manual.id));
    for (const abandoned of [returned, webAgent, webQA]) {
      assert.ok(!dashboard.running.some((r) => r.id === abandoned.id));
      assert.ok(!(await listMyRunning(admin)).some((r) => r.id === abandoned.id));
    }
    const counts = await Promise.all([expireLeases(), expireLeases()]);
    assert.equal(counts[0] + counts[1], 3);
    assert.equal(await columnOf(webAgent.id), inicio.id);
    assert.equal(await columnOf(webQA.id), revision.id);
    assert.equal((await running(webQA.id)).length, 0);
    assert.equal(await columnOf(returned.id), inicio.id);
    assert.equal((await running(manual.id)).length, 1);

    const renewed = await make(inicio.id, 8);
    await transition(admin, renewed.id, { toColumnId: proceso.id, index: 0 }, "mcp", agent.id);
    await heartbeat(admin, renewed.id, agent.id, { progress: 50 });
    assert.equal(await expireLeases(), 0);
    assert.equal((await running(renewed.id)).length, 1);
    assert.equal((await listProjectsOverview(admin)).find((p) => p.id === project.id)?.running, 1);
    await db.update(runs).set({ leaseExpiresAt: old }).where(eq(runs.activityId, renewed.id));

    // El cliente MCP observa el vencimiento y recupera trabajo sin esperar al barrido periódico.
    const { buildMcpServer } = await import("../src/mcp/server");
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
    const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
    const server = buildMcpServer({
      tokenId: randomUUID(), scopes: ["read", "work"], projectIds: [project.id],
      agent: { id: agent.id, name: agent.name, kind: agent.kind, defaultModel: agent.defaultModel },
      actor: admin,
    });
    const client = new Client({ name: "lease-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const call = async (name: string, args: Record<string, unknown>) => {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content;
        assert.ok(Array.isArray(content) && content[0]?.type === "text");
        return { result, data: JSON.parse(content[0].text) };
      };
      const detail = await call("get_activity", { activity: "SES-8" });
      assert.equal(detail.data.activeRun, null);
      assert.equal(detail.data.leaseExpired, true);
      const late = await call("heartbeat", { activity: "SES-8", progress: 60 });
      assert.equal(late.result.isError, true);
      assert.equal(late.data.error, "LEASE_EXPIRED");
      assert.equal(late.data.next_step, "get_next_activity");
      await assert.rejects(transition(admin, renewed.id, { toColumnId: revision.id, index: 0, summary: "Late" }, "mcp", agent.id), { code: "LEASE_EXPIRED" });
      const next = await call("get_next_activity", { project: "SES" });
      assert.ok(!next.result.isError);
      assert.equal(await columnOf(renewed.id), inicio.id);
      assert.equal((await running(renewed.id)).length, 0);
      assert.ok(next.data.reason !== "already_in_progress");
    } finally {
      await client.close();
      await server.close();
    }
    t.diagnostic("All work-session assertions passed");
  } catch (error) {
    t.diagnostic(`Fixture failed: ${String(error)}`);
    throw error;
  } finally {
    await (globalThis as { pgPool?: Pool }).pgPool?.end();
    if (started) await pg.stop();
    await rm(scratch, { recursive: true, force: true });
  }
});
