import { PlatformVendorScope } from "@/components/admin/admin-shell";

/** Super admins: one vendor's screens, opened from the platform lists (no masquerade). */
export default async function PlatformVendorLayout(props: LayoutProps<"/admin/platform/v/[vendor]">) {
  const { vendor } = await props.params;
  return <PlatformVendorScope vendorId={vendor}>{props.children}</PlatformVendorScope>;
}
