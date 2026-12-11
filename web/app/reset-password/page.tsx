import { Suspense } from "react";
import { ResetPasswordView } from "@/components/account/auth-views";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";

export const metadata = { title: "Choose a password", robots: { index: false } };

export default function Page() {
  return (
    <>
      <SiteHeader variant="minimal" />
      <PageContainer className="flex items-start md:items-center">
        <Suspense fallback={<div className="mx-auto w-full max-w-[440px] h-80 rounded-xl bg-surface-container animate-pulse" />}>
          <ResetPasswordView />
        </Suspense>
      </PageContainer>
    </>
  );
}
