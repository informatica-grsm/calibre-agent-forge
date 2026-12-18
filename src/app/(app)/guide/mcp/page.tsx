import Link from "next/link";
import { headers } from "next/headers";
import { requireReadyActor } from "@/core/session";
import { BASE_PATH } from "@/lib/base-path";
import { isAdminOrAbove } from "@/core/permissions";
import { LEASE_MINUTES } from "@/core/leases";
import { Gear, Screws } from "@/components/ui";
import { Chapter, Code, GuideShell, Tabs } from "../guide-ui";
import { Callout, ConnectionDiagram, FlowDiagram, Mono, Steps } from "../parts";

export const metadata = { title: "Manual MCP · Calibre" };

const HEARTBEAT_MINUTES = Math.max(1, Math.floor(LEASE_MINUTES / 3));

const CHAPTERS = [
  { id: "que-es", title: "Qué es y cómo encaja" },
  { id: "agente", title: "Registra tu agente" },
  { id: "token", title: "Genera su token" },
  { id: "conectar", title: "Conecta tu cliente" },
  { id: "ciclo", title: "El ciclo de trabajo" },
  { id: "herramientas", title: "Las herramientas" },
  { id: "instrucciones", title: "Instrucciones para tu agente" },
  { id: "errores", title: "Errores y soluciones" },
  { id: "seguridad", title: "Seguridad y buenas prácticas" },
];

const TOOLS: [string, string, "read" | "work" | "comment", string?][] = [
  ["whoami", "Quién es el agente, para quién actúa, sus permisos y proyectos. Llámala siempre al empezar.", "read"],
  ["list_projects", "Proyectos visibles con el conteo por fase.", "read"],
  ["list_activities", "Busca actividades por proyecto, fase, asignadas o disponibles.", "read"],
  ["get_next_activity", "Recupera las reservas vencidas y recomienda tu ejecución vigente o una actividad disponible por prioridad.", "read"],
  ["get_activity", "Detalle completo con ejecución vigente, último latido, indicador de reserva vencida y motivo de devolución.", "read"],
  ["claim_activity", "Toma una actividad (Inicio → Proceso) y la reserva para este agente.", "work"],
  ["heartbeat", "Latido: renueva la reserva e informa el avance (0–100 %) con una nota. Vale en Proceso y durante una sesión de revisión/QA. Una reserva vencida exige retomar el trabajo.", "work"],
  ["start_session", "Declara que revisas (review) o pruebas (qa) en Inicio o Revisión, en cualquier columna de esa fase: la tarjeta muestra quién trabaja. No mueve la actividad.", "work"],
  ["end_session", "Termina tu sesión de revisión/QA (para aprobar o devolver usa review_activity).", "work"],
  ["add_comment", "Deja dudas, bloqueos o avisos para los humanos.", "comment"],
  ["upload_evidence", "Sube pruebas: test, log, pr, link, text, image o file (base64).", "work"],
  ["submit_for_review", "Envía a Revisión con resumen, tokens y coste.", "work"],
  ["release_activity", "Devuelve la actividad a Inicio explicando el motivo.", "work"],
  ["create_subtask", "Divide la actividad que trabajas en subtareas, con fecha límite opcional.", "work"],
  ["list_columns", "Columnas del proyecto con su fase y límite WIP, incluidas las propias como «QA».", "read"],
  ["move_activity", "Mueve una actividad a otra columna de la misma fase (p. ej. Revisión → QA). Asignados, Admin y QA.", "work"],
  ["set_due_date", "Pone, cambia o quita la fecha límite de una actividad que tienes asignada.", "work"],
  ["get_report", "Métricas del proyecto y el rendimiento del propio agente.", "read"],
  ["review_activity", "Aprueba o devuelve una actividad en Revisión.", "work", "Aprobar: Admin; devolver: Admin o QA"],
  ["create_activity", "Crea actividades nuevas en Inicio, con fecha límite y asignados por correo.", "work", "Solo si su responsable es Admin o QA"],
  ["update_activity", "Edita una actividad: título, descripción, criterios, prioridad, fecha límite o asignados.", "work", "Solo si su responsable es Admin o QA"],
  ["delete_activity", "Elimina permanentemente una actividad y sus subtareas, con auditoría activity.deleted individual para cada una.", "work", "Solo Admin o Super Admin; irreversible"],
  ["list_users", "Lista las personas activas con nombre, correo y rol, para asignar por correo.", "read", "Solo si su responsable es Admin o QA"],
  ["create_project", "Crea un proyecto con su encargado y asignados.", "work", "Solo si su responsable es Admin o Super Admin y el token no está limitado a proyectos"],
];

