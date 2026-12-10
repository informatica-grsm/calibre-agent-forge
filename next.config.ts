import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
