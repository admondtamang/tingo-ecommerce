import { CheckoutView } from "@/components/checkout-view";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";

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
