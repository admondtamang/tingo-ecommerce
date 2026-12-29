import { CartView } from "@/components/cart-view";
import { PageContainer } from "@/components/ui";
import { VendorHeader } from "../vendor-header";

export const metadata = { title: "Your cart" };

export default function VendorSiteCartPage(props: PageProps<"/site/[vendor]/cart">) {
  return (
    <>
      <VendorHeader params={props.params} variant="cart" />
      <PageContainer>
        <CartView />
      </PageContainer>
    </>
  );
}
