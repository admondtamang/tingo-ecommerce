"use client";

import { createContext, useContext, useRef, type ComponentProps, type RefObject } from "react";

/**
 * Menus and dialogs are drawn at the end of <body>, outside a vendor shop's themed wrapper. ThemeScope gives them a
 * place inside it, so they take the shop's colours. TINGO's theme sits on <html> and needs none of this.
 */
const PortalContext = createContext<RefObject<HTMLElement | null> | undefined>(undefined);
export const usePortalContainer = () => useContext(PortalContext);

export function ThemeScope({ children, ...rest }: ComponentProps<"div">) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div {...rest} ref={ref}>
      <PortalContext.Provider value={ref}>{children}</PortalContext.Provider>
    </div>
  );
}
