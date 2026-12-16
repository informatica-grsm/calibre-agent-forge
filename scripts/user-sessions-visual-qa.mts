// Disposable local QA only. Never point this script at a production database.
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import EmbeddedPostgres from "embedded-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

async function port() {
  const s = createServer();
  await new Promise<void>(r => s.listen(0, "127.0.0.1", r));
  const a = s.address();
  await new Promise<void>(r => s.close(() => r()));
  if (!a || typeof a === "string") throw new Error("No port");
  return a.port;
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function ready(url: string) {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch {}
    await sleep(500);
  }
  throw new Error("Service did not start");
}
const scratch = await mkdtemp(join(tmpdir(), "calibre-session-visual-"));
const dbPort = await port(), webPort = await port(), debugPort = await port();
const password = randomUUID();
const pg = new EmbeddedPostgres({ databaseDir: join(scratch, "db"), user: "qa", password, port: dbPort,
  persistent: true, postgresFlags: ["-h", "127.0.0.1"], onLog: () => {}, onError: () => {} });
let web: ReturnType<typeof spawn> | undefined, chrome: ReturnType<typeof spawn> | undefined, started = false;
try {
  await pg.initialise(); await pg.start(); started = true; await pg.createDatabase("qa");
  const url = `postgres://qa:${password}@127.0.0.1:${dbPort}/qa`;
  process.env.DATABASE_URL = url;
  const { db } = await import("../src/db");
  const { user, account } = await import("../src/db/schema");
  const { hashPassword } = await import("better-auth/crypto");
  await migrate(db, { migrationsFolder: "./drizzle" });
  const hash = await hashPassword("local-qa-password-123");
  for (const [id, role] of [["admin", "SUPER_ADMIN"], ["worker", "WORKER"]] as const) {
    await db.insert(user).values({ id, name: id === "admin" ? "QA Admin" : "QA Worker", email: `${id}@example.test`, role });
    await db.insert(account).values({ id: `account-${id}`, accountId: id, userId: id, providerId: "credential", password: hash });
  }
  const origin = `http://localhost:${webPort}`;
  web = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "start", "-p", String(webPort)], {
    windowsHide: true, stdio: "ignore", env: { ...process.env, DATABASE_URL: url, BETTER_AUTH_URL: origin,
      BETTER_AUTH_SECRET: randomUUID() + randomUUID(), NEXT_PUBLIC_BASE_PATH: "", USER_SESSION_HOURS: "8" },
  });
  await ready(origin + "/api/health");
  async function login(email: string) {
    const r = await fetch(origin + "/api/auth/sign-in/email", { method: "POST",
      headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "local-qa-password-123" }) });
    if (!r.ok) throw new Error(`Login failed: ${r.status}`);
    return r.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  }
  const cookie = await login("admin@example.test");
  await login("admin@example.test");
  await login("worker@example.test");
  chrome = spawn("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${join(scratch, "chrome")}`, "about:blank",
  ], { windowsHide: true, stdio: "ignore" });
  await ready(`http://127.0.0.1:${debugPort}/json/version`);
  const tabs = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json() as { webSocketDebuggerUrl: string }[];
  const ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
  await new Promise<void>((r, e) => { ws.onopen = () => r(); ws.onerror = e; });
  let seq = 0;
  type CdpResult = { result?: { value?: unknown }; data: string };
  const pending = new Map<number, { resolve: (x: CdpResult) => void; reject: (e: Error) => void }>();
  ws.onmessage = e => {
    const msg = JSON.parse(String(e.data));
    const p = pending.get(msg.id);
    if (p) {
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    }
  };
  function cdp(method: string, params: object = {}) {
    return new Promise<CdpResult>((resolve, reject) => {
      const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params }));
    });
  }
  await cdp("Network.enable");
  for (const pair of cookie.split("; ")) {
    const i = pair.indexOf("=");
    await cdp("Network.setCookie", { name: pair.slice(0, i), value: pair.slice(i + 1), url: origin });
  }
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await mkdir("artifacts/completo-26", { recursive: true });
  for (const [path, expected, file] of [["/profile", "Dónde has entrado", "mis-sesiones.png"], ["/sessions", "Sesiones activas", "todas-las-sesiones.png"]]) {
    await cdp("Page.navigate", { url: origin + path });
    let found = false;
    for (let i = 0; i < 80; i++) {
      await sleep(500);
      const v = await cdp("Runtime.evaluate", { expression: "document.body.innerText", returnByValue: true });
      if (String(v.result?.value).includes(expected)) { found = true; break; }
    }
    if (!found) throw new Error(`Page not rendered: ${path}`);
    if (path === "/profile") {
      await cdp("Runtime.evaluate", { expression: "Array.from(document.querySelectorAll('h2')).find(e => e.textContent.includes('Dónde has entrado'))?.scrollIntoView({block:'center'})" });
    }
    await sleep(1000);
    const shot = await cdp("Page.captureScreenshot", { format: "png" });
    await writeFile(join("artifacts/completo-26", file), Buffer.from(shot.data, "base64"));
    console.log(`Captured ${file}`);
  }
  ws.close();
} finally {
  chrome?.kill(); web?.kill();
  await (globalThis as { pgPool?: import("pg").Pool }).pgPool?.end();
  if (started) await pg.stop();
  await sleep(1000);
  await rm(scratch, { recursive: true, force: true });
}
