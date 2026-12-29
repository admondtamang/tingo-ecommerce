import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ThemeToggle } from "@/components/ds/theme-toggle";
import { BasicsDemo } from "./basics";
import { DataDemo } from "./data";
import { DatesDemo } from "./dates";
import { ShellDemo } from "./shell";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

/** Every component of components/ds in one place, to compare with the design system's previews. Not in production. */
export default function DesignPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="flex flex-1 flex-col gap-6 bg-surface-muted p-4 font-sans text-body-1 text-body md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h3">Design system</h1>
        <ThemeToggle />
      </div>
      <BasicsDemo />
      <DataDemo />
      <DatesDemo />
      <ShellDemo />
    </main>
  );
}
