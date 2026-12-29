import { Suspense } from "react";
import { UserDetailView } from "@/components/admin/users-view";
import { Skeleton } from "@/components/ds/spinner";

export const metadata = { title: "Member" };

export default function Page(props: PageProps<"/admin/platform/users/[id]">) {
  return (
    <Suspense fallback={<div className="p-4 md:p-6"><Skeleton className="h-80" /></div>}>
      <UserDetailView params={props.params} />
    </Suspense>
  );
}
