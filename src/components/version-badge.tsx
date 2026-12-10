import { APP_VERSION, BUILD_TIME, formatBuildTime, GIT_SHA } from "@/lib/version";

/** Discreet build identity: version, commit and build time. Lets anyone check a deploy took effect. */
export function VersionBadge({ className = "" }: { className?: string }) {
  const built = formatBuildTime();
  const title = [`Calibre v${APP_VERSION}`, GIT_SHA && `commit ${GIT_SHA}`, BUILD_TIME && `compilado ${BUILD_TIME}`].filter(Boolean).join(" · ");
  return (
    <p
      className={`engraved flex flex-wrap items-center justify-center gap-x-2 gap-y-1 !text-[.62rem] opacity-70 print:hidden ${className}`}
      title={title}
      aria-label={title}
    >
      <span>Calibre v{APP_VERSION}</span>
      {GIT_SHA && (
        <>
          <span aria-hidden>·</span>
          <span className="font-mono normal-case tracking-normal">{GIT_SHA}</span>
        </>
      )}
      {built && (
        <>
          <span aria-hidden>·</span>
          <span>compilado {built}</span>
        </>
      )}
    </p>
  );
}
