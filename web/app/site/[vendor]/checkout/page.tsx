import { CheckoutView } from "@/components/checkout-view";
import { PageContainer } from "@/components/ui";
import { VendorHeader } from "../vendor-header";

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
