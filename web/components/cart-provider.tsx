"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ApiRequestError, cartApi, errorMessage } from "@/lib/api";
import type { Cart } from "@/lib/types";

interface CartContextValue {
  /** Last cart returned by the server; null until the first load. */
  cart: Cart | null;
  pending: boolean;
  error: string | null;
  clearError: () => void;
  /** Runs a cart mutation and replaces local state with the server's cart. */
  run: (op: () => Promise<Cart>) => Promise<boolean>;
  reload: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setCart(await cartApi.get());
  }, []);

  useEffect(() => {
    let alive = true;
    cartApi.get().then((c) => alive && setCart(c));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback(async (op: () => Promise<Cart>) => {
    setPending(true);
    setError(null);
    try {
      setCart(await op());
      return true;
    } catch (err) {
      setError(errorMessage(err));
      // Cart errors carry the server's current cart: resync instead of guessing.
      if (err instanceof ApiRequestError && err.cart) setCart(err.cart);
      return false;
    } finally {
      setPending(false);
    }
  }, []);

  const value = useMemo(
    () => ({ cart, pending, error, clearError: () => setError(null), run, reload }),
    [cart, pending, error, run, reload],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}
