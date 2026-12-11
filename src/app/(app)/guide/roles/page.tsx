import Link from "next/link";
import { requireReadyActor } from "@/core/session";
import { ROLES } from "@/db/schema";
import { Gear, ROLE_LABEL, Screws } from "@/components/ui";
import { SHORTCUTS } from "@/components/shortcuts";
import { Chapter, GuideShell } from "../guide-ui";
import { Callout, FlowDiagram, Kbd, Mono } from "../parts";
import { GLOSSARY, ROLE_STORY } from "../content";
import { RoleExplorer } from "./role-explorer";

export const metadata = { title: "Manual de roles · Calibre" };

const CHAPTERS = [
  { id: "tu-rol", title: "Tu rol" },
  { id: "roles", title: "Los cinco roles" },
  { id: "permisos", title: "Hasta dónde llegas" },
  { id: "flujo", title: "El camino de una actividad" },
  { id: "primeros-pasos", title: "Tus primeros pasos" },
  { id: "agentes", title: "Tú y tus agentes" },
  { id: "atajos", title: "Atajos y filtros" },
  { id: "glosario", title: "Glosario" },
];

export default async function RolesGuidePage() {
  const actor = await requireReadyActor();
  const me = ROLE_STORY[actor.role];
  const first = actor.name.split(" ")[0];
  const admin = actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";

  return (
    <div className="space-y-8">
      <header className="plate relative overflow-hidden p-6 sm:p-10">
        <Screws />
        <div className="pointer-events-none absolute -right-24 -top-24 opacity-[.12]" aria-hidden>
          <Gear size={360} teeth={40} className="anim-spin-rev text-gold" />
        </div>
        <div className="relative max-w-2xl">
          <Link href="/guide" className="engraved hover:text-ink">
            ← Manuales
          </Link>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Roles y permisos</h1>
          <p className="mt-3 text-ink-2">
            {first}, aquí tienes todo lo que puedes hacer en Calibre, lo que hacen los demás y cómo fluye el trabajo entre personas y agentes. Ocho capítulos cortos; márcalos al terminar.
          </p>
        </div>
      </header>

      <GuideShell manual="roles" chapters={CHAPTERS}>
        <Chapter id="tu-rol" kicker="Empieza aquí" title={`Eres ${ROLE_LABEL[actor.role]}`}>
          <div className="relative overflow-hidden rounded-2xl border border-gold-soft bg-gold-soft/15 p-6">
            <p className="engraved">{me.tagline}</p>
            <p className="mt-2 text-xl font-medium text-ink">{me.metaphor}</p>
            <p className="mt-3">{me.summary}</p>
          </div>
          <Callout tone="tip" title="¿Necesitas otro rol?">
            Los roles los asigna el Super Admin desde Usuarios.{" "}
            {actor.role === "SUPER_ADMIN" ? "Eres tú: puedes cambiar el rol de cualquiera, salvo quitarte el tuyo." : "Pídeselo si tu trabajo lo requiere."}
          </Callout>
        </Chapter>

        <Chapter id="roles" title="Los cinco roles">
          <div className="grid gap-3 sm:grid-cols-2">
            {ROLES.map((r) => (
              <div key={r} className={`relative rounded-xl border p-4 ${r === actor.role ? "border-gold bg-gold-soft/15" : "border-line-soft"}`}>
                {r === actor.role && <span className="absolute right-3 top-3 rounded-full bg-gold px-2 py-0.5 text-[.6rem] text-plate">TÚ</span>}
                <p className="engraved !text-[.6rem]">{ROLE_STORY[r].tagline}</p>
                <p className="mt-1 font-medium text-ink">{ROLE_LABEL[r]}</p>
                <p className="mt-1 text-sm">{ROLE_STORY[r].summary}</p>
              </div>
            ))}
          </div>
          <p className="text-sm">
            De más a menos poder: <strong className="text-ink">Super Admin</strong> → <strong className="text-ink">Admin</strong> → <strong className="text-ink">QA</strong> (todo en la actividad, sin eliminar ni aprobar) → <strong className="text-ink">Trabajador</strong> (actúa solo en lo suyo) y{" "}
            <strong className="text-ink">Visor</strong> (ve todo, no cambia nada).
          </p>
        </Chapter>

        <Chapter id="permisos" title="Hasta dónde llegas">
          <p>Elige un rol para ver qué puede hacer, o compara los cinco. El tuyo viene seleccionado.</p>
          <RoleExplorer mine={actor.role} />
          <Callout tone="rule" title="La regla de oro">
            Los permisos se comprueban siempre en el servidor, tanto en la web como por MCP. Si un botón no aparece es porque tu rol no lo permite; y aunque alguien lo intentara a mano, el servidor lo
            rechazaría.
          </Callout>
        </Chapter>

        <Chapter id="flujo" title="El camino de una actividad">
          <p>Toda actividad recorre las mismas cuatro fases. Puedes moverla arrastrando la tarjeta o con los botones de su panel de detalle.</p>
          <FlowDiagram highlightAdmin={admin} />
          <ul className="space-y-2 text-sm">
            <li>
              <strong className="text-ink">Tomar</strong> exige elegir quién trabaja: un agente o «trabajo humano». Se abre una <em>ejecución</em>.
            </li>
            <li>
              <strong className="text-ink">Enviar a Revisión</strong> exige al menos una evidencia de esa ejecución y un resumen.
            </li>
            <li>
              <strong className="text-ink">Aprobar, devolver o reabrir</strong> es cosa de Admin. Devolver y reabrir piden motivo, que el trabajador (o su agente) verá al retomarla.
            </li>
            <li>
              <strong className="text-ink">Columnas personalizadas</strong>: un Admin puede añadir columnas (p. ej. «En QA»), pero cada una pertenece a una fase, así que las reglas no cambian.
            </li>
          </ul>
          {actor.role === "WORKER" && (
            <Callout tone="tip" title="Para ti">
              Puedes llevar tus actividades hasta Revisión. Si intentas pasarlas a Terminado, Calibre te dirá que solo un Admin puede aprobar: es lo esperado.
            </Callout>
          )}
          {admin && (
            <Callout tone="tip" title="Para ti">
              El panel te muestra la cola «Esperando revisión» ordenada por tiempo de espera. Es el cuello de botella típico cuando trabajan agentes: atiéndela a menudo.
            </Callout>
          )}
        </Chapter>

        <Chapter id="primeros-pasos" title="Tus primeros pasos">
          <p>Un recorrido pensado para tu rol. Cada paso te lleva a donde se hace:</p>
          <ol className="grid gap-3 sm:grid-cols-2">
            {me.firstSteps.map((s, i) => (
              <li key={s.text}>
                <Link href={s.href} className="group flex h-full items-start gap-3 rounded-xl border border-line-soft p-4 transition-colors hover:border-gold hover:bg-gold-soft/10">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gold font-mono text-sm text-gold">{i + 1}</span>
                  <span className="flex-1 text-sm text-ink">{s.text}</span>
                  <span className="text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden>
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </Chapter>

        <Chapter id="agentes" title="Tú y tus agentes">
          <p>
            Un agente de IA trabaja <strong className="text-ink">en nombre de una persona</strong> y hereda sus permisos, nunca más. Si tú no puedes aprobar, tu agente tampoco. En el historial verás sus acciones como
            «Claude Code de Ana (Ana)».
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["Tus permisos", "lo que tu rol te deja hacer"],
              ["∩ los del token", "read, work, comment"],
              ["∩ sus proyectos", "si el token está limitado"],
            ].map(([a, b]) => (
              <div key={a} className="rounded-xl border border-line-soft p-4 text-center">
                <p className="font-mono text-ink">{a}</p>
                <p className="mt-1 text-xs">{b}</p>
              </div>
            ))}
          </div>
          {actor.role === "VIEWER" ? (
            <Callout tone="warn">Como Visor no puedes registrar agentes ni crear tokens.</Callout>
          ) : (
            <Link href="/guide/mcp" className="btn btn-primary inline-flex">
              Aprende a conectar tu agente →
            </Link>
          )}
        </Chapter>

        <Chapter id="atajos" title="Atajos y filtros">
          <p>Calibre se maneja muy rápido con el teclado:</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {SHORTCUTS.map(([k, d]) => (
              <div key={k} className="flex items-center justify-between gap-3 rounded-lg border border-line-soft px-3 py-2 text-sm">
                <span>{d}</span>
                <Kbd>{k}</Kbd>
              </div>
            ))}
          </div>
          <p>En el buscador del tablero puedes combinar filtros:</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ["fase:revision", "por fase (inicio, proceso, revision, fin)"],
              ["p:p0", "por prioridad (p0 crítica … p3 baja)"],
              ["agent:codex", "por agente en ejecución (o agent:none)"],
              ["@ana", "por persona asignada"],
              ["is:mine", "las tuyas (también running, returned, overdue)"],
              ["login error", "texto libre: título, referencia o persona"],
            ].map(([f, d]) => (
              <div key={f} className="flex items-center gap-3 rounded-lg border border-line-soft px-3 py-2 text-sm">
                <Mono>{f}</Mono>
                <span className="text-xs">{d}</span>
              </div>
            ))}
          </div>
        </Chapter>

        <Chapter id="glosario" title="Glosario">
          <dl className="grid gap-3 sm:grid-cols-2">
            {GLOSSARY.map(([t, d]) => (
              <div key={t} className="rounded-xl border border-line-soft p-4">
                <dt className="font-medium text-ink">{t}</dt>
                <dd className="mt-1 text-sm">{d}</dd>
              </div>
            ))}
          </dl>
          <div className="rounded-2xl border border-gold-soft bg-gold-soft/20 p-5 text-center">
            <p className="font-medium text-ink">Ya conoces el taller. ¿Seguimos con los agentes?</p>
            <Link href="/guide/mcp" className="btn btn-primary mt-3 inline-flex">
              Manual de MCP →
            </Link>
          </div>
        </Chapter>
      </GuideShell>
    </div>
  );
}
