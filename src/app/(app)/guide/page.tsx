import Link from "next/link";
import { requireReadyActor } from "@/core/session";
import { Gear, ROLE_LABEL, Screws } from "@/components/ui";
import { ManualProgress } from "./guide-ui";
import { ROLE_STORY } from "./content";

export const metadata = { title: "Manuales · Calibre" };

export default async function GuideHome() {
  const actor = await requireReadyActor();
  const first = actor.name.split(" ")[0];

  const manuals = [
    {
      href: "/guide/roles",
      manual: "roles",
      chapters: 8,
      kicker: "Manual I · Para todos",
      title: "Roles y permisos",
      text: "Qué puedes hacer según tu rol, hasta dónde llegas, cómo fluye una actividad y tus primeros pasos.",
      time: "8 min",
      art: (
        <svg viewBox="0 0 120 120" className="h-28 w-28" aria-hidden>
          <circle cx="60" cy="60" r="54" fill="none" stroke="var(--line)" />
          {Array.from({ length: 60 }).map((_, i) => (
            <line key={i} x1="60" y1="8" x2="60" y2={i % 5 ? 11 : 15} stroke={i % 15 ? "var(--line)" : "var(--gold)"} strokeWidth={i % 5 ? 0.7 : 1.4} transform={`rotate(${i * 6} 60 60)`} />
          ))}
          {[0, 90, 180, 270].map((a, i) => (
            <g key={a} transform={`rotate(${a} 60 60)`}>
              <circle cx="60" cy="27" r="6" fill="var(--plate)" stroke={["var(--gold)", "var(--lume)", "var(--steel)", "var(--ink-3)"][i]} strokeWidth="1.5" />
            </g>
          ))}
          <circle cx="60" cy="60" r="10" fill="var(--gold-soft)" stroke="var(--gold)" />
        </svg>
      ),
    },
    {
      href: "/guide/mcp",
      manual: "mcp",
      chapters: 9,
      kicker: "Manual II · Para quien usa agentes",
      title: "Conecta tu agente por MCP",
      text: "Registra tu agente, genera su token, conéctalo a Claude Code, Codex, OpenCode o Cursor y aprende su ciclo de trabajo.",
      time: "10 min",
      art: <Gear size={112} teeth={24} className="anim-spin-slow text-gold" />,
    },
  ];

  return (
    <div className="space-y-8">
      <header className="plate relative overflow-hidden p-8 sm:p-12">
        <Screws />
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden items-center opacity-[.10] md:flex" aria-hidden>
          <Gear size={420} teeth={44} className="anim-spin-slow -mr-28 text-gold" />
        </div>
        <div className="relative max-w-2xl">
          <p className="engraved">Escuela de relojería</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">Aprende Calibre</h1>
          <p className="mt-4 text-lg text-ink-2">
            Hola, {first}. Eres <strong className="text-ink">{ROLE_LABEL[actor.role]}</strong>: {ROLE_STORY[actor.role].tagline.toLowerCase()}. Dos manuales cortos y prácticos te llevan de cero a dominar el taller,
            con o sin agentes.
          </p>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-2">
        {manuals.map((m) => (
          <Link key={m.href} href={m.href} className="plate group relative flex flex-col gap-5 overflow-hidden p-7 transition-all hover:-translate-y-1 hover:shadow-lift sm:flex-row sm:items-center">
            <Screws />
            <div className="grid shrink-0 place-items-center">{m.art}</div>
            <div className="min-w-0 flex-1">
              <p className="engraved">{m.kicker}</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-tight group-hover:underline">{m.title}</h2>
              <p className="mt-2 text-sm text-ink-2">{m.text}</p>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <span className="text-xs text-ink-3">
                  ⏱ {m.time} · {m.chapters} capítulos
                </span>
                <ManualProgress manual={m.manual} total={m.chapters} />
              </div>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-lume">
                Empezar <span className="transition-transform group-hover:translate-x-1">→</span>
              </span>
            </div>
          </Link>
        ))}
      </div>

      <section className="plate p-6">
        <p className="engraved">Atajos para aprender rápido</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[
            ["Ctrl + K", "Busca cualquier cosa: actividades, proyectos, páginas."],
            ["Panel", "Tu punto de partida: qué te toca, qué espera revisión y qué hacen los agentes."],
            ["Mi perfil", "Cambia tu clave, tu nombre y el tema; mira tus sesiones y agentes."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl border border-line-soft p-4">
              <p className="font-mono text-sm text-gold">{t}</p>
              <p className="mt-1 text-sm text-ink-2">{d}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
