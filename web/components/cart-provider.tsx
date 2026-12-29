"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ApiRequestError, cartApi, errorMessage } from "@/lib/api";
import type { Cart } from "@/lib/types";

interface CartContextValue {
  /** Last cart returned by the server; null until the first load. */
  cart: Cart | null;
  pending: boolean;
  /**
   * Runs a cart mutation and replaces local state with the server's cart.
   * Mutations run one at a time, in call order, so an older answer never replaces a newer cart.
   * Resolves to null on success, or the error message for the caller to show.
   */
  run: (op: () => Promise<Cart>) => Promise<string | null>;
  reload: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [pending, setPending] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let alive = true;
    cartApi.get().then((c) => alive && setCart(c));
    return () => {
      alive = false;
    };
  }, []);

  const run = useCallback((op: () => Promise<Cart>) => {
    const result = queue.current.then(async () => {
      setPending(true);
      try {
        setCart(await op());
        return null;
      } catch (err) {
        // Cart errors carry the server's current cart: resync instead of guessing.
        if (err instanceof ApiRequestError && err.cart) setCart(err.cart);
        return errorMessage(err);
      } finally {
        setPending(false);
      }
    });
    queue.current = result;
    return result;
  }, []);

  const reload = useCallback(async () => {
    await run(() => cartApi.get());
  }, [run]);

  const value = useMemo(
    () => ({ cart, pending, run, reload }),
    [cart, pending, run, reload],
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}
