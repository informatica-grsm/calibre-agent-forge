"use client";

import { useRef, useState, useTransition } from "react";
import { deleteEvidenceAction } from "@/app/actions";
import type { ActivityDetail } from "@/core/workflow";
import { withBase } from "@/lib/base-path";
import { countEvidenceByFilter, filterEvidenceByType, groupEvidenceByRun, type EvidenceFilter } from "@/lib/evidence-list";
import { evidenceIcon, Icon, IconButton, IconLink } from "./icons";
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
      <li className="group relative overflow-hidden rounded-xl border border-line-soft bg-bg/40 transition-colors hover:border-gold-soft">
        <button
          type="button"
          className="block min-h-11 w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
          aria-label={`Ver imagen: ${evidence.title}`}
          onClick={(event) => onOpen(evidence.id, event.currentTarget)}
        >
          <span className="block aspect-[4/3] overflow-hidden bg-bg-deep">
            {/* eslint-disable-next-line @next/next/no-img-element -- privada; la API conserva autorización y nosniff */}
            <img src={imageUrl} alt={evidence.title} loading="lazy" className="h-full w-full object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.03]" />
          </span>
          <span className="block truncate px-3 pt-2 text-sm font-medium">{evidence.title}</span>
          <span className="flex items-center gap-1.5 truncate px-3 pb-3 pt-1 text-xs text-ink-3">
            <Icon name="user" size={13} />
            <span className="truncate">{evidence.authorName ?? "—"} · {formatDate(evidence.createdAt)}</span>
          </span>
        </button>
        {current && <span className="engraved absolute left-2 top-2 rounded-md border border-gold-soft bg-bg-deep/90 px-1.5 py-0.5 !text-[.6rem] !text-lume">Actual</span>}
        {canDelete && (
          <IconButton
            icon="trash"
            tone="danger"
            label={pending ? "Quitando evidencia…" : `Quitar evidencia ${evidence.title}`}
            disabled={pending}
            onClick={remove}
            className="absolute right-1.5 top-1.5 border-line-soft bg-bg-deep/90 backdrop-blur"
          />
        )}
      </li>
    );
  }

  const textual = hasTextPreview(evidence);
  const downloadUrl = evidence.hasFile ? withBase(`/api/evidence/${evidence.id}?download`) : null;
  return (
    <li className="rounded-xl border border-line-soft bg-bg/40 transition-colors hover:border-gold-soft">
      <div className="flex items-start gap-1 p-1.5">
        <button
          type="button"
          className="flex min-h-11 min-w-0 flex-1 items-start gap-3 rounded-lg p-2 text-left hover:bg-lume-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
          aria-label={`${textual ? "Ver completo" : "Ver"}: ${evidence.title}`}
          onClick={(event) => onOpen(evidence.id, event.currentTarget)}
        >
          <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line-soft bg-bg-deep text-lume">
            <Icon name={evidenceIcon(evidence)} size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="engraved">{TYPE_LABEL[evidence.type]}</span>
              {current && <span className="engraved rounded-md border border-gold-soft px-1.5 !text-[.6rem] !text-lume">Ejecución actual</span>}
            </span>
            <span className="mt-1 block break-words text-sm font-medium leading-snug">{evidence.title}</span>
            {textual && preview && (
              <span className="relative mt-2 block overflow-hidden rounded-lg bg-bg-deep p-2.5">
                <span className="block overflow-hidden whitespace-pre-wrap break-words font-mono text-xs text-ink-2 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:5]">
                  {preview}
                </span>
                <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-bg-deep to-transparent" />
              </span>
            )}
            <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
              <span className="inline-flex items-center gap-1.5"><Icon name="user" size={13} />{evidence.authorName ?? "—"}</span>
              <span className="inline-flex items-center gap-1.5"><Icon name="clock" size={13} />{formatDate(evidence.createdAt)}</span>
              {evidence.url && <span className="inline-flex min-w-0 items-center gap-1.5 break-all font-mono text-lume"><Icon name="link" size={13} />{url?.host ?? evidence.url}</span>}
              {evidence.hasFile && (
                <span className="inline-flex min-w-0 items-center gap-1.5 break-all"><Icon name="file" size={13} />{evidence.fileName ?? evidence.title}{evidence.size ? ` · ${formatSize(evidence.size)}` : ""}</span>
              )}
            </span>
            {textual && (
              <span className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-lume">
                <Icon name="eye" size={14} /> Ver completo
              </span>
            )}
          </span>
        </button>
        <div className="flex shrink-0 flex-col items-center gap-0.5 sm:flex-row">
          {url && <IconLink icon="external" label={`Abrir ${url.host} en una pestaña nueva`} href={url.href} target="_blank" rel="noopener noreferrer nofollow" />}
          {downloadUrl && <IconLink icon="download" label={`Descargar ${evidence.fileName ?? evidence.title}`} href={downloadUrl} />}
          {canDelete && (
            <IconButton icon="trash" tone="danger" label={pending ? "Quitando evidencia…" : `Quitar evidencia ${evidence.title}`} disabled={pending} onClick={remove} />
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
