"use client";

import { useState, useTransition } from "react";
import { deactivateUserAction, offboardingSummaryAction } from "@/app/actions";
import type { OffboardingSummary } from "@/core/offboarding";
import type { Phase } from "@/db/schema";
import { Modal } from "@/components/modal";
import { PHASE_COLOR, PHASE_LABEL, ROLE_LABEL } from "@/components/ui";

type Result = { interrupted: number; reassigned: number; unassigned: number; agentsMoved: number; agentsDisabled: number; tokensRevoked: number; projectsMoved: number };
type Item = { id: string; ref: string; title: string };

/** Botón «Desactivar» que abre el diálogo de traspaso con el resumen de lo pendiente. */
export function DeactivateButton({ userId, userName, disabled, showTrigger = true }: { userId: string; userName: string; disabled?: boolean; showTrigger?: boolean }) {
  const [open, setOpen] = useState(false);
  const [summary, setSummary] = useState<OffboardingSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [assignTo, setAssignTo] = useState("");
  const [agentsTo, setAgentsTo] = useState("");
  const [projectsTo, setProjectsTo] = useState("");
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const [submitting, setSubmitting] = useState(false);

  function openDialog() {
    setOpen(true);
    setSummary(null);
    setResult(null);
    setError(null);
    setConfirm(false);
    setAssignTo("");
    setAgentsTo("");
    setProjectsTo("");
    setNote("");
    start(async () => {
      const r = await offboardingSummaryAction(userId);
      if (r.ok) setSummary(r.summary);
      else setError(r.error);
    });
  }

  function submit() {
    setSubmitting(true);
    setError(null);
    start(async () => {
      const r = await deactivateUserAction(userId, {
        assignTo: assignTo || null,
        agentsTo: agentsTo || null,
        projectsTo: projectsTo || null,
        note: note.trim() || undefined,
      });
      if (r.ok) setResult(r.result);
      else setError(r.error);
      setSubmitting(false);
    });
  }

  const s = summary;
  const pendingCount = s ? s.inicio.length + s.proceso.length + s.revision.length : 0;
  const nothing = s && pendingCount === 0 && s.agents.length === 0 && s.ownedProjects.length === 0;
  const receiverName = (id: string) => s?.candidates.find((c) => c.id === id)?.name;
  const admins = s?.candidates.filter((c) => c.role === "SUPER_ADMIN" || c.role === "ADMIN") ?? [];

  return (
    <>
      {showTrigger && (
        <button className="btn h-8 text-xs" disabled={disabled} onClick={openDialog}>
          Desactivar
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={result ? `${userName} fue desactivado` : `Desactivar a ${userName}`} wide>
        {submitting ? (
          <Working name={userName} receiver={receiverName(assignTo)} agentsTo={receiverName(agentsTo)} count={pendingCount} agents={s?.agents.length ?? 0} />
        ) : result ? (
          <Done result={result} name={userName} receiver={receiverName(assignTo)} onClose={() => setOpen(false)} />
        ) : !s ? (
          <div className="space-y-3 py-6 text-center text-sm text-ink-3">{error ? <p role="alert" className="text-ruby">{error}</p> : <p>Revisando lo que tiene pendiente…</p>}</div>
        ) : (
          <div className="space-y-5">
            <p className="text-sm text-ink-2">
              No se borra nada: su historial, evidencias, comentarios y métricas se conservan. Ya no podrá entrar y sus agentes dejarán de funcionar. Decide qué pasa con lo que deja pendiente:
            </p>

            {/* Resumen por fase */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Stat label="Inicio" n={s.inicio.length} color={PHASE_COLOR.INICIO} />
              <Stat label="Proceso" n={s.proceso.length} color={PHASE_COLOR.PROCESO} />
              <Stat label="Revisión" n={s.revision.length} color={PHASE_COLOR.REVISION} />
              <Stat label="Agentes" n={s.agents.length} color="var(--gold)" />
              <Stat label="Proyectos que dirige" n={s.ownedProjects.length} color="var(--steel)" />
            </div>

            {nothing && <p className="rounded-lg border border-line-soft bg-bg/50 p-3 text-sm">No tiene actividades pendientes, agentes ni proyectos a su cargo. Puedes desactivarlo sin traspaso.</p>}

            {pendingCount > 0 && (
              <section className="space-y-3 rounded-xl border border-line-soft p-4">
                <h3 className="font-medium">Actividades pendientes ({pendingCount})</h3>
                <ul className="max-h-44 space-y-1 overflow-y-auto pr-1 text-sm">
                  {(
                    [
                      ["INICIO", s.inicio],
                      ["PROCESO", s.proceso],
                      ["REVISION", s.revision],
                    ] as [Phase, Item[]][]
                  ).flatMap(([p, list]) =>
                    list.map((a) => (
                      <li key={a.id} className="flex items-center gap-2">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PHASE_COLOR[p] }} aria-hidden />
                        <span className="font-mono text-xs text-ink-3">{a.ref}</span>
                        <span className="min-w-0 flex-1 truncate">{a.title}</span>
                        <span className="text-xs text-ink-3">{PHASE_LABEL[p]}</span>
                      </li>
                    )),
                  )}
                </ul>
                <label className="label" htmlFor="handover-assign">
                  Pasar sus actividades a
                </label>
                <select id="handover-assign" className="field" value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
                  <option value="">Nadie: dejarlas sin asignar</option>
                  {s.candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {ROLE_LABEL[c.role]}
                    </option>
                  ))}
                </select>
                <ul className="space-y-1 text-xs text-ink-2">
                  {s.proceso.length > 0 && (
                    <li>
                      ▸ <strong className="text-ink">{s.proceso.length} en Proceso</strong>: su trabajo se interrumpe y vuelven a Inicio con un comentario; las evidencias se conservan.
                    </li>
                  )}
                  {s.revision.length > 0 && <li>▸ Las de Revisión siguen esperando al Admin; si se devuelven, irán al nuevo asignado.</li>}
                  {!assignTo && s.wouldBeOrphan > 0 && (
                    <li className="text-warn">
                      ⚠ {s.wouldBeOrphan} quedarán sin nadie asignado. Aparecerán en la alerta «Sin asignar» del panel.
                    </li>
                  )}
                </ul>
              </section>
            )}

            {s.agents.length > 0 && (
              <section className="space-y-2 rounded-xl border border-line-soft p-4">
                <h3 className="font-medium">Sus agentes ({s.agents.length})</h3>
                <p className="text-xs text-ink-3">{s.agents.map((a) => a.name).join(" · ")}</p>
                <label className="label" htmlFor="handover-agents">
                  Nuevo responsable
                </label>
                <select id="handover-agents" className="field" value={agentsTo} onChange={(e) => setAgentsTo(e.target.value)}>
                  <option value="">Nadie: desactivar los agentes</option>
                  {s.candidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {ROLE_LABEL[c.role]}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-ink-2">Por seguridad, sus tokens MCP se revocan siempre: están en las máquinas de {userName}. El nuevo responsable deberá crear tokens nuevos.</p>
              </section>
            )}

            {s.ownedProjects.length > 0 && (
              <section className="space-y-2 rounded-xl border border-line-soft p-4">
                <h3 className="font-medium">Proyectos que dirige ({s.ownedProjects.length})</h3>
                <p className="text-xs text-ink-3">{s.ownedProjects.map((p) => `${p.key} · ${p.name}`).join("  —  ")}</p>
                <label className="label" htmlFor="handover-projects">
                  Nuevo responsable de proyectos
                </label>
                <select id="handover-projects" className="field" value={projectsTo} onChange={(e) => setProjectsTo(e.target.value)}>
                  <option value="">Yo</option>
                  {admins.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {ROLE_LABEL[c.role]}
                    </option>
                  ))}
                </select>
              </section>
            )}

            {!nothing && (
              <div>
                <label className="label" htmlFor="handover-note">
                  Nota para el historial (opcional)
                </label>
                <input id="handover-note" className="field" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: dejó el equipo; Luis retoma sus tareas" />
              </div>
            )}

            {error && (
              <p role="alert" className="text-sm text-ruby">
                {error}
              </p>
            )}

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
              <span>
                Entiendo que {userName} no podrá entrar{pendingCount > 0 ? " y que sus actividades se traspasan como indiqué" : ""}. Puedo reactivarlo luego, pero lo traspasado no vuelve solo.
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => setOpen(false)}>
                Cancelar
              </button>
              <button className="btn btn-primary" disabled={!confirm || pending} onClick={submit} style={{ background: "var(--ruby)", borderColor: "var(--ruby)" }}>
                {pending ? "Desactivando…" : pendingCount > 0 ? "Desactivar y traspasar" : "Desactivar"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Working({ name, receiver, agentsTo, count, agents }: { name: string; receiver?: string; agentsTo?: string; count: number; agents: number }) {
  const steps = [
    count > 0 && (receiver ? `Traspasando ${count} actividad${count > 1 ? "es" : ""} a ${receiver}…` : `Liberando ${count} actividad${count > 1 ? "es" : ""}…`),
    agents > 0 && (agentsTo ? `Pasando ${agents} agente${agents > 1 ? "s" : ""} a ${agentsTo} y revocando sus tokens…` : `Desactivando ${agents} agente${agents > 1 ? "s" : ""} y revocando sus tokens…`),
    `Desactivando la cuenta de ${name}…`,
  ].filter(Boolean) as string[];
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-4 py-8 text-center">
      <svg width="44" height="44" viewBox="0 0 44 44" className="anim-spin-slow text-gold" aria-hidden>
        <circle cx="22" cy="22" r="18" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="8 6" />
      </svg>
      <ul className="space-y-1 text-sm text-ink-2">
        {steps.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

function Stat({ label, n, color }: { label: string; n: number; color: string }) {
  return (
    <div className={`rounded-lg border border-line-soft p-2.5 ${n ? "" : "opacity-50"}`}>
      <p className="flex items-center gap-1.5 text-[.7rem] text-ink-3">
        <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden />
        {label}
      </p>
      <p className="font-mono text-xl text-ink">{n}</p>
    </div>
  );
}

function Done({ result: r, name, receiver, onClose }: { result: Result; name: string; receiver?: string; onClose: () => void }) {
  const lines = [
    r.interrupted && `${r.interrupted} en Proceso interrumpida${r.interrupted > 1 ? "s" : ""} y devuelta${r.interrupted > 1 ? "s" : ""} a Inicio`,
    r.reassigned && `${r.reassigned} actividad${r.reassigned > 1 ? "es" : ""} ${receiver ? `pasada${r.reassigned > 1 ? "s" : ""} a ${receiver}` : "que siguen con otros asignados"}`,
    r.unassigned && `${r.unassigned} actividad${r.unassigned > 1 ? "es" : ""} sin asignar (ver alerta en el panel)`,
    r.agentsMoved && `${r.agentsMoved} agente${r.agentsMoved > 1 ? "s" : ""} con nuevo responsable`,
    r.agentsDisabled && `${r.agentsDisabled} agente${r.agentsDisabled > 1 ? "s" : ""} desactivado${r.agentsDisabled > 1 ? "s" : ""}`,
    r.tokensRevoked && `${r.tokensRevoked} token${r.tokensRevoked > 1 ? "s" : ""} MCP revocado${r.tokensRevoked > 1 ? "s" : ""}`,
    r.projectsMoved && `${r.projectsMoved} proyecto${r.projectsMoved > 1 ? "s" : ""} con nuevo responsable`,
  ].filter(Boolean) as string[];
  return (
    <div className="space-y-4" role="status">
      <div className="flex items-start gap-3 rounded-xl border border-ok/40 bg-ok/10 p-4">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ok text-lg text-plate" aria-hidden>
          ✓
        </span>
        <div>
          <p className="font-medium text-ink">{receiver && r.reassigned + r.interrupted > 0 ? "Traspaso y desactivación completados" : "Desactivación completada"}</p>
          <p className="text-sm text-ink-2">
            {name} ya no puede entrar
            {receiver && r.reassigned > 0 ? ` y ${receiver} recibió ${r.reassigned} actividad${r.reassigned > 1 ? "es" : ""}` : ""}. Todo quedó registrado en el historial.
          </p>
        </div>
      </div>
      {lines.length > 0 ? (
        <ul className="space-y-1.5 text-sm">
          {lines.map((l) => (
            <li key={l} className="flex gap-2">
              <span className="text-ok">✓</span>
              {l}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm">No había nada que traspasar.</p>
      )}
      <div className="flex justify-end">
        <button className="btn btn-primary" onClick={onClose}>
          Listo
        </button>
      </div>
    </div>
  );
}
