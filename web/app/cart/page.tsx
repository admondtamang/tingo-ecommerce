import { CartView } from "@/components/cart-view";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";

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
