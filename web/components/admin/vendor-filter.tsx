"use client";

import { useEffect, useState } from "react";
import { adminApi } from "@/lib/api";
import type { AdminVendor } from "@/lib/types";

/** Platform screens: narrow a list to one vendor ("" = all vendors). */
export function VendorFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [vendors, setVendors] = useState<AdminVendor[]>([]);
  useEffect(() => {
    adminApi.platform.vendors().then(setVendors, () => undefined);
  }, []);
  return (
    <label className="flex items-center gap-2 font-body text-label-md text-on-surface-variant">
      <span className="shrink-0">Vendor</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md text-on-surface"
      >
        <option value="">All vendors</option>
        {vendors.map((v) => (
          <option key={v.id} value={v.id}>
            {v.name}
          </option>
        ))}
      </select>
    </label>
  );
}
