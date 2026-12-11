"use client";

import { useRef, useState, useTransition } from "react";
import { deleteEvidenceAction } from "@/app/actions";
import type { ActivityDetail } from "@/core/workflow";
import { withBase } from "@/lib/base-path";
import { countEvidenceByFilter, filterEvidenceByType, groupEvidenceByRun, type EvidenceFilter } from "@/lib/evidence-list";
import { EvidenceViewer } from "./evidence-viewer";

type Evidence = ActivityDetail["evidences"][number];
type RunSummary = Pick<ActivityDetail["runs"][number], "id" | "startedAt" | "agentName">;

const FILTERS: { id: EvidenceFilter; label: string }[] = [
  { id: "all", label: "Todas" },
  { id: "images", label: "Imágenes" },
  { id: "files", label: "Archivos" },
  { id: "texts", label: "Textos y logs" },
  { id: "links", label: "Enlaces" },
];

const TYPE_LABEL: Record<Evidence["type"], string> = {
  image: "Imagen",
  file: "Archivo",
  log: "Log",
  link: "Enlace",
  pr: "Pull request",
  test: "Resultado de prueba",
  text: "Texto",
};

const TYPE_GLYPH: Record<Evidence["type"], string> = {
  image: "IMG",
  file: "FILE",
  log: "≡",
  link: "↗",
  pr: "PR",
  test: "✓",
  text: "¶",
};

