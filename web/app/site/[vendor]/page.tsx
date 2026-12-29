import { notFound } from "next/navigation";
import { GalleryFooter } from "@/components/gallery/footer";
import { GalleryHome } from "@/components/gallery/home";
import { PageContainer } from "@/components/ui";
import { VendorShop } from "@/components/vendor-shop";
import { getVendor } from "@/lib/api";
import { VendorHeader } from "./vendor-header";

export default async function VendorSitePage(props: PageProps<"/site/[vendor]">) {
  const vendor = await getVendor((await props.params).vendor);
  if (!vendor) notFound();
  return (
    <>
      <VendorHeader params={props.params} />
      {vendor.theme === "gallery" ? (
        <>
          <GalleryHome vendor={vendor} />
          <GalleryFooter vendor={vendor} />
        </>
      ) : (
        <PageContainer className="flex flex-col gap-6">
          <VendorShop slug={props.params.then((p) => p.vendor)} />
        </PageContainer>
      )}
    </>
  );
}
