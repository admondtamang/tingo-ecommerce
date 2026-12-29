import { CheckoutView } from "@/components/checkout-view";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return (
    <>
      <SiteHeader variant="checkout" />
      <PageContainer>
        <CheckoutView />
      </PageContainer>
    </>
  );
}