function formatDate(value: Date | string) {
  return new Date(value).toLocaleString("es", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function formatSize(size: number | null) {
  if (!size) return "";
  if (size < 1024) return `${size} B`;
  return `${Math.ceil(size / 1024)} KB`;
}

function safeExternalUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function hasTextPreview(evidence: Evidence) {
  return evidence.type === "text" || evidence.type === "log" || evidence.type === "test";
}

function typeGlyph(evidence: Evidence) {
  if (evidence.type !== "file") return TYPE_GLYPH[evidence.type];
  const name = evidence.fileName ?? "";
  if (evidence.mime === "application/pdf" || /\.pdf$/i.test(name)) return "PDF";
  if (evidence.mime === "video/mp4" || evidence.mime === "video/webm" || /\.(mp4|webm)$/i.test(name)) return "VID";
  if (evidence.mime === "application/json" || evidence.mime?.startsWith("text/") || /\.(json|csv|txt|md|markdown|log)$/i.test(name)) return "TXT";
  if (evidence.mime?.includes("zip") || /\.(zip|gz|tar)$/i.test(evidence.fileName ?? "")) return "ZIP";
  return "FILE";
}

function EvidenceEntry({
  evidence,
  current,
  gallery,
  canDelete,
  projectId,
  onOpen,
  onChanged,
}: {
  evidence: Evidence;
  current: boolean;
  gallery: boolean;
  canDelete: boolean;
  projectId: string;
  onOpen: (id: string, button: HTMLButtonElement) => void;
  onChanged: () => void;
}) {
  const [pending, start] = useTransition();
  const url = safeExternalUrl(evidence.url);
  const preview = evidence.content?.split(/\r?\n/).slice(0, 5).join("\n") ?? "";

  const remove = () => {
    if (!confirm(`¿Quitar la evidencia "${evidence.title}"?`)) return;
    start(async () => {
      await deleteEvidenceAction(projectId, evidence.id);
      onChanged();
    });
  };

  if (gallery) {
    const imageUrl = withBase(`/api/evidence/${evidence.id}`);
    return (
      <li className="relative overflow-hidden rounded-xl border border-line-soft bg-bg/40">
        <button
          type="button"
          className="group block min-h-11 w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
          aria-label={`Ver imagen: ${evidence.title}`}
          onClick={(event) => onOpen(evidence.id, event.currentTarget)}
        >
          <span className="block aspect-[4/3] overflow-hidden bg-bg-deep">
            {/* eslint-disable-next-line @next/next/no-img-element -- privada; la API conserva autorización y nosniff */}
            <img src={imageUrl} alt={evidence.title} loading="lazy" className="h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]" />
          </span>
          <span className="block truncate px-3 pt-2 text-sm font-medium">{evidence.title}</span>
          <span className="block truncate px-3 pb-3 pt-1 text-xs text-ink-3">{evidence.authorName ?? "—"} · {formatDate(evidence.createdAt)}</span>
        </button>
        {current && <span className="absolute left-2 top-2 rounded-full bg-bg-deep/90 px-2 py-1 text-[.65rem] text-lume">Ejecución actual</span>}
        {canDelete && (
          <button type="button" className="btn btn-ghost absolute right-2 top-2 min-h-11 bg-bg-deep/90 px-2 text-xs text-ruby" disabled={pending} onClick={remove} aria-label={`Quitar evidencia ${evidence.title}`}>
            {pending ? "Quitando…" : "Quitar"}
          </button>
        )}
      </li>
    );
  }

  const previewLabel = hasTextPreview(evidence) ? "Ver completo" : "Ver";
  const downloadUrl = evidence.hasFile ? withBase(`/api/evidence/${evidence.id}?download`) : null;
  return (
    <li className="rounded-xl border border-line-soft bg-bg/40">
      <div className="flex flex-wrap items-stretch gap-2 p-2">
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-lg p-2 text-left hover:bg-lume-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
          aria-label={`${previewLabel}: ${evidence.title}`}
          onClick={(event) => onOpen(evidence.id, event.currentTarget)}
        >
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line-soft bg-bg-deep font-mono text-[.62rem] font-semibold text-lume">
            {typeGlyph(evidence)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="engraved">{TYPE_LABEL[evidence.type]}</span>
              {current && <span className="rounded-full bg-lume-soft px-1.5 text-[.65rem] text-lume">Ejecución actual</span>}
            </span>
            <span className="mt-1 block break-words text-sm font-medium">{evidence.title}</span>
            {hasTextPreview(evidence) && preview && (
              <span className="relative mt-1 block text-left">
                <span className="block overflow-hidden whitespace-pre-wrap break-words font-mono text-xs text-ink-3 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:5]">
                  {preview}
                </span>
                <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-bg to-transparent" />
              </span>
            )}
            {evidence.url && (
              <span className="mt-1 block break-all font-mono text-xs text-lume">
                {url?.host ?? evidence.url}
              </span>
            )}
            {evidence.hasFile && (
              <span className="mt-1 block break-words text-xs text-ink-3">
                {evidence.fileName ?? evidence.title}{evidence.size ? ` · ${formatSize(evidence.size)}` : ""}
              </span>
            )}
            <span className="mt-1 block text-xs text-ink-3">{evidence.authorName ?? "—"} · {formatDate(evidence.createdAt)}</span>
            <span className="mt-2 inline-flex min-h-11 items-center text-xs font-medium text-lume">{previewLabel} →</span>
          </span>
        </button>
        <div className="flex shrink-0 flex-wrap items-start gap-1">
          {url && (
            <a href={url.href} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-ghost min-h-11 px-3">
              Abrir
            </a>
          )}
          {downloadUrl && (
            <a href={downloadUrl} className="btn btn-ghost min-h-11 px-3">
              Descargar
            </a>
          )}
          {canDelete && (
            <button type="button" className="btn btn-ghost min-h-11 px-3 text-xs text-ruby" disabled={pending} onClick={remove} aria-label={`Quitar evidencia ${evidence.title}`}>
              {pending ? "Quitando…" : "Quitar"}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function EvidenceItems({
  items,
  currentRunId,
  canDelete,
  projectId,
  onOpen,
  onChanged,
}: {
  items: Evidence[];
  currentRunId: string | null;
  canDelete: (evidence: Evidence) => boolean;
  projectId: string;
  onOpen: (id: string, button: HTMLButtonElement) => void;
  onChanged: () => void;
}) {
  const images = items.filter((item) => item.type === "image" && item.hasFile);
  const rows = items.filter((item) => !(item.type === "image" && item.hasFile));
  return (
    <div className="space-y-3">
      {images.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {images.map((evidence) => (
            <EvidenceEntry
              key={evidence.id}
              evidence={evidence}
              current={!!currentRunId && evidence.runId === currentRunId}
              gallery
              canDelete={canDelete(evidence)}
              projectId={projectId}
              onOpen={onOpen}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((evidence) => (
            <EvidenceEntry
              key={evidence.id}
              evidence={evidence}
              current={!!currentRunId && evidence.runId === currentRunId}
              gallery={false}
              canDelete={canDelete(evidence)}
              projectId={projectId}
              onOpen={onOpen}
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function EvidenceList({
  evidences,
  currentRunId,
  runs,
  projectId,
  canDelete,
  onChanged,
}: {
  evidences: Evidence[];
  currentRunId: string | null;
  runs: RunSummary[];
  projectId: string;
  canDelete: (evidence: Evidence) => boolean;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<EvidenceFilter>("all");
  const [grouped, setGrouped] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const counts = countEvidenceByFilter(evidences);
  const filtered = filterEvidenceByType(evidences, filter);
  const groups = grouped ? groupEvidenceByRun(filtered, currentRunId) : [];
  const currentGroups = groups.filter((group) => group.current);
  const previousGroups = groups.filter((group) => !group.current);
  const runById = new Map(runs.map((run) => [run.id, run]));
  // The viewer walks evidence in the order it appears on screen: gallery first, then rows, per group.
  const visualOrder = (items: Evidence[]) => [
    ...items.filter((item) => item.type === "image" && item.hasFile),
    ...items.filter((item) => !(item.type === "image" && item.hasFile)),
  ];
  const viewerItems = grouped ? [...currentGroups, ...previousGroups].flatMap((group) => visualOrder(group.items)) : visualOrder(filtered);

  const openViewer = (id: string, button: HTMLButtonElement) => {
    returnFocusRef.current = button;
    setSelectedId(id);
  };

  const closeViewer = () => {
    setSelectedId(null);
    requestAnimationFrame(() => {
      if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
      else listRef.current?.focus();
    });
  };

  const renderItems = (items: Evidence[]) => (
    <EvidenceItems
      items={items}
      currentRunId={currentRunId}
      canDelete={canDelete}
      projectId={projectId}
      onOpen={openViewer}
      onChanged={onChanged}
    />
  );

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-4 outline-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium" aria-live="polite">{evidences.length} evidencias</p>
        <button type="button" className="btn btn-ghost min-h-11 px-3" aria-pressed={grouped} onClick={() => setGrouped((value) => !value)}>
          {grouped ? "Quitar agrupación" : "Agrupar por ejecución"}
        </button>
      </div>

      <div role="group" aria-label="Filtrar evidencias por tipo" className="flex flex-wrap gap-2">
        {FILTERS.map((option) => (
          <button
            key={option.id}
            type="button"
            data-evidence-filter={option.id}
            className={`min-h-11 rounded-full border px-3 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)] ${filter === option.id ? "border-gold-soft bg-lume-soft text-lume" : "border-line-soft text-ink-2 hover:bg-lume-soft"}`}
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
          >
            {option.label} <span className="ml-1 font-mono text-[.65rem]">{counts[option.id]}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 && <p className="py-6 text-center text-sm text-ink-3">No hay evidencias para este filtro.</p>}

      {!grouped && filtered.length > 0 && renderItems(filtered)}

      {grouped && currentGroups.map((group) => (
        <section key={group.runId} className="space-y-2">
          <h3 className="engraved">Ejecución actual</h3>
          {renderItems(group.items)}
        </section>
      ))}

      {grouped && previousGroups.length > 0 && (
        <details className="rounded-xl border border-line-soft p-3">
          <summary className="min-h-11 cursor-pointer content-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]">
            Ejecuciones anteriores ({previousGroups.length})
          </summary>
          <div className="mt-3 space-y-4">
            {previousGroups.map((group) => {
              const run = group.runId ? runById.get(group.runId) : null;
              const label = run
                ? `Ejecución · ${run.agentName ? `${run.agentName} · ` : ""}${formatDate(run.startedAt)}`
                : "Sin ejecución asociada";
              return (
                <section key={group.runId ?? "no-run"} className="space-y-2">
                  <h3 className="engraved">{label}</h3>
                  {renderItems(group.items)}
                </section>
              );
            })}
          </div>
        </details>
      )}

      <EvidenceViewer
        items={viewerItems}
        selectedId={selectedId}
        open={selectedId !== null}
        runs={runs}
        onNavigate={setSelectedId}
        onClose={closeViewer}
      />
    </div>
  );
}
