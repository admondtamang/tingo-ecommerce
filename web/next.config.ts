import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:8080";

const nextConfig: NextConfig = {
  // Production image ships only .next/standalone (see web/Dockerfile).
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Browser calls /api/* → Go API (same origin: no CORS, backend URL hidden).
  // Rewrites are fixed at build time (API_URL build arg in the image). In production
  // the reverse proxy (deploy/Caddyfile) sends /api/* straight to the API, so this
  // is only the fallback; server components read API_URL at runtime.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
