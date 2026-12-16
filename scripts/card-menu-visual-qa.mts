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
  const { user, account, projects, columns, activities } = await import("../src/db/schema");
  const { hashPassword } = await import("better-auth/crypto");
  await migrate(db, { migrationsFolder: "./drizzle" });
  const hash = await hashPassword("local-qa-password-123");
  for (const [id, role] of [["admin", "SUPER_ADMIN"], ["worker", "WORKER"]] as const) {
    await db.insert(user).values({ id, name: id === "admin" ? "QA Admin" : "QA Worker", email: `${id}@example.test`, role });
    await db.insert(account).values({ id: `account-${id}`, accountId: id, userId: id, providerId: "credential", password: hash });
  }
  const [project] = await db.insert(projects).values({ key: "QA", name: "Tablero de prueba", ownerId: "admin", description: "Vista local de verificación" }).returning();
  const [column] = await db.insert(columns).values({ projectId: project.id, name: "Inicio", phase: "INICIO", position: 0, isDefault: true }).returning();
  await db.insert(activities).values({ projectId: project.id, columnId: column.id, number: 1, title: "Revisar actividad de prueba", createdById: "admin" });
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
  const evaluate = async (expression: string) => (await cdp("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
  await cdp("Page.navigate", { url: origin + "/projects/" + project.id });
  let rect: { x: number; y: number } | undefined;
  for (let i = 0; i < 80; i++) {
    await sleep(500);
    rect = await evaluate("(() => { const e = document.querySelector('li[aria-label^=QA-1]'); if (!e) return null; const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()") as typeof rect;
    if (rect) break;
  }
  if (!rect) throw new Error("Card not found");
  async function rightClick() {
    await cdp("Input.dispatchMouseEvent", { type: "mousePressed", button: "right", clickCount: 1, ...rect });
    await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", button: "right", clickCount: 1, ...rect });
  }
  async function check(expression: string) {
    await sleep(400);
    if (!await evaluate(expression)) throw new Error("UI assertion failed: " + expression);
  }
  await rightClick();
  await check("!!document.querySelector('[role=menu]') && document.querySelectorAll('[role=menuitem]').length === 2");
  await mkdir("artifacts/completo-27", { recursive: true });
  const shot = await cdp("Page.captureScreenshot", { format: "png" });
  await writeFile("artifacts/completo-27/menu-desktop.png", Buffer.from(shot.data, "base64"));
  await evaluate("Array.from(document.querySelectorAll('[role=menuitem]')).find(e => e.textContent.includes('Editar')).click()");
  await check("!!document.querySelector('dialog[open] input[name=title]')");
  await evaluate("document.querySelector('dialog[open] button[aria-label=Cerrar]').click()");
  await evaluate("document.querySelector('li[aria-label^=QA-1]').focus()");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "F10", code: "F10", modifiers: 8 });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "F10", code: "F10", modifiers: 8 });
  await check("!!document.querySelector('[role=menu]')");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
  await check("!document.querySelector('[role=menu]')");
  await rightClick();
  await check("!!document.querySelector('[role=menu]')");
  await cdp("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, x: 10, y: 100 });
  await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, x: 10, y: 100 });
  await check("!document.querySelector('[role=menu]')");
  await rightClick();
  await check("!!document.querySelector('[role=menu]')");
  await evaluate("Array.from(document.querySelectorAll('[role=menuitem]')).find(e => e.textContent.includes('Eliminar')).click()");
  await check("document.querySelector('dialog[open]')?.textContent.includes('irreversible')");
  await evaluate("Array.from(document.querySelectorAll('dialog[open] button')).find(e => e.textContent.includes('Cancelar')).click()");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  await evaluate("document.querySelector('button[aria-label=\"Acciones de QA-1\"]').click()");
  await check("!!document.querySelector('[role=menu]')");
  const mobile = await cdp("Page.captureScreenshot", { format: "png" });
  await writeFile("artifacts/completo-27/menu-movil.png", Buffer.from(mobile.data, "base64"));
  console.log("Desktop right-click, edit, delete confirmation/cancel and mobile menu verified");
  ws.close();
} finally {
  chrome?.kill(); web?.kill();
  await (globalThis as { pgPool?: import("pg").Pool }).pgPool?.end();
  if (started) await pg.stop();
  await sleep(1000);
  await rm(scratch, { recursive: true, force: true });
}

