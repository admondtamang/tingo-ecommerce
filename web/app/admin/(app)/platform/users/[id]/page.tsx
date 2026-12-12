import { Suspense } from "react";
import { UserDetailView } from "@/components/admin/users-view";

export const metadata = { title: "Member" };

export default function Page(props: PageProps<"/admin/platform/users/[id]">) {
  return (
    <Suspense fallback={<div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />}>
      <UserDetailView params={props.params} />
    </Suspense>
  );
}