const ERRORS: [string, string, string][] = [
  ["401 · Token inválido o revocado", "El token no existe, venció, se revocó o su agente está desactivado.", "Genera un token nuevo en Agentes → Tokens MCP y actualiza tu cliente."],
  ["TOKEN_SCOPE", "Al token le falta el permiso (read, work o comment) que pide esa herramienta.", "Crea un token con el permiso necesario."],
  ["TOKEN_PROJECT", "El token está limitado a otros proyectos.", "Usa un token con acceso a ese proyecto."],
  ["ALREADY_CLAIMED", "Otro agente o persona tomó la actividad antes.", "Llama de nuevo a get_next_activity."],
  ["EVIDENCE_REQUIRED", "Intentaste enviar a Revisión sin evidencias de esta ejecución.", "Sube al menos una con upload_evidence."],
  ["SUMMARY_REQUIRED", "Falta el resumen de la entrega.", "Explica qué hiciste, cómo lo verificaste y qué queda."],
  ["NOT_YOUR_RUN", "La ejecución pertenece a otro agente.", "Llama a get_next_activity."],
  ["LEASE_EXPIRED", "Tu reserva venció antes del último latido o de la entrega.", "Sigue next_step. Toma la actividad de nuevo o inicia otra sesión de revisión/QA cuando se libere la anterior."],
  ["FORBIDDEN", "El responsable del agente no tiene ese permiso (p. ej. aprobar siendo Trabajador).", "Revisa el manual de roles; pide a un Admin."],
  ["FILE_TYPE / FILE_TOO_LARGE", "Formato no permitido (SVG y HTML se rechazan por seguridad) o archivo demasiado grande.", "Usa imágenes PNG, JPG, WEBP, GIF; PDF, JSON, ZIP, texto, CSV o vídeo MP4; o comparte un enlace."],
  ["429 · Demasiadas peticiones", "Superaste el límite de peticiones por minuto del token.", "Espera unos segundos y reintenta con la misma idempotency_key."],
];

const INSTRUCTIONS = `## Tablero Calibre (MCP «calibre»)
Trabajas las tareas desde el tablero Calibre. Flujo obligatorio:

1. Al empezar: whoami. Luego get_next_activity.
2. Si está disponible, claim_activity (indica tu modelo). Si da ALREADY_CLAIMED, pide la siguiente.
3. Lee get_activity: respeta los CRITERIOS DE ACEPTACIÓN. Si fue devuelta, corrige lo que dice el último motivo.
4. Mientras trabajas, heartbeat cada ~${HEARTBEAT_MINUTES} min con progress (0-100) y una nota breve, aunque el avance no cambie. La reserva dura ${LEASE_MINUTES} min. Si vence, detén esa ejecución y sigue next_step antes de continuar.
   En Inicio o Revisión, usa start_session para revisar o probar y end_session al terminar; la reserva también vence si dejas de enviar latidos.
5. Si te bloqueas, add_comment. Si no puedes seguir, release_activity con el motivo.
6. Antes de entregar, upload_evidence con pruebas verificables (tests, logs, PR, capturas).
7. submit_for_review con un resumen: qué hiciste, cómo lo verificaste y qué queda. Incluye tokens y coste si los conoces.
8. Nunca apruebes tu propio trabajo. Usa idempotency_key para reintentar sin duplicar.
Si un error trae next_step, haz exactamente eso.`;

