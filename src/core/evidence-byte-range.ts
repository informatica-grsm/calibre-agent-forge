export type ByteRangeResult =
  | { kind: "none" }
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" };

/** Parses one RFC-style byte range; malformed or multi-range headers are ignored. */
export function parseByteRange(header: string | null, fileSize: number): ByteRangeResult {
  if (!header) return { kind: "none" };
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return { kind: "none" };
  if (!Number.isSafeInteger(fileSize) || fileSize <= 0) return { kind: "unsatisfiable" };

  const total = fileSize;
  const startText = match[1];
  const endText = match[2];

  if (!startText) {
    const suffixLength = Number(endText);
    if (!Number.isSafeInteger(suffixLength) && suffixLength !== Number.POSITIVE_INFINITY)
      return { kind: "unsatisfiable" };
    if (suffixLength <= 0) return { kind: "unsatisfiable" };
    return {
      kind: "range",
      start: Number.isFinite(suffixLength) ? Math.max(0, total - suffixLength) : 0,
      end: total - 1,
    };
  }

  const start = Number(startText);
  if (!Number.isSafeInteger(start) || start < 0 || start >= total) return { kind: "unsatisfiable" };
  const requestedEnd = endText ? Number(endText) : total - 1;
  if (requestedEnd < start) return { kind: "unsatisfiable" };

  return {
    kind: "range",
    start,
    end: Number.isSafeInteger(requestedEnd) ? Math.min(requestedEnd, total - 1) : total - 1,
  };
}
