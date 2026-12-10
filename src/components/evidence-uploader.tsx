"use client";

import { useState } from "react";
import { EVIDENCE_TYPES, type EvidenceType } from "@/db/schema";
import { withBase } from "@/lib/base-path";

export const EVIDENCE_LABEL: Record<EvidenceType, string> = {
  image: "Imagen / captura",
  file: "Archivo",
  log: "Log",
  link: "Enlace",
  pr: "Pull request / commit",
  test: "Resultado de tests",
  text: "Texto",
};

/** Formulario para adjuntar una evidencia. Envía a /api/activities/:id/evidence. */
export function EvidenceUploader({ activityId, onUploaded, compact = false }: { activityId: string; onUploaded: () => void; compact?: boolean }) {
  const [type, setType] = useState<EvidenceType>("image");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const needsFile = type === "image" || type === "file";
  const needsUrl = type === "link" || type === "pr";
  const needsContent = type === "text" || type === "log" || type === "test";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    e.stopPropagation();
    const form = e.currentTarget;
    setPending(true);
    setError(null);
    try {
      const res = await fetch(withBase(`/api/activities/${activityId}/evidence`), { method: "POST", body: new FormData(form) });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.message ?? "No se pudo subir la evidencia");
        return;
      }
      form.reset();
      onUploaded();
    } catch {
      setError("Error de red al subir la evidencia");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={`space-y-3 rounded-xl border border-dashed border-line p-3 ${compact ? "" : "bg-bg/50"}`}>
      <div className="grid gap-3 sm:grid-cols-[170px_1fr]">
        <div>
          <label className="label" htmlFor={`ev-type-${activityId}`}>Tipo</label>
          <select id={`ev-type-${activityId}`} name="type" value={type} onChange={(e) => setType(e.target.value as EvidenceType)} className="field">
            {EVIDENCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVIDENCE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`ev-title-${activityId}`}>Título</label>
          <input id={`ev-title-${activityId}`} name="title" required maxLength={200} placeholder="Captura del formulario enviado" className="field" />
        </div>
      </div>
      {needsFile && (
        <div>
          <label className="label" htmlFor={`ev-file-${activityId}`}>{type === "image" ? "Imagen (PNG, JPG, WEBP, GIF)" : "Archivo (PDF, ZIP, TXT, JSON, CSV, MP4…)"}</label>
          <input
            id={`ev-file-${activityId}`}
            name="file"
            type="file"
            required
            accept={type === "image" ? "image/png,image/jpeg,image/webp,image/gif,image/avif" : undefined}
            className="field file:mr-3 file:rounded-md file:border-0 file:bg-plate-2 file:px-3 file:py-1 file:text-ink"
          />
        </div>
      )}
      {needsUrl && (
        <div>
          <label className="label" htmlFor={`ev-url-${activityId}`}>URL</label>
          <input id={`ev-url-${activityId}`} name="url" type="url" required placeholder="https://github.com/org/repo/pull/42" className="field font-mono text-sm" />
        </div>
      )}
      {needsContent && (
        <div>
          <label className="label" htmlFor={`ev-content-${activityId}`}>Contenido</label>
          <textarea id={`ev-content-${activityId}`} name="content" required rows={4} className="field font-mono text-xs" placeholder={type === "test" ? "✓ 42 tests pasaron" : ""} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-ruby">{error}</p>}
      <div className="flex justify-end">
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Subiendo…" : "+ Adjuntar evidencia"}
        </button>
      </div>
    </form>
  );
}
