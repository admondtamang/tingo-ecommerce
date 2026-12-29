import { CartView } from "@/components/cart-view";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Your cart" };

export default function CartPage() {
  return (
    <>
      <SiteHeader variant="cart" />
      <PageContainer>
        <CartView />
      </PageContainer>
    </>
  );
}
