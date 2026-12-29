import { notFound } from "next/navigation";
import { ClassicHome } from "@/components/vendor-themes/classic/home";
import { GalleryFooter } from "@/components/vendor-themes/gallery/footer";
import { GalleryHome } from "@/components/vendor-themes/gallery/home";
import { VendorHeader } from "@/components/vendor-themes/header";
import { getVendor } from "@/lib/api";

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
        <ClassicHome vendor={vendor} />
      )}
    </>
  );
}
