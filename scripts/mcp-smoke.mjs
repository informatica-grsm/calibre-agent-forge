// Prueba de humo del servidor MCP con un cliente MCP real.
// Uso: node --env-file=.env scripts/mcp-smoke.mjs [http://localhost:3000]
// Necesita TEST_AGENT_TOKEN (agente de un Trabajador) y TEST_ADMIN_AGENT_TOKEN (agente de un Admin)
// y que el Trabajador sea TEST_WORKER_EMAIL. Crea datos de prueba en el proyecto WEB.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.argv[2] ?? "http://localhost:3000";
const url = new URL("/api/mcp", base);
let failed = 0;
const check = (name, cond, extra = "") => {
  console.log(`${cond ? "✓" : "✗"} ${name}${extra ? ` — ${extra}` : ""}`);
  if (!cond) failed++;
};

async function connect(token) {
  const c = new Client({ name: "smoke", version: "1.0.0" });
  await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name, args = {}) => {
    const r = await c.callTool({ name, arguments: args });
    return { error: !!r.isError, ...JSON.parse(r.content[0].text) };
  };
  return { c, call };
}

// 0. Sin token
const anon = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
check("sin token → 401", anon.status === 401);

const admin = await connect(process.env.TEST_ADMIN_AGENT_TOKEN);
const worker = await connect(process.env.TEST_AGENT_TOKEN);

// 1. Descubrimiento
const tools = (await worker.c.listTools()).tools.map((t) => t.name);
check("herramientas publicadas", tools.length >= 15, tools.join(", "));
const me = await worker.call("whoami");
check("whoami", me.actingFor?.role === "WORKER" && me.canReview === false, `${me.agent?.name} por ${me.actingFor?.name}`);

// 2. Admin crea una actividad asignada al trabajador (idempotente)
const key = `smoke-${Date.now()}`;
const created = await admin.call("create_activity", {
  project: "WEB",
  title: "Añadir paginación al listado de pedidos",
  acceptance_criteria: "- 20 por página\n- Tests de la paginación",
  priority: "P0",
  assignee_emails: [process.env.TEST_WORKER_EMAIL],
  idempotency_key: key,
});
check("create_activity (Admin)", created.ok, created.activity);
const again = await admin.call("create_activity", { project: "WEB", title: "Añadir paginación al listado de pedidos", idempotency_key: key });
check("reintento con la misma idempotency_key no duplica", again.replayed && again.activity === created.activity);
const ref = created.activity;
const denied = await worker.call("create_activity", { project: "WEB", title: "No debería poder" });
check("Trabajador no puede create_activity", denied.error === "FORBIDDEN", denied.message);

// 3. Siguiente tarea y toma concurrente
const next = await worker.call("get_next_activity", { project: "WEB" });
check("get_next_activity sugiere la P0", next.activity === ref, JSON.stringify(next));
const [a, b] = await Promise.all([
  worker.call("claim_activity", { activity: ref, model: "claude-opus-5-5" }),
  admin.call("claim_activity", { activity: ref, model: "gpt-5.5-codex" }),
]);
check("toma concurrente: gana solo uno y el otro recibe ALREADY_CLAIMED", [a, b].filter((x) => x.ok).length === 1 && [a, b].some((x) => x.error === "ALREADY_CLAIMED"), `worker:${a.ok ? "ganó" : a.message} | admin:${b.ok ? "ganó" : b.message}`);
if (!a.ok) {
  console.log("El agente del Admin ganó la carrera; se libera para seguir la prueba con el del Trabajador.");
  await admin.call("release_activity", { activity: ref, reason: "Prueba: dejar la tarea al agente del trabajador" });
  check("claim tras liberar", (await worker.call("claim_activity", { activity: ref, model: "claude-opus-5-5" })).ok);
}

