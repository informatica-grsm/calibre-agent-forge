import type { ReactNode } from "react";

/**
 * Minimal line-icon set. Same thin round stroke as the brand gear, always `currentColor`,
 * so icons follow the light/dark theme without hardcoded colors.
 */
const PATHS = {
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  download: <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />,
  external: <path d="M14 5h5v5M19 5l-8 8M18 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 18V9.5A1.5 1.5 0 0 1 7.5 8H10" />,
  copy: (
    <>
      <rect x="9" y="9" width="10.5" height="10.5" rx="2" />
      <path d="M15 9V7.5A1.5 1.5 0 0 0 13.5 6h-6A1.5 1.5 0 0 0 6 7.5v6A1.5 1.5 0 0 0 7.5 15H9" />
    </>
  ),
  check: <path d="M5.5 12.5l4.2 4.2L18.5 8" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 11v5M13.5 11v5" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="M5 17l4.5-4.5 3 3 2-2L19 17" />
    </>
  ),
  file: <path d="M7 4h7l4 4v11.5a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5zM14 4v4h4" />,
  doc: <path d="M7 4h7l4 4v11.5a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5zM14 4v4h4M9.5 12.5h5M9.5 15.5h5" />,
  video: (
    <>
      <rect x="3.5" y="6" width="12" height="12" rx="2" />
      <path d="M15.5 10.5l5-2.5v8l-5-2.5" />
    </>
  ),
  terminal: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M7.5 10l3 2.5-3 2.5M12.5 15.5h4" />
    </>
  ),
  test: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12.5l2.5 2.5 4.5-5" />
    </>
  ),
  link: <path d="M10 14a3.5 3.5 0 0 0 5 0l3-3a3.5 3.5 0 0 0-5-5l-1 1M14 10a3.5 3.5 0 0 0-5 0l-3 3a3.5 3.5 0 0 0 5 5l1-1" />,
  branch: (
    <>
      <circle cx="7" cy="6" r="2" />
      <circle cx="7" cy="18" r="2" />
      <circle cx="17" cy="8" r="2" />
      <path d="M7 8v8M17 10a5 5 0 0 1-5 5H9.5" />
    </>
  ),
  archive: (
    <>
      <rect x="4" y="4.5" width="16" height="4" rx="1" />
      <path d="M5.5 8.5V19a.5.5 0 0 0 .5.5h12a.5.5 0 0 0 .5-.5V8.5M10 12.5h4" />
    </>
  ),
  note: <path d="M5 6.5h14M5 11h14M5 15.5h9" />,
  wrap: <path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-3M14.5 15.5L12 18l2.5 2.5M4 18h5" />,
  fit: <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />,
  zoomIn: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5M11 8v6M8 11h6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5M8 11h6" />
    </>
  ),
  folder: <path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z" />,
  pulse: <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c.8-3.2 3.7-5 7-5s6.2 1.8 7 5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className = "" }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

const TONE = {
  neutral: "text-ink-2 hover:bg-lume-soft hover:text-ink",
  danger: "text-ink-3 hover:bg-ruby/10 hover:text-ruby",
} as const;

const BUTTON_BASE =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-transparent transition-colors hover:border-line-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--lume)] disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:border-gold-soft aria-pressed:bg-lume-soft aria-pressed:text-lume";

/** Square 44 px icon button. The visible label lives in `label` (aria-label + native tooltip). */
export function IconButton({
  icon,
  label,
  tone = "neutral",
  className = "",
  ...rest
}: {
  icon: IconName;
  label: string;
  tone?: keyof typeof TONE;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title" | "children">) {
  return (
    <button type="button" aria-label={label} title={label} className={`${BUTTON_BASE} ${TONE[tone]} ${className}`} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/** Same look as IconButton, for links (download, open in a new tab). */
export function IconLink({
  icon,
  label,
  tone = "neutral",
  className = "",
  ...rest
}: {
  icon: IconName;
  label: string;
  tone?: keyof typeof TONE;
} & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "aria-label" | "title" | "children">) {
  return (
    <a aria-label={label} title={label} className={`${BUTTON_BASE} ${TONE[tone]} ${className}`} {...rest}>
      <Icon name={icon} />
    </a>
  );
}

type EvidenceLike = { type: "image" | "file" | "log" | "link" | "pr" | "test" | "text"; mime?: string | null; fileName?: string | null };

/** Icon that best represents an evidence record (by type, then by MIME/extension for files). */
export function evidenceIcon(evidence: EvidenceLike): IconName {
  switch (evidence.type) {
    case "image":
      return "image";
    case "log":
      return "terminal";
    case "test":
      return "test";
    case "text":
      return "note";
    case "link":
      return "link";
    case "pr":
      return "branch";
    case "file": {
      const name = evidence.fileName ?? "";
      if (evidence.mime === "video/mp4" || evidence.mime === "video/webm" || /\.(mp4|webm)$/i.test(name)) return "video";
      if (evidence.mime?.includes("zip") || /\.(zip|gz|tar)$/i.test(name)) return "archive";
      if (evidence.mime === "application/pdf" || evidence.mime === "application/json" || evidence.mime?.startsWith("text/") || /\.(pdf|json|csv|txt|md|markdown|log)$/i.test(name)) return "doc";
      return "file";
    }
  }
}
