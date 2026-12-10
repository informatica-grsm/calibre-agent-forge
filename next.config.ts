import type { NextConfig } from "next";

const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

const nextConfig: NextConfig = {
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
