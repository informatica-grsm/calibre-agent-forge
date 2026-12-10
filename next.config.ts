import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

/** Short commit: GIT_SHA build arg (Docker has no .git) or local git; empty when unknown. */
function gitSha() {
  const fromEnv = (process.env.GIT_SHA ?? "").trim();
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}

const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  // Build identity shown in the footer and /api/health, so a deploy can be told apart at a glance.
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
    NEXT_PUBLIC_GIT_SHA: gitSha(),
  },
  // Public prefix when served under a sub-path (set at build time; empty = domain root).
  ...(basePath ? { basePath } : {}),
  // App autenticada y 100 % dinámica: se usa el modelo de renderizado por petición
  // (sin Cache Components), más simple para datos por usuario y tiempo real.
  serverExternalPackages: ["pg", "pdfkit", "exceljs"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
