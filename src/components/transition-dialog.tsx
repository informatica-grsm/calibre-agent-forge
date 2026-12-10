"use client";

import { useState, useTransition } from "react";
import { getTransitionContextAction, transitionAction } from "@/app/actions";
import { TRANSITION_LABEL, type TransitionType } from "@/core/permissions";
import type { AgentKind, EvidenceType } from "@/db/schema";
import { Modal } from "./modal";
import { EVIDENCE_LABEL, EvidenceUploader } from "./evidence-uploader";

export type TransitionContext = {
  agents: { id: string; name: string; kind: AgentKind; defaultModel: string | null }[];
  runEvidences: { id: string; title: string; type: EvidenceType }[];
};

export type PendingTransition = {
  type: TransitionType;
  activityId: string;
  ref: string;
  title: string;
  toColumnId: string;
  toColumnName: string;
  index: number;
  ctx: TransitionContext;
};

const HINT: Record<TransitionType, string> = {
  claim: "Se abre una ejecución. Indica qué agente de IA la va a ejecutar (o trabajo humano).",
  release: "La ejecución en curso se cierra y la actividad vuelve a estar disponible.",
  submit: "Necesitas al menos una evidencia de esta ejecución y un resumen de lo realizado.",
  approve: "La actividad pasa a Fin y la ejecución queda aprobada.",
  reject: "Vuelve a Proceso con una nueva ejecución para corregir. El motivo es obligatorio.",
  reopen: "Reabre una actividad terminada. El motivo es obligatorio.",
};

export function TransitionDialog({
  projectId,
  pending: t,
  onClose,
  onDone,
}: {
  projectId: string;
  pending: PendingTransition;
  onClose: () => void;
  onDone: () => void;
}) {
  const [ctx, setCtx] = useState(t.ctx);
  const [agentId, setAgentId] = useState("");
  const [model, setModel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  const reasonRequired = t.type === "reject" || t.type === "reopen";
  const refreshCtx = () =>
    start(async () => {
      const r = await getTransitionContextAction(t.activityId);
      if (!("error" in r)) setCtx(r as TransitionContext);
    });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const num = (k: string) => (f.get(k) ? Number(f.get(k)) : null);
    start(async () => {
      const r = await transitionAction(projectId, t.activityId, {
        toColumnId: t.toColumnId,
        index: t.index,
        agentId: t.type === "claim" ? agentId || null : undefined,
        model: t.type === "claim" ? model || null : undefined,
        summary: (f.get("summary") as string) ?? undefined,
        reason: (f.get("reason") as string) ?? undefined,
        tokensIn: t.type === "submit" ? num("tokensIn") : undefined,
        tokensOut: t.type === "submit" ? num("tokensOut") : undefined,
        costUsd: t.type === "submit" ? num("costUsd") : undefined,
      });
      if (r?.error) setError(r.error);
      else onDone();
    });
  }

  return (
    <Modal open onClose={onClose} title={`${TRANSITION_LABEL[t.type]} · ${t.ref}`} wide={t.type === "submit"}>
      <div className="space-y-4">
        <div className="rounded-lg bg-bg/60 px-3 py-2 text-sm">
          <p className="font-medium">{t.title}</p>
          <p className="text-xs text-ink-3">
            Destino: <span className="text-ink-2">{t.toColumnName}</span> · {HINT[t.type]}
          </p>
        </div>

        {t.type === "submit" && (
          <section aria-label="Evidencias de esta ejecución" className="space-y-2">
            <p className="engraved">Evidencias de esta ejecución · {ctx.runEvidences.length}</p>
            {ctx.runEvidences.length > 0 ? (
              <ul className="space-y-1 text-sm">
                {ctx.runEvidences.map((e) => (
                  <li key={e.id} className="flex items-center gap-2">
                    <span className="text-ok">✓</span> {e.title} <span className="text-xs text-ink-3">· {EVIDENCE_LABEL[e.type]}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-warn">Aún no hay evidencias. Adjunta al menos una.</p>
            )}
            <EvidenceUploader activityId={t.activityId} onUploaded={refreshCtx} compact />
          </section>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          {t.type === "claim" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="tr-agent">Agente que ejecuta</label>
                <select
                  id="tr-agent"
                  value={agentId}
                  onChange={(e) => {
                    setAgentId(e.target.value);
                    setModel(ctx.agents.find((a) => a.id === e.target.value)?.defaultModel ?? "");
                  }}
                  className="field"
                >
                  <option value="">Trabajo humano (sin agente)</option>
                  {ctx.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.kind}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="tr-model">Modelo</label>
                <input id="tr-model" value={model} onChange={(e) => setModel(e.target.value)} disabled={!agentId} placeholder="p. ej. claude-opus-5-5" className="field font-mono text-sm" />
              </div>
              {ctx.agents.length === 0 && (
                <p className="text-xs text-ink-3 sm:col-span-2">No tienes agentes registrados. Puedes crearlos en la sección Agentes.</p>
              )}
            </div>
          )}

          {t.type === "submit" && (
            <>
              <div>
                <label className="label" htmlFor="tr-summary">Resumen de lo realizado</label>
                <textarea id="tr-summary" name="summary" required minLength={3} rows={4} className="field" placeholder="Qué se hizo, cómo se verificó, qué queda pendiente…" />
              </div>
              <fieldset className="grid gap-3 sm:grid-cols-3">
                <legend className="label mb-2">Consumo (opcional)</legend>
                <input name="tokensIn" type="number" min={0} placeholder="Tokens entrada" aria-label="Tokens de entrada" className="field font-mono text-sm" />
                <input name="tokensOut" type="number" min={0} placeholder="Tokens salida" aria-label="Tokens de salida" className="field font-mono text-sm" />
                <input name="costUsd" type="number" min={0} step="0.0001" placeholder="Coste USD" aria-label="Coste en dólares" className="field font-mono text-sm" />
              </fieldset>
            </>
          )}

          {(t.type === "release" || t.type === "approve" || reasonRequired) && (
            <div>
              <label className="label" htmlFor="tr-reason">
                {t.type === "approve" ? "Nota de aprobación (opcional)" : reasonRequired ? "Motivo (obligatorio)" : "Motivo (opcional)"}
              </label>
              <textarea id="tr-reason" name="reason" rows={3} required={reasonRequired} minLength={reasonRequired ? 3 : undefined} className="field" />
            </div>
          )}

          {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className={`btn ${t.type === "reject" ? "btn-danger" : "btn-primary"}`}
              disabled={busy || (t.type === "submit" && ctx.runEvidences.length === 0)}
            >
              {busy ? "Aplicando…" : TRANSITION_LABEL[t.type]}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
