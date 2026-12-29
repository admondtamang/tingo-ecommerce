import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:8080";

function s3RemotePattern(): NextConfig["images"] {
  const raw = process.env.NEXT_PUBLIC_S3_URL;
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    return {
      remotePatterns: [
        { protocol: u.protocol.replace(":", "") as "http" | "https", hostname: u.hostname, port: u.port, pathname: `${u.pathname}/**` },
      ],
    };
  } catch {
    return undefined;
  }
}

const nextConfig: NextConfig = {
  // Production image ships only .next/standalone (see web/Dockerfile).
  output: "standalone",
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Two root layouts (TINGO and vendor shops), so unknown addresses need a page of their own.
    globalNotFound: true,
    optimizePackageImports: ["iconsax-reactjs"],
  },
  images: s3RemotePattern(),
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
