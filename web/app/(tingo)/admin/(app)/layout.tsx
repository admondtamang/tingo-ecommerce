import { Suspense } from "react";
import { AdminLoading, AdminShell } from "@/components/admin/admin-shell";
import { AdminQueryProvider } from "@/components/admin/query-provider";

// The shell reads the pathname and the session on the client, so it sits in a
// Suspense boundary: the static shell prerenders, the rest streams in.
export default function AdminAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminQueryProvider>
      <Suspense fallback={<AdminLoading />}>
        <AdminShell>{children}</AdminShell>
      </Suspense>
    </AdminQueryProvider>
  );
}
