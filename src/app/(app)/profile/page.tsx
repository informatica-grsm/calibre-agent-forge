import Link from "next/link";
import { currentSessionId, requireReadyActor } from "@/core/session";
import { getProfile } from "@/core/users";
import { DialRing, Gear, ROLE_LABEL, Screws } from "@/components/ui";
import { PasswordForm } from "@/components/password-form";
import { NameForm, RevokeSessions, ThemePicker } from "./profile-controls";

export const metadata = { title: "Mi perfil · Calibre" };

function device(ua: string | null) {
  if (!ua) return "Dispositivo desconocido";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : /node|undici/i.test(ua) ? "Script / API" : "Navegador";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} · ${os}` : browser;
}
const fmt = (d: Date | null) => (d ? d.toLocaleDateString("es", { day: "2-digit", month: "long", year: "numeric" }) : "—");

export default async function ProfilePage() {
  const actor = await requireReadyActor();
  const sid = (await currentSessionId()) ?? "";
  const p = await getProfile(actor, sid);
  const initials = actor.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const others = p.sessions.filter((s) => !s.current).length;
  const totalOpen = p.stats.open + p.stats.done30;

  return (
    <div className="space-y-6">
      {/* Cabecera: esfera con iniciales y datos */}
      <section className="plate relative overflow-hidden p-6 sm:p-8">
        <Screws />
        <div className="pointer-events-none absolute -right-16 -top-16 opacity-[.08]" aria-hidden>
          <Gear size={260} teeth={32} className="anim-spin-slow text-gold" />
        </div>
        <div className="relative flex flex-wrap items-center gap-6">
          <div className="relative grid h-20 w-20 shrink-0 sm:h-24 sm:w-24 place-items-center rounded-full border border-line bg-plate-2 shadow-inner">
            <svg className="absolute inset-0" viewBox="0 0 96 96" aria-hidden>
              {Array.from({ length: 60 }).map((_, i) => (
                <line key={i} x1="48" y1="3" x2="48" y2={i % 5 ? 6 : 9} stroke={i % 5 ? "var(--line)" : "var(--gold)"} strokeWidth={i % 5 ? 0.8 : 1.4} transform={`rotate(${i * 6} 48 48)`} />
              ))}
            </svg>
            <span className="font-mono text-2xl tracking-wider">{initials}</span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="engraved">{ROLE_LABEL[actor.role]}</p>
            <h1 className="mt-1 break-words text-2xl font-semibold tracking-tight sm:text-3xl">{actor.name}</h1>
            <p className="mt-1 break-all font-mono text-sm text-ink-2">{actor.email}</p>
            <p className="mt-2 text-xs text-ink-3">
              Miembro desde {fmt(p.createdAt)} · Clave cambiada {p.passwordChangedAt ? `el ${fmt(p.passwordChangedAt)}` : "nunca"}
            </p>
          </div>
        </div>

        <dl className="relative mt-6 grid grid-cols-2 gap-4 border-t border-line-soft pt-5 sm:grid-cols-4">
          {(
            [
              ["Abiertas", p.stats.open, "var(--lume)"],
              ["En revisión", p.stats.review, "var(--gold)"],
              ["Terminadas · 30 d", p.stats.done30, "var(--ok)"],
              ["Agentes", p.agents.length, "var(--steel)"],
            ] as const
          ).map(([label, v, color], i) => (
            <div key={label} className="flex items-center gap-3">
              <DialRing value={v} total={i === 3 ? Math.max(1, v) : Math.max(1, totalOpen)} color={color} size={40} />
              <div>
                <dd className="font-mono text-xl leading-none">{v}</dd>
                <dt className="engraved mt-1 !text-[.6rem]">{label}</dt>
              </div>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <section className="plate space-y-5 p-6">
          <div>
            <p className="engraved">Identidad</p>
            <h2 className="mt-1 text-lg font-medium">Datos de la cuenta</h2>
          </div>
          <NameForm name={actor.name} />
          <div className="rounded-lg border border-line-soft p-3 text-sm text-ink-2">
            El correo y el rol los gestiona el Super Admin.
          </div>
          <div>
            <p className="label">Tema</p>
            <ThemePicker />
          </div>
        </section>

        <section className="plate space-y-5 p-6">
          <div>
            <p className="engraved">Seguridad</p>
            <h2 className="mt-1 text-lg font-medium">Cambiar contraseña</h2>
          </div>
          <PasswordForm />
        </section>

        <section className="plate p-6">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="engraved">Sesiones</p>
              <h2 className="mt-1 text-lg font-medium">Dónde has entrado</h2>
            </div>
            <RevokeSessions count={others} />
          </div>
          <ul className="divide-y divide-line-soft">
            {p.sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className={`h-2 w-2 shrink-0 rounded-full ${s.current ? "bg-lume" : "bg-line"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{device(s.userAgent)}</span>
                  <span className="block text-xs text-ink-3" suppressHydrationWarning>
                    {s.ipAddress || "IP desconocida"} · activa {s.updatedAt.toLocaleString("es", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                </span>
                {s.current && <span className="rounded-full border border-lume/50 px-2 py-0.5 text-[.65rem] text-lume">Esta sesión</span>}
              </li>
            ))}
          </ul>
        </section>

        <section className="plate p-6">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="engraved">Movimientos a tu cargo</p>
              <h2 className="mt-1 text-lg font-medium">Mis agentes</h2>
            </div>
            <Link href="/agents" className="text-xs text-lume hover:underline">Gestionar →</Link>
          </div>
          {p.agents.length === 0 ? (
            <p className="py-4 text-sm text-ink-3">Aún no tienes agentes. Regístralos en Agentes para conectarlos por MCP.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {p.agents.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Gear size={18} className={a.active ? "anim-spin-slow text-lume" : "text-ink-3"} />
                  <span className="min-w-0 flex-1 truncate">{a.name}</span>
                  <span className="font-mono text-xs text-ink-3">{a.model ?? a.kind}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
