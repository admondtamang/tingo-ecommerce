import { AccountView } from "@/components/account/account-view";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Your account", robots: { index: false } };

export default function AccountPage() {
  return (
    <>
      <SiteHeader />
      <PageContainer>
        <AccountView />
      </PageContainer>
    </>
  );
}
