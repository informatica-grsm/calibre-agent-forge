"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ActivityDetail } from "@/core/workflow";
import { withBase } from "@/lib/base-path";
import { evidenceIcon, Icon, IconButton, IconLink } from "./icons";

type Evidence = ActivityDetail["evidences"][number];
type RunSummary = ActivityDetail["runs"][number];
const MAX_TEXT_PREVIEW_BYTES = 1_048_576;

const TYPE_LABEL: Record<Evidence["type"], string> = {
  image: "Imagen",
  file: "Archivo",
  log: "Log",
  link: "Enlace",
  pr: "Pull request",
  test: "Prueba",
  text: "Texto",
};

function isTextFile(evidence: Evidence) {
  const name = evidence.fileName ?? "";
  return (
    evidence.mime?.startsWith("text/") === true ||
    evidence.mime === "application/json" ||
    /\.(txt|csv|md|markdown|log|json)$/i.test(name)
  );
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

function formatDate(value: Date | string | null) {
  return value
    ? new Date(value).toLocaleString("es", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
    : "—";
}

function formatSize(size: number | null) {
  if (!size) return "Tamaño desconocido";
  if (size < 1024) return `${size} B`;
  return `${Math.ceil(size / 1024)} KB`;
}

function formatText(value: string, evidence: Evidence) {
  if (evidence.mime !== "application/json" && !/\.json$/i.test(evidence.fileName ?? "")) return value;
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function FileGlyph({ evidence }: { evidence: Evidence }) {
  return (
    <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line-soft bg-bg-deep text-lume">
      <Icon name={evidenceIcon(evidence)} size={22} />
    </span>
  );
}

type MediaState = "idle" | "loading" | "ready" | "error";

function initialFileState(evidence: Evidence | null): MediaState {
  if (!evidence?.hasFile || !isTextFile(evidence)) return "idle";
  return evidence.size === 0 ? "ready" : "loading";
}

function initialPreview(evidence: Evidence | null) {
  return evidence?.hasFile && isTextFile(evidence) && evidence.size === 0 ? "" : null;
}

function PreviewStatus({
  state,
  onRetry,
  downloadUrl,
}: {
  state: MediaState;
  onRetry: () => void;
  downloadUrl: string | null;
}) {
  if (state === "idle" || state === "ready") return null;
  if (state === "loading") {
    return <p className="rounded-lg bg-bg-deep p-4 text-sm text-ink-3" role="status">Cargando vista previa…</p>;
  }
  return (
    <div className="rounded-lg border border-line-soft p-4" role="alert">
      <p className="text-sm">No se pudo cargar la vista previa.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost min-h-11 px-3" onClick={onRetry}>Reintentar</button>
        {downloadUrl && <a href={downloadUrl} className="btn btn-ghost min-h-11 px-3">Descargar archivo</a>}
      </div>
    </div>
  );
}

export function EvidenceViewer({
  items,
  selectedId,
  open,
  runs,
  onNavigate,
  onClose,
}: {
  items: Evidence[];
  selectedId: string | null;
  open: boolean;
  runs: Pick<RunSummary, "id" | "startedAt" | "agentName">[];
  onNavigate: (id: string) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const index = items.findIndex((item) => item.id === selectedId);
  const evidence = index >= 0 ? items[index] : null;
  const fileUrl = evidence?.hasFile ? withBase(`/api/evidence/${evidence.id}`) : null;
  const downloadUrl = evidence?.hasFile ? withBase(`/api/evidence/${evidence.id}?download`) : null;
  const pdf = evidence?.mime === "application/pdf";
  const video = evidence?.mime === "video/mp4" || evidence?.mime === "video/webm";
  const image = evidence?.type === "image" && evidence.hasFile;
  const [fitImage, setFitImage] = useState(true);
  const [imageScale, setImageScale] = useState(1);
  const [filePreview, setFilePreview] = useState<string | null>(initialPreview(evidence));
  const [fileState, setFileState] = useState<MediaState>(initialFileState(evidence));
  const [mediaState, setMediaState] = useState<MediaState>(image || pdf || video ? "loading" : "idle");
  const [mediaRetry, setMediaRetry] = useState(0);
  const [fileTruncated, setFileTruncated] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [wrapLines, setWrapLines] = useState(true);
  const [copyMessage, setCopyMessage] = useState("");
  const [shownId, setShownId] = useState(evidence?.id ?? null);

  // Reset per-evidence state while rendering (React-recommended; avoids setState in an effect).
  if ((evidence?.id ?? null) !== shownId) {
    setShownId(evidence?.id ?? null);
    setFitImage(true);
    setImageScale(1);
    setFilePreview(initialPreview(evidence));
    setFileState(initialFileState(evidence));
    setFileTruncated(false);
    setWrapLines(true);
    setCopyMessage("");
    setMediaState(image || pdf || video ? "loading" : "idle");
    setMediaRetry(0);
    setRetryCount(0);
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      titleRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!pdf || !evidence?.hasFile) return;
    const controller = new AbortController();
    fetch(withBase(`/api/evidence/${evidence.id}?retry=${mediaRetry}`), {
      headers: { Range: "bytes=0-0" },
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (response.status !== 206) throw new Error("No se pudo comprobar el archivo PDF");
        await response.body?.cancel();
        setMediaState("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setMediaState("error");
      });
    return () => controller.abort();
  }, [evidence?.id, evidence?.hasFile, mediaRetry, pdf]);

  useEffect(() => {
    if (!evidence?.hasFile || !isTextFile(evidence) || evidence.size === 0) return;
    const controller = new AbortController();

    fetch(withBase(`/api/evidence/${evidence.id}`), {
      headers: { Range: `bytes=0-${MAX_TEXT_PREVIEW_BYTES - 1}` },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("No se pudo cargar el archivo");
        if (response.status !== 206) {
          await response.body?.cancel();
          throw new Error("El servidor no limitó la vista previa");
        }
        const contentRange = response.headers.get("Content-Range");
        const totalSize = Number(contentRange?.match(/\/(\d+)$/)?.[1] ?? evidence.size ?? 0);
        return { text: formatText(await response.text(), evidence), truncated: totalSize > MAX_TEXT_PREVIEW_BYTES };
      })
      .then(({ text, truncated }) => {
        setFilePreview(text);
        setFileTruncated(truncated);
        setFileState("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") return;
        setFileState("error");
      });

    return () => controller.abort();
  }, [evidence, retryCount]);

  if (!evidence) return null;
  const textRecord = evidence.type === "text" || evidence.type === "log" || evidence.type === "test";
  const uploadedText = evidence.type === "file" && evidence.hasFile && isTextFile(evidence);
  const textContent = textRecord ? formatText(evidence.content ?? "", evidence) : filePreview ?? "";
  const safeUrl = safeExternalUrl(evidence.url);
  const activeRun = evidence.runId ? runs.find((run) => run.id === evidence.runId) : null;
  const mediaUrl = fileUrl ? `${fileUrl}?retry=${mediaRetry}` : null;
  const openUrl = (image || pdf || video ? fileUrl : null) ?? safeUrl?.href ?? null;
  const canCopy = textRecord || (uploadedText && fileState === "ready");

  const navigate = (step: -1 | 1) => {
    const next = index + step;
    if (next >= 0 && next < items.length) onNavigate(items[next].id);
  };

  const zoom = (step: -1 | 1) => {
    setFitImage(false);
    setImageScale((scale) => Math.min(3, Math.max(1, scale + step * 0.25)));
  };

  const retryMedia = () => {
    setMediaState("loading");
    setMediaRetry((value) => value + 1);
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(textContent);
      setCopyMessage("Copiado");
    } catch {
      setCopyMessage("No se pudo copiar");
    }
  };

  const closeFromDialog = () => {
    if (open) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={closeFromDialog}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      onKeyDown={(event) => {
        // Esc closes only the viewer; keep the surrounding activity panel's window-level Esc handler from also firing.
        if (event.key === "Escape") event.stopPropagation();
        const target = event.target;
        const reservesArrowKeys =
          target instanceof HTMLElement &&
          (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO|AUDIO)$/.test(target.tagName));
        if (reservesArrowKeys && (event.key === "ArrowLeft" || event.key === "ArrowRight")) return;
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          navigate(-1);
        } else if (event.key === "ArrowRight") {
          event.preventDefault();
          navigate(1);
        } else if (image && (event.key === "+" || event.key === "=")) {
          event.preventDefault();
          zoom(1);
        } else if (image && event.key === "-") {
          event.preventDefault();
          zoom(-1);
        }
      }}
      className="m-auto h-[min(90dvh,56rem)] w-[min(72rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-2xl border border-line-soft bg-bg p-0 text-ink shadow-lift backdrop:bg-bg-deep/80 backdrop:backdrop-blur-sm max-sm:m-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-screen max-sm:rounded-none"
    >
      <div className="flex h-full min-h-0 flex-col">
        <header className="shrink-0 border-b border-line-soft bg-bg-deep/60">
          <div className="flex items-start gap-3 p-3 sm:p-4">
            <FileGlyph evidence={evidence} />
            <div className="min-w-0 flex-1">
              <p className="engraved">{TYPE_LABEL[evidence.type]}</p>
              <h2 id={titleId} ref={titleRef} tabIndex={-1} className="mt-0.5 line-clamp-2 break-words text-base font-semibold leading-snug outline-none sm:text-lg">
                {evidence.title}
              </h2>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1.5"><Icon name="user" size={13} />{evidence.authorName ?? "—"}</span>
                <span className="inline-flex items-center gap-1.5"><Icon name="clock" size={13} />{formatDate(evidence.createdAt)}</span>
                {activeRun?.agentName && <span className="inline-flex items-center gap-1.5"><Icon name="pulse" size={13} />{activeRun.agentName}</span>}
              </p>
            </div>
            <IconButton icon="close" label="Cerrar visor" onClick={() => dialogRef.current?.close()} />
          </div>
          <div className="flex flex-wrap items-center gap-1 border-t border-line-soft px-2 py-1 sm:px-3">
            <IconButton icon="chevronLeft" label="Evidencia anterior" disabled={index <= 0} onClick={() => navigate(-1)} />
            <span className="min-w-14 text-center font-mono text-xs text-ink-2" aria-live="polite">
              {index + 1} / {items.length}
            </span>
            <IconButton icon="chevronRight" label="Evidencia siguiente" disabled={index < 0 || index >= items.length - 1} onClick={() => navigate(1)} />
            <span aria-hidden className="mx-1 h-6 w-px bg-line-soft" />
            {downloadUrl && <IconLink icon="download" label="Descargar" href={downloadUrl} download />}
            {openUrl && <IconLink icon="external" label="Abrir en pestaña nueva" href={openUrl} target="_blank" rel="noopener noreferrer nofollow" />}
            {canCopy && <IconButton icon={copyMessage === "Copiado" ? "check" : "copy"} label="Copiar texto" onClick={copyText} />}
            <span className="text-xs text-ink-3" role="status">{copyMessage}</span>
            {image && (
              <div className="ml-auto flex items-center gap-1">
                <IconButton icon="fit" label="Ajustar a la pantalla" aria-pressed={fitImage && imageScale === 1} onClick={() => { setFitImage(true); setImageScale(1); }} />
                <button
                  type="button"
                  aria-label="Tamaño real"
                  title="Tamaño real"
                  aria-pressed={!fitImage}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-transparent font-mono text-xs text-ink-2 transition-colors hover:border-line-soft hover:bg-lume-soft aria-pressed:border-gold-soft aria-pressed:bg-lume-soft aria-pressed:text-lume focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)]"
                  onClick={() => { setFitImage(false); setImageScale(1); }}
                >
                  1:1
                </button>
                <IconButton icon="zoomOut" label="Alejar imagen" onClick={() => zoom(-1)} />
                <span className="min-w-12 text-center font-mono text-xs text-ink-3" aria-live="polite">{Math.round(imageScale * 100)}%</span>
                <IconButton icon="zoomIn" label="Acercar imagen" onClick={() => zoom(1)} />
              </div>
            )}
            {(textRecord || uploadedText) && (
              <IconButton icon="wrap" label="Ajustar líneas" className="ml-auto" aria-pressed={wrapLines} onClick={() => setWrapLines((value) => !value)} />
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 p-4 sm:p-6">
          {image && fileUrl && (
            <div className="flex h-full min-h-0 flex-col items-center gap-3">
              <button
                type="button"
                className={`min-h-0 w-full flex-1 rounded-xl bg-bg-deep p-2 ${fitImage && imageScale === 1 ? "flex items-center justify-center overflow-hidden" : "overflow-auto"}`}
                aria-label="Acercar o alejar imagen"
                onClick={() => zoom(imageScale >= 2 ? -1 : 1)}
              >
                {mediaState !== "error" && (
                  // eslint-disable-next-line @next/next/no-img-element -- privada; la API conserva autorización y nosniff
                  <img
                    src={mediaUrl ?? fileUrl}
                    alt={evidence.title}
                    onLoad={() => setMediaState("ready")}
                    onError={() => setMediaState("error")}
                    className={fitImage && imageScale === 1 ? "max-h-full max-w-full object-contain" : "mx-auto max-w-none"}
                    style={fitImage && imageScale === 1 ? undefined : fitImage ? { width: `${imageScale * 100}%`, height: "auto" } : { zoom: imageScale }}
                  />
                )}
              </button>
              <PreviewStatus state={mediaState} onRetry={retryMedia} downloadUrl={downloadUrl} />
            </div>
          )}

          {pdf && fileUrl && (
            <div className="flex h-full min-h-[60vh] flex-col gap-3">
              {mediaState !== "error" && (
                <iframe title={evidence.title} src={mediaUrl ?? fileUrl} onError={() => setMediaState("error")} className="min-h-[60vh] w-full flex-1 rounded-lg border border-line-soft bg-bg-deep" />
              )}
              <PreviewStatus state={mediaState} onRetry={retryMedia} downloadUrl={downloadUrl} />
              <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost min-h-11 self-start px-3">
                Abrir o descargar
              </a>
            </div>
          )}

          {video && fileUrl && (
            <div className="flex h-full min-h-[60vh] items-center justify-center">
              {mediaState !== "error" && (
                <video src={mediaUrl ?? fileUrl} controls preload="metadata" onLoadedData={() => setMediaState("ready")} onError={() => setMediaState("error")} className="max-h-[70vh] max-w-full rounded-lg bg-bg-deep" aria-label={evidence.title} />
              )}
              <PreviewStatus state={mediaState} onRetry={retryMedia} downloadUrl={downloadUrl} />
            </div>
          )}

          {textRecord && (
            <div className="flex h-full min-h-[50vh] flex-col gap-3">
              <pre className={`min-h-0 flex-1 overflow-auto rounded-lg bg-bg-deep p-4 font-mono text-sm text-ink-2 ${wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}>
                {textContent || "Sin contenido"}
              </pre>
            </div>
          )}

          {uploadedText && (
            <div className="flex h-full min-h-[50vh] flex-col gap-3">
              {fileState === "loading" && <p className="animate-pulse rounded-lg bg-bg-deep p-4 text-sm text-ink-3" role="status">Cargando vista previa…</p>}
              {fileState === "error" && (
                <div className="rounded-lg border border-line-soft p-4" role="alert">
                  <p className="text-sm">No se pudo cargar la vista previa.</p>
                  <button type="button" className="btn btn-ghost mt-3 min-h-11 px-3" onClick={() => { setFileState("loading"); setFilePreview(null); setRetryCount((value) => value + 1); }}>
                    Reintentar
                  </button>
                </div>
              )}
              {fileState === "ready" && (
                <>
                  {fileTruncated && (
                    <p className="text-xs text-ink-3">
                      Se muestra el inicio del archivo ({formatSize(MAX_TEXT_PREVIEW_BYTES)}). {downloadUrl && <a href={downloadUrl} className="text-lume underline">Descargar completo</a>}.
                    </p>
                  )}
                  <pre className={`min-h-0 flex-1 overflow-auto rounded-lg bg-bg-deep p-4 font-mono text-sm text-ink-2 ${wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`}>
                    {filePreview || "Archivo vacío"}
                  </pre>
                </>
              )}
            </div>
          )}

          {(evidence.type === "link" || evidence.type === "pr") && (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
              <FileGlyph evidence={evidence} />
              {evidence.url && <p className="max-w-full break-all font-mono text-sm text-ink-2">{evidence.url}</p>}
              {safeUrl ? (
                <a href={safeUrl.href} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-ghost min-h-11 px-4">
                  Abrir en pestaña nueva · {safeUrl.host}
                </a>
              ) : (
                <p className="text-sm text-ink-3">La URL no se puede abrir de forma segura.</p>
              )}
            </div>
          )}

          {evidence.type === "file" && !uploadedText && !pdf && !video && (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-center">
              <FileGlyph evidence={evidence} />
              <p className="break-all text-sm font-medium">{evidence.fileName ?? evidence.title}</p>
              <p className="text-xs text-ink-3">{formatSize(evidence.size)}</p>
              {downloadUrl && <a href={downloadUrl} className="btn btn-ghost min-h-11 px-4">Descargar archivo</a>}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
