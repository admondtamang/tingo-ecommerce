import Link from "next/link";
import type { ComponentProps } from "react";

/** Shared class names so every screen uses the same tokens. */
export const cls = {
  card: "bg-surface-container-lowest border border-outline-variant rounded-xl",
  btnPrimary:
    "inline-flex items-center justify-center gap-2 rounded-button bg-primary px-5 h-12 text-on-primary font-body text-label-lg font-semibold " +
    "hover:bg-primary-container transition-colors duration-[120ms] ease-out disabled:opacity-50 disabled:cursor-not-allowed " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
  btnSecondary:
    "inline-flex items-center justify-center gap-2 rounded-button border border-outline-variant bg-surface-container-lowest px-4 h-10 " +
    "text-on-surface font-body text-label-lg font-semibold hover:bg-surface-container-low transition-colors duration-[120ms] ease-out " +
    "disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
  input:
    "w-full h-12 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 font-body text-body-lg text-on-surface " +
    "placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 " +
    "aria-[invalid=true]:border-error",
  label: "block mb-1.5 font-body text-label-md font-semibold text-on-surface",
  price: "font-mono text-mono-md tabular-nums",
};

export function Logo() {
  return (
    <Link href="/" className="inline-flex items-center gap-2 rounded text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4" fill="#0037B0" />
        <circle cx="12" cy="12" r="4.5" fill="#FFFFFF" />
      </svg>
      <span className="font-headline text-title-lg font-semibold tracking-tight">TINGO</span>
    </Link>
  );
}

export function PageContainer({ className = "", ...props }: ComponentProps<"main">) {
  return <main className={`flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-8 py-6 md:py-8 ${className}`} {...props} />;
}

export function Notice({ tone = "error", children }: { tone?: "error" | "info"; children: React.ReactNode }) {
  const tones = {
    error: "bg-error-container text-on-error-container border-error/20",
    info: "bg-surface-container-low text-on-surface-variant border-outline-variant",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 font-body text-body-md ${tones[tone]}`}>
      {children}
    </div>
  );
}