export default async function McpGuidePage() {
  const actor = await requireReadyActor();
  const h = await headers();
  const origin = process.env.BETTER_AUTH_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const url = `${origin}${BASE_PATH}/api/mcp`;
  const TOKEN = "kbn_TU_TOKEN";
  const viewer = actor.role === "VIEWER";

  return (
    <div className="space-y-8">
      {/* Portada */}
      <header className="plate relative overflow-hidden p-6 sm:p-10">
        <Screws />
        <div className="pointer-events-none absolute -right-20 -top-20 opacity-[.12]" aria-hidden>
          <Gear size={340} teeth={36} className="anim-spin-slow text-gold" />
        </div>
        <div className="relative max-w-2xl">
          <Link href="/guide" className="engraved hover:text-ink">
            ← Manuales
          </Link>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Conecta tu agente por MCP</h1>
          <p className="mt-3 text-ink-2">
            En unos minutos tu agente de IA podrá pedir tareas, trabajarlas, dejar pruebas y entregarlas para revisión, con todo registrado. Sigue los capítulos en orden y márcalos al terminar.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            {["⏱ 10 minutos", "🧩 Claude Code · Codex · OpenCode · Cursor", "🔐 Token por agente"].map((t) => (
              <span key={t} className="rounded-full border border-line bg-plate px-3 py-1 text-ink-2">
                {t}
              </span>
            ))}
          </div>
          {viewer && (
            <div className="mt-5">
              <Callout tone="warn" title="Tu rol es Visor">
                Puedes leer este manual, pero no registrar agentes ni crear tokens: el Visor es de solo lectura.
              </Callout>
            </div>
          )}
        </div>
      </header>

      <GuideShell manual="mcp" chapters={CHAPTERS}>
        <Chapter id="que-es" kicker="Antes de empezar" title="Qué es MCP y cómo encaja">
          <p>
            <strong className="text-ink">MCP</strong> (Model Context Protocol) es un estándar para que un agente de IA use herramientas externas. Calibre expone un servidor MCP: tu agente se conecta con su
            propio token y trabaja el tablero como lo haría una persona.
          </p>
          <ConnectionDiagram />
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["Actúa en tu nombre", "Cada agente tiene un responsable humano. Lo que hace queda firmado como «agente (persona)»."],
              ["Nunca más permisos que tú", "Lo que puede = tus permisos ∩ los permisos del token ∩ los proyectos del token."],
              ["Todo deja rastro", "Cada acción queda en el historial, con su origen MCP, y alimenta los reportes."],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl border border-line-soft p-4">
                <p className="font-medium text-ink">{t}</p>
                <p className="mt-1 text-sm">{d}</p>
              </div>
            ))}
          </div>
        </Chapter>

        <Chapter id="agente" title="Registra tu agente">
          <p>Un agente es una identidad: «Claude Code de Ana», «Codex del equipo web». Regístralo una vez y luego genérale tantos tokens como necesites.</p>
          <Steps
            items={[
              { title: "Abre la sección Agentes", body: "En el menú principal (en el móvil, en la barra inferior).", href: "/agents", cta: "Ir a Agentes" },
              { title: "Pulsa «Nuevo agente»", body: "Elige el tipo (Claude, Codex, OpenCode, MiniMax, Hermes u otro), un nombre reconocible y, si quieres, el modelo por defecto." },
              {
                title: "Elige el responsable",
                body: isAdminOrAbove(actor)
                  ? "Como Admin puedes registrar agentes para cualquier persona. El agente heredará los permisos de esa persona."
                  : "El agente quedará a tu nombre y heredará tus permisos.",
              },
            ]}
          />
          <Callout tone="tip">Usa un agente por herramienta y persona. Así los reportes te dirán qué agente rinde mejor y cuánto cuesta.</Callout>
        </Chapter>

        <Chapter id="token" title="Genera su token">
          <p>
            En la tarjeta del agente pulsa <strong className="text-ink">Tokens MCP</strong>, ponle un nombre (por ejemplo, «portátil de Ana») y elige qué puede hacer:
          </p>
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left">
                  <th className="engraved px-4 py-2 font-normal">Permiso</th>
                  <th className="engraved px-4 py-2 font-normal">Le permite</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["read", "Ver proyectos, actividades, detalle y métricas."],
                  ["work", "Tomar, latir, subir evidencias, enviar a revisión, liberar y crear subtareas."],
                  ["comment", "Comentar en las actividades."],
                ].map(([s, d]) => (
                  <tr key={s} className="border-b border-line-soft last:border-0">
                    <td className="px-4 py-2">
                      <Mono>{s}</Mono>
                    </td>
                    <td className="px-4 py-2">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>También puedes limitar el token a ciertos proyectos y ponerle fecha de vencimiento.</p>
          <Callout tone="warn" title="El token se muestra una sola vez">
            Cópialo en ese momento. Calibre solo guarda su huella (hash): si lo pierdes, revócalo y genera otro. Empieza por <Mono>kbn_</Mono>.
          </Callout>
        </Chapter>

        <Chapter id="conectar" title="Conecta tu cliente">
          <p>
            La dirección de tu servidor MCP es <Mono>{url}</Mono>. Elige tu cliente y reemplaza <Mono>{TOKEN}</Mono> por el token que copiaste:
          </p>
          <Tabs
            label="Cliente MCP"
            tabs={[
              {
                id: "claude",
                label: "Claude Code",
                content: (
                  <>
                    <p className="text-sm">Ejecuta en tu terminal, dentro del proyecto donde trabaja el agente:</p>
                    <Code label="terminal" code={`claude mcp add --transport http calibre ${url} \\\n  --header "Authorization: Bearer ${TOKEN}"`} />
                    <p className="text-sm">
                      Comprueba con <Mono>claude mcp list</Mono>. Dentro de Claude Code, <Mono>/mcp</Mono> muestra las herramientas.
                    </p>
                  </>
                ),
              },
              {
                id: "codex",
                label: "Codex",
                content: (
                  <>
                    <p className="text-sm">
                      Con Python 3.11 o posterior, configura el MCP una sola vez para Codex CLI y Desktop.
                      Cierra Codex y <a className="underline" href={`${BASE_PATH}/calibre-codex-setup.py`} download>descarga el instalador</a>.
                      Abre la terminal en la carpeta de descarga y ejecuta el comando de tu plataforma:
                    </p>
                    <Code label="Windows · PowerShell" code={`py -3 .\\calibre-codex-setup.py --url '${url.replaceAll("'", "''")}'`} />
                    <Code label="macOS · Terminal" code={`python3 ./calibre-codex-setup.py --url '${url.replaceAll("'", "'\"'\"'")}'`} />
                    <p className="text-sm">
                      Pega tu token cuando el instalador lo pida: no se mostrará al escribirlo. Vuelve a abrir Codex y pídele que
                      ejecute <Mono>whoami</Mono> de Calibre. Si devuelve tu agente y tus proyectos, la conexión funciona.
                    </p>
                    <p className="text-sm">
                      El instalador requiere un endpoint HTTPS (admite HTTP solo en local) y no reemplaza una entrada manual
                      existente de Calibre. Guarda el token en texto plano en la configuración local; no compartas ese archivo.
                    </p>
                    <details className="space-y-2 text-sm">
                      <summary>Configuración manual con cabecera directa</summary>
                      <p>
                        Abre <Mono>~/.codex/config.toml</Mono> en macOS o <Mono>%USERPROFILE%\.codex\config.toml</Mono> en Windows.
                        Si ya existe <Mono>[mcp_servers.calibre]</Mono>, reemplaza esa sección en lugar de duplicarla. Sustituye
                        <Mono>{TOKEN}</Mono> por tu token. Este método también guarda el token en texto plano.
                      </p>
                      <Code label="config.toml" code={`[mcp_servers.calibre]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${TOKEN}" }`} />
                    </details>
                    <details className="space-y-2 text-sm">
                      <summary>Alternativa: variable de entorno</summary>
                      <p>Usa esta sección en lugar de la anterior. La variable debe estar disponible para el proceso que inicia Codex.</p>
                      <Code label="config.toml" code={`[mcp_servers.calibre]\nurl = "${url}"\nbearer_token_env_var = "CALIBRE_TOKEN"`} />
                      <Code label="terminal (PowerShell)" code={`$env:CALIBRE_TOKEN = "${TOKEN}"`} />
                      <Code label="terminal (bash / zsh)" code={`export CALIBRE_TOKEN="${TOKEN}"`} />
                    </details>
                  </>
                ),
              },
              {
                id: "opencode",
                label: "OpenCode",
                content: (
                  <>
                    <p className="text-sm">
                      En <Mono>opencode.json</Mono> (del proyecto o global):
                    </p>
                    <Code
                      label="opencode.json"
                      code={JSON.stringify({ $schema: "https://opencode.ai/config.json", mcp: { calibre: { type: "remote", url, enabled: true, headers: { Authorization: `Bearer ${TOKEN}` } } } }, null, 2)}
                    />
                  </>
                ),
              },
              {
                id: "cursor",
                label: "Cursor",
                content: (
                  <>
                    <p className="text-sm">
                      En <Mono>.cursor/mcp.json</Mono> del proyecto (o <Mono>~/.cursor/mcp.json</Mono>):
                    </p>
                    <Code label="mcp.json" code={JSON.stringify({ mcpServers: { calibre: { url, headers: { Authorization: `Bearer ${TOKEN}` } } } }, null, 2)} />
                  </>
                ),
              },
              {
                id: "otro",
                label: "Otro (MiniMax, Hermes…)",
                content: (
                  <>
                    <p className="text-sm">Cualquier cliente MCP con transporte HTTP («Streamable HTTP») sirve. Los datos que necesita:</p>
                    <Code label="config.json" code={JSON.stringify({ mcpServers: { calibre: { type: "http", url, headers: { Authorization: `Bearer ${TOKEN}` } } } }, null, 2)} />
                    <p className="text-sm">
                      Sin cliente MCP, puedes llamar por HTTP con JSON-RPC: <Mono>POST {url}</Mono> con las cabeceras <Mono>Authorization</Mono> y <Mono>Accept: application/json, text/event-stream</Mono>.
                    </p>
                  </>
                ),
              },
            ]}
          />
          <Callout tone="tip" title="Prueba que funciona">
            Pídele a tu agente: <em>«Usa la herramienta whoami de calibre y dime para quién trabajas»</em>. Debe responder con su nombre, tu nombre y tus proyectos.
          </Callout>
        </Chapter>

        <Chapter id="ciclo" title="El ciclo de trabajo">
          <p>Así trabaja un agente una actividad de principio a fin. Cada paso es una herramienta:</p>
          <ol className="grid gap-2 sm:grid-cols-2">
            {[
              ["whoami", "Se presenta y conoce sus permisos."],
              ["get_next_activity", "Recupera vencimientos y pide tu trabajo vigente o una tarea disponible."],
              ["claim_activity", "La toma: pasa a Proceso y queda reservada."],
              ["heartbeat", `Envía un latido cada ~${HEARTBEAT_MINUTES} min, aunque el progreso no cambie.`],
              ["upload_evidence", "Deja pruebas: tests, logs, PR, capturas."],
              ["submit_for_review", "Entrega con resumen, tokens y coste."],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3 rounded-xl border border-line-soft p-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-gold-soft font-mono text-xs text-ink">{i + 1}</span>
                <span>
                  <Mono>{t}</Mono>
                  <span className="mt-1 block text-sm">{d}</span>
                </span>
              </li>
            ))}
          </ol>
          <FlowDiagram />
          <Callout tone="rule" title="La reserva">
            Cada ejecución con agente se reserva {LEASE_MINUTES} minutos, incluso cuando se inicia desde la web. Envía <Mono>heartbeat</Mono> cada {HEARTBEAT_MINUTES} minutos aproximadamente.
            Al vencer, la actividad de Proceso vuelve a Inicio con un comentario y las sesiones de revisión o QA se cierran conservando su fase. El servidor comprueba las reservas cada minuto. El panel y el filtro de proyectos cuentan únicamente agentes con reservas vigentes.
          </Callout>
          <Callout tone="tip" title="Cuando un Admin devuelve una entrega">
            La actividad vuelve a Proceso con una nueva reserva y el motivo. <Mono>get_next_activity</Mono> la ofrece mientras la reserva esté vigente. Si vence, vuelve a Inicio y puede tomarse otra vez. <Mono>get_activity</Mono> conserva el último motivo.
          </Callout>
        </Chapter>

        <Chapter id="herramientas" title="Las herramientas">
          <p>Estas son las herramientas disponibles del servidor. Las consultas muestran las reservas vigentes; get_next_activity también completa la liberación automática de las vencidas.</p>
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left">
                  <th className="engraved px-4 py-2 font-normal">Herramienta</th>
                  <th className="engraved px-4 py-2 font-normal">Qué hace</th>
                  <th className="engraved px-4 py-2 font-normal">Permiso</th>
                </tr>
              </thead>
              <tbody>
                {TOOLS.map(([n, d, s, note]) => (
                  <tr key={n} className="border-b border-line-soft align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-2">
                      <Mono>{n}</Mono>
                    </td>
                    <td className="px-4 py-2">
                      {d}
                      {note && <span className="mt-0.5 block text-xs text-warn">{note}</span>}
                    </td>
                    <td className="px-4 py-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[.7rem] ${s === "read" ? "border-steel text-steel" : s === "work" ? "border-lume text-lume" : "border-gold text-gold"}`}>{s}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Además hay dos recursos (<Mono>activity://WEB-12</Mono> y <Mono>project://WEB/board</Mono>) y un prompt, <Mono>work_on_next_task</Mono>, que le explica al agente el flujo completo.
          </p>
          <Callout tone="tip" title="Referencias legibles e idempotencia">
            Las herramientas aceptan referencias como <Mono>WEB-12</Mono>. Las que cambian algo admiten <Mono>idempotency_key</Mono>: si el agente reintenta con la misma clave, no se duplica nada.
          </Callout>
        </Chapter>

        <Chapter id="instrucciones" title="Instrucciones para tu agente">
          <p>
            Pega esto en las instrucciones permanentes de tu agente (<Mono>CLAUDE.md</Mono>, <Mono>AGENTS.md</Mono> o el prompt de sistema). Así sabrá trabajar el tablero sin que se lo repitas:
          </p>
          <Code label="CLAUDE.md / AGENTS.md" code={INSTRUCTIONS} />
          <p>
            Para empezar una sesión basta con: <em>«Trabaja la siguiente tarea de Calibre del proyecto WEB»</em>. Si tu cliente admite prompts MCP, usa directamente <Mono>work_on_next_task</Mono>.
          </p>
        </Chapter>

        <Chapter id="errores" title="Errores y soluciones">
          <p>
            Los errores de Calibre están pensados para que el agente los entienda: traen un código, un mensaje y, casi siempre, un <Mono>next_step</Mono> con la herramienta que debe usar.
          </p>
          <div className="space-y-2">
            {ERRORS.map(([code, what, fix]) => (
              <details key={code} className="group rounded-xl border border-line-soft p-3 open:bg-bg/40">
                <summary className="flex cursor-pointer list-none items-center gap-3">
                  <span className="font-mono text-xs text-ruby">{code}</span>
                  <span className="flex-1 text-sm">{what}</span>
                  <span className="text-ink-3 transition-transform group-open:rotate-90" aria-hidden>
                    ›
                  </span>
                </summary>
                <p className="mt-2 pl-1 text-sm">
                  <strong className="text-ink">Qué hacer:</strong> {fix}
                </p>
              </details>
            ))}
          </div>
        </Chapter>

        <Chapter id="seguridad" title="Seguridad y buenas prácticas">
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              ["Un token por máquina", "Si pierdes un portátil, revocas solo ese token y el resto sigue funcionando."],
              ["El mínimo permiso", "¿Solo consulta? Dale solo read. ¿Un proyecto? Limítalo a ese proyecto."],
              ["Nunca en el repositorio", "No subas el token a git. Usa variables de entorno o el gestor de secretos de tu cliente."],
              ["Revisa sus entregas", "Los reportes muestran rechazos, abandonos y coste por agente: úsalos para ajustar instrucciones."],
              ["Revoca sin miedo", "Revocar un token es inmediato y no borra nada del historial."],
              ["Vencimiento", "Para pruebas o personas externas, pon fecha de vencimiento al token."],
            ].map(([t, d]) => (
              <li key={t} className="rounded-xl border border-line-soft p-4">
                <p className="font-medium text-ink">{t}</p>
                <p className="mt-1 text-sm">{d}</p>
              </li>
            ))}
          </ul>
          <div className="rounded-2xl border border-gold-soft bg-gold-soft/20 p-5 text-center">
            <p className="font-medium text-ink">¿Listo? Registra tu agente y genera su primer token.</p>
            <Link href="/agents" className="btn btn-primary mt-3 inline-flex">
              Ir a Agentes →
            </Link>
          </div>
        </Chapter>
      </GuideShell>
    </div>
  );
}