// 4. Trabajo
const hb = await worker.call("heartbeat", { activity: ref, progress: 40, note: "Implementando la consulta paginada" });
check("heartbeat renueva la reserva", hb.ok && hb.leaseExpiresAt, hb.leaseExpiresAt);
const sub = await worker.call("create_subtask", { parent: ref, title: "Documentar parámetros de paginación en la API", priority: "P3" });
check("create_subtask", sub.ok, sub.activity);
const early = await worker.call("submit_for_review", { activity: ref, summary: "Listo" });
check("enviar sin evidencia → EVIDENCE_REQUIRED con next_step", early.error === "EVIDENCE_REQUIRED" && early.next_step === "upload_evidence", early.message);
const ev1 = await worker.call("upload_evidence", { activity: ref, type: "test", title: "Tests de paginación", content: "PASS pagination.test.ts (8 tests)", idempotency_key: `${key}-ev1` });
const ev1b = await worker.call("upload_evidence", { activity: ref, type: "test", title: "Tests de paginación", content: "PASS pagination.test.ts (8 tests)", idempotency_key: `${key}-ev1` });
check("upload_evidence (texto) idempotente", ev1.ok && ev1b.replayed && ev1.evidenceId === ev1b.evidenceId);
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const ev2 = await worker.call("upload_evidence", { activity: ref, type: "image", title: "Captura del listado", file_base64: png, file_name: "listado.png", mime: "image/png" });
check("upload_evidence (imagen base64)", ev2.ok);
const svg = await worker.call("upload_evidence", { activity: ref, type: "file", title: "x", file_base64: Buffer.from("<svg/>").toString("base64"), file_name: "x.svg", mime: "image/svg+xml" });
check("SVG rechazado", svg.error === "FILE_TYPE");
const sent = await worker.call("submit_for_review", { activity: ref, summary: "Paginación de 20 en 20 con tests.", tokens_in: 31000, tokens_out: 6200, cost_usd: 0.27 });
check("submit_for_review con tokens y coste", sent.ok && sent.phase === "REVISION");

// 5. Revisión
const selfReview = await worker.call("review_activity", { activity: ref, decision: "approve" });
check("Trabajador no puede aprobar", selfReview.error === "FORBIDDEN_TRANSITION", selfReview.message);
const rej = await admin.call("review_activity", { activity: ref, decision: "reject", reason: "Falta el total de páginas en la respuesta" });
check("Admin devuelve con motivo", rej.ok && rej.phase === "PROCESO");
const back = await worker.call("get_next_activity", { project: "WEB" });
check("get_next_activity prioriza la devuelta", back.activity === ref && back.reason === "returned_for_changes");
const doc = await worker.call("get_activity", { activity: ref });
check("get_activity trae el motivo de la devolución", doc.lastRejectionReason === "Falta el total de páginas en la respuesta" && doc.subtasks.length === 1);

// 6. Recursos y prompt
const res = await worker.c.readResource({ uri: `activity://${ref}` });
check("recurso activity://", JSON.parse(res.contents[0].text).ref === ref);
const boardRes = await worker.c.readResource({ uri: "project://WEB/board" });
check("recurso project://WEB/board", JSON.parse(boardRes.contents[0].text).columns.length >= 4);
const prompt = await worker.c.getPrompt({ name: "work_on_next_task", arguments: { project: "WEB" } });
check("prompt work_on_next_task", prompt.messages[0].content.text.includes("claim_activity"));

// 7. Referencia inexistente
const nf = await worker.call("get_activity", { activity: "WEB-99999" });
check("error accionable en referencia inexistente", nf.error === "NOT_FOUND" && nf.next_step === "list_activities");

const rep = await worker.call("get_report", { project: "WEB" });
check("get_report", rep.agent?.runs >= 1, JSON.stringify(rep.agent));

// 8. Corrección y aprobación (deja el tablero limpio para repetir la prueba)
await worker.call("heartbeat", { activity: ref, progress: 90, note: "Añadiendo el total de páginas" });
await worker.call("upload_evidence", { activity: ref, type: "pr", title: "PR con la corrección", url: "https://example.com/pr/42" });
const resent = await worker.call("submit_for_review", { activity: ref, summary: "Se añadió totalPages a la respuesta.", tokens_in: 9000, tokens_out: 1500, cost_usd: 0.08 });
const approved = await admin.call("review_activity", { activity: ref, decision: "approve", reason: "Correcto" });
check("corrección reenviada y aprobada → FIN", resent.ok && approved.ok && approved.phase === "FIN");

console.log(`\nActividad de prueba: ${ref}`);
console.log(failed ? `${failed} comprobación(es) fallida(s)` : "Todo correcto");
await admin.c.close();
await worker.c.close();
process.exit(failed ? 1 : 0);
