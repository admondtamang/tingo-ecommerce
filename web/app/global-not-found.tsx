import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found" };

/** Unknown addresses, on TINGO and on vendor shops alike, so it carries neither one's look. */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body style={{ minHeight: "100vh", margin: 0, display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", colorScheme: "light dark" }}>
        <main style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 24, fontWeight: 600, margin: 0 }}>Page not found</h1>
          <p style={{ margin: "8px 0 24px" }}>This page doesn&apos;t exist, or it has moved.</p>
          {/* A full page load: the home page has another root layout. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/">Go to the home page</a>
        </main>
      </body>
    </html>
  );
}
