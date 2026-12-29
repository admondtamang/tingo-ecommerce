/** Class names the vendor themes share. TINGO itself is built from components/ds. */
export const cls = {
  card: "bg-surface-raised border border-control rounded-xl",
  btnPrimary:
    "inline-flex items-center justify-center gap-2 rounded-button bg-primary px-5 h-12 text-on-primary font-sans text-label-lg font-semibold " +
    "hover:bg-primary-hover transition-colors duration-[120ms] ease-out disabled:opacity-50 disabled:cursor-not-allowed " +
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
  btnSecondary:
    "inline-flex items-center justify-center gap-2 rounded-button border border-control bg-surface-raised px-4 h-10 " +
    "text-heading font-sans text-label-lg font-semibold hover:bg-surface-muted transition-colors duration-[120ms] ease-out " +
    "disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
  price: "font-mono text-mono-md tabular-nums",
};

export function Notice({ tone = "error", children }: { tone?: "error" | "info"; children: React.ReactNode }) {
  const tones = {
    error: "bg-error-subtle text-error-strong border-error/20",
    info: "bg-surface-muted text-muted border-control",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 font-sans text-body-md ${tones[tone]}`}>
      {children}
    </div>
  );
}
