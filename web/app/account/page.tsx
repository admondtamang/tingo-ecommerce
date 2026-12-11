import { AccountView } from "@/components/account/account-view";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";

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
