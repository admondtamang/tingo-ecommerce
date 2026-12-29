import { CheckoutView } from "@/components/checkout-view";
import { PageContainer } from "@/components/page-container";
import { VendorHeader } from "@/components/vendor-themes/header";

export const metadata = { title: "Checkout" };

export default function VendorSiteCheckoutPage(props: PageProps<"/site/[vendor]/checkout">) {
  return (
    <>
      <VendorHeader params={props.params} variant="checkout" />
      <PageContainer>
        <CheckoutView />
      </PageContainer>
    </>
  );
}
