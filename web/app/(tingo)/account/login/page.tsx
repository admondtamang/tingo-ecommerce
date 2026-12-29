import { Suspense } from "react";
import { LoginView } from "@/components/account/auth-views";
import { Skeleton } from "@/components/ds/spinner";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Sign in", robots: { index: false } };

export default function Page() {
  return (
    <>
      <SiteHeader variant="minimal" />
      <PageContainer className="flex items-start md:items-center">
        <Suspense fallback={<Skeleton className="mx-auto h-80 w-full max-w-[440px]" />}>
          <LoginView />
        </Suspense>
      </PageContainer>
    </>
  );
}
