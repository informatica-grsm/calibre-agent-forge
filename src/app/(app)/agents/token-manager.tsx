"use client";

import { useActionState, useState, useSyncExternalStore, useTransition } from "react";
import { createTokenAction, revokeTokenAction, type TokenState } from "@/app/actions";
import { Modal } from "@/components/modal";
import { BASE_PATH } from "@/lib/base-path";

export type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  projectIds: string[] | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
};

const SCOPES = [
  { id: "read", label: "Leer", hint: "proyectos, actividades, detalle" },
  { id: "work", label: "Trabajar", hint: "tomar, evidencias, enviar, subtareas" },
  { id: "comment", label: "Comentar", hint: "escribir comentarios" },
];

const fmt = (d: Date | null) => (d ? new Date(d).toLocaleDateString("es", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const useOrigin = () =>
  useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );

export function TokenManager({
  agentId,
  agentName,
  tokens,
  projects,
  canManage,
}: {
  agentId: string;
  agentName: string;
  tokens: TokenRow[];
  projects: { id: string; key: string; name: string }[];
  canManage: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [state, action, pending] = useActionState<TokenState, FormData>(createTokenAction, undefined);
  const [busy, start] = useTransition();
  const origin = useOrigin();
  const active = tokens.filter((t) => !t.revokedAt && (!t.expiresAt || new Date(t.expiresAt) > new Date()));

  return (
    <>
      <button className="btn h-8 text-xs" onClick={() => setOpen(true)}>
        Tokens MCP · {active.length}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Acceso MCP · ${agentName}`}>
        <div className="space-y-5">
          {state?.secret ? (
            <SecretBox secret={state.secret} origin={origin} />
          ) : (
            <p className="text-sm text-ink-2">
              Cada token permite a este agente usar el tablero por MCP en nombre de su responsable. Nunca tendrá más permisos que él. Solo se muestra una vez al crearlo.
            </p>
          )}

          <ul className="divide-y divide-line-soft rounded-xl border border-line">
            {tokens.length === 0 && <li className="p-4 text-center text-sm text-ink-3">Sin tokens todavía.</li>}
            {tokens.map((t) => {
              const expired = t.expiresAt && new Date(t.expiresAt) < new Date();
              const status = t.revokedAt ? "Revocado" : expired ? "Caducado" : "Activo";
              return (
                <li key={t.id} className={`flex items-center gap-3 p-3 text-sm ${status !== "Activo" ? "opacity-55" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      <span className="font-medium">{t.name}</span>
                      <code className="font-mono text-xs text-ink-3">{t.prefix}…</code>
                    </p>
                    <p className="text-xs text-ink-3">
                      {t.scopes.join(" · ")} · {t.projectIds ? `${t.projectIds.length} proyecto(s)` : "todos sus proyectos"} · caduca {fmt(t.expiresAt)} · último uso {fmt(t.lastUsedAt)}
                    </p>
                  </div>
                  <span className={`text-xs ${status === "Activo" ? "text-ok" : "text-ruby"}`}>{status}</span>
                  {canManage && status === "Activo" && (
                    <button
                      className="btn h-7 text-xs text-ruby"
                      disabled={busy}
                      onClick={() => confirm(`¿Revocar «${t.name}»? El agente perderá el acceso al instante.`) && start(async () => void (await revokeTokenAction(t.id)))}
                    >
                      Revocar
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

          {canManage &&
            (creating && !state?.secret ? (
              <form action={action} className="space-y-4 rounded-xl border border-dashed border-line p-4">
                <input type="hidden" name="agentId" value={agentId} />
                <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
                  <div>
                    <label className="label" htmlFor="tk-name">Nombre</label>
                    <input id="tk-name" name="name" required placeholder="Portátil de Ana · local" className="field" />
                  </div>
                  <div>
                    <label className="label" htmlFor="tk-exp">Caducidad</label>
                    <select id="tk-exp" name="expiresInDays" defaultValue="90" className="field">
                      <option value="7">7 días</option>
                      <option value="30">30 días</option>
                      <option value="90">90 días</option>
                      <option value="365">1 año</option>
                      <option value="0">Sin caducidad</option>
                    </select>
                  </div>
                </div>
                <fieldset>
                  <legend className="label">Permisos</legend>
                  <div className="flex flex-wrap gap-2">
                    {SCOPES.map((s) => (
                      <label key={s.id} className="chip-check" title={s.hint}>
                        <input type="checkbox" name="scopes" value={s.id} defaultChecked className="peer sr-only" />
                        <span className="rounded-full border border-line px-3 py-1 text-sm peer-checked:border-[var(--lume)] peer-checked:bg-lume-soft peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--lume)]">
                          {s.label}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {projects.length > 0 && (
                  <fieldset>
                    <legend className="label">Limitar a proyectos (opcional)</legend>
                    <div className="flex flex-wrap gap-2">
                      {projects.map((p) => (
                        <label key={p.id}>
                          <input type="checkbox" name="projectIds" value={p.id} className="peer sr-only" />
                          <span className="inline-block rounded-full border border-line px-3 py-1 text-sm peer-checked:border-[var(--gold)] peer-checked:bg-[color-mix(in_oklab,var(--gold)_14%,transparent)] peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--lume)]">
                            <span className="mr-1 font-mono text-xs text-gold">{p.key}</span>
                            {p.name}
                          </span>
                        </label>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-ink-3">Sin marcar: todos los proyectos que puede ver su responsable.</p>
                  </fieldset>
                )}
                {state?.error && <p role="alert" className="text-sm text-ruby">{state.error}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn" onClick={() => setCreating(false)}>
                    Cancelar
                  </button>
                  <button className="btn btn-primary" disabled={pending}>
                    {pending ? "Generando…" : "Generar token"}
                  </button>
                </div>
              </form>
            ) : (
              !state?.secret && (
                <div className="flex justify-end">
                  <button className="btn btn-primary" onClick={() => setCreating(true)}>
                    + Nuevo token
                  </button>
                </div>
              )
            ))}
        </div>
      </Modal>
    </>
  );
}

function SecretBox({ secret, origin }: { secret: string; origin: string }) {
  const url = `${origin}${BASE_PATH}/api/mcp`;
  const [tab, setTab] = useState<"claude" | "codex" | "json">("claude");
  const snippets = {
    claude: `claude mcp add --transport http calibre ${url} --header "Authorization: Bearer ${secret}"`,
    codex: `# ~/.codex/config.toml  (y en tu shell: CALIBRE_TOKEN=${secret})\n[mcp_servers.calibre]\nurl = "${url}"\nbearer_token_env_var = "CALIBRE_TOKEN"`,
    json: JSON.stringify({ mcpServers: { calibre: { type: "http", url, headers: { Authorization: `Bearer ${secret}` } } } }, null, 2),
  };
  return (
    <div className="space-y-3 rounded-xl border border-[var(--lume)] bg-lume-soft p-4">
      <p className="text-sm font-medium">Token creado. Cópialo ahora: no se volverá a mostrar.</p>
      <CopyField value={secret} />
      <div>
        <div role="tablist" className="mb-2 flex gap-1 text-xs">
          {(
            [
              ["claude", "Claude Code"],
              ["codex", "Codex"],
              ["json", "JSON (OpenCode, otros)"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={`rounded-md px-2.5 py-1 ${tab === id ? "bg-[var(--plate)] shadow-sm" : "text-ink-3"}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <CopyField value={snippets[tab]} multiline />
      </div>
    </div>
  );
}

function CopyField({ value, multiline }: { value: string; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className={`overflow-x-auto rounded-lg border border-line bg-[var(--plate)] p-3 pr-20 font-mono text-xs ${multiline ? "whitespace-pre" : "whitespace-nowrap"}`}>{value}</pre>
      <button
        type="button"
        className="btn absolute right-2 top-2 h-7 text-xs"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copiado ✓" : "Copiar"}
      </button>
    </div>
  );
}
