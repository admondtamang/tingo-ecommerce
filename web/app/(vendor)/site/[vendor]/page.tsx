import { notFound } from "next/navigation";
import { ClassicHome } from "@/components/vendor-themes/classic/home";
import { GalleryFooter } from "@/components/vendor-themes/gallery/footer";
import { GalleryHome } from "@/components/vendor-themes/gallery/home";
import { VendorHeader } from "@/components/vendor-themes/header";
import { getVendor } from "@/lib/api";
import { readShop } from "@/lib/shop";

export default async function VendorSitePage(props: PageProps<"/site/[vendor]">) {
  const vendor = await getVendor((await props.params).vendor);
  if (!vendor) notFound();
  const shop = readShop(await props.searchParams);
  return (
    <>
      <VendorHeader params={props.params} />
      {vendor.theme === "gallery" ? (
        <>
          <GalleryHome vendor={vendor} shop={shop} />
          <GalleryFooter vendor={vendor} />
        </>
      ) : (
        <ClassicHome vendor={vendor} shop={shop} />
      )}
    </>
  );
}
