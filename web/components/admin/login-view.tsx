"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Store } from "lucide-react";
import { ApiRequestError, adminApi, authApi, errorMessage } from "@/lib/api";
import type { DevLoginUser } from "@/lib/types";
import { hardNavigate } from "../account-provider";
import { PasswordField, TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";

export function LoginView() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  // Dev picker: only when the API runs with DEV_LOGIN=true (local testing).
  const [users, setUsers] = useState<DevLoginUser[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    adminApi
      .devUsers()
      .then((u) => alive && setUsers(u))
      .catch((err) => {
        if (alive && !(err instanceof ApiRequestError && err.status === 404)) setFailure(errorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("password");
    setFailure(null);
    setErrors({});
    try {
      const me = await authApi.login(email.trim(), password);
      if (!me.is_admin) {
        await authApi.logout().catch(() => undefined);
        setFailure("This account has no admin access. Customers sign in on the store.");
        setBusy(null);
        return;
      }
      // Full load: a new session must not reuse client state from the last one.
      hardNavigate("/admin/orders");
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      setBusy(null);
    }
  }

  async function devSignIn(email: string) {
    setBusy(email);
    setFailure(null);
    try {
      await adminApi.devSignIn(email);
      hardNavigate("/admin/orders");
    } catch (err) {
      setFailure(errorMessage(err));
      setBusy(null);
    }
  }

  return (
    <main className="flex-1 grid place-items-center p-4">
      <div className={`${cls.card} w-full max-w-[420px] p-8 flex flex-col gap-5`}>
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-2">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="2" y="2" width="20" height="20" rx="4" fill="#0037B0" />
              <circle cx="12" cy="12" r="4.5" fill="#FFFFFF" />
            </svg>
            <span className="font-headline text-title-lg font-semibold">TINGO Admin</span>
          </span>
          <h1 className="text-headline-lg font-bold mt-2">Sign in</h1>
          <p className="font-body text-body-md text-on-surface-variant">Manage vendor orders and products.</p>
        </div>

        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField id="email" label="Email" type="email" autoComplete="username" value={email} onChange={setEmail} error={errors.email} />
          <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={errors.password} />
          <Link href="/forgot-password" className="self-start font-body text-body-sm font-semibold text-primary hover:underline">
            Forgot password?
          </Link>
          {failure && <Notice>{failure}</Notice>}
          <button type="submit" className={cls.btnPrimary} disabled={busy !== null}>
            {busy === "password" ? "Signing in…" : "Sign in"}
          </button>
        </form>

        {users && users.length > 0 && (
        <div className="flex flex-col gap-3 pt-4 border-t border-outline-variant">
        <Notice tone="info">Test mode (DEV_LOGIN): choose an account, no password needed.</Notice>
        <ul className="flex flex-col gap-3">
          {users.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => devSignIn(u.email)}
                disabled={busy !== null}
                className="w-full flex items-center justify-between gap-3 rounded-lg border border-outline-variant px-4 py-3 text-left hover:border-primary hover:bg-primary/5 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="min-w-0">
                  <span className="block font-body text-label-lg font-semibold">
                    {u.is_super_admin ? "Super admin" : `Vendor · ${u.org_names}`}
                  </span>
                  <span className="block font-body text-body-sm text-on-surface-variant truncate">{u.email}</span>
                </span>
                <ArrowRight className="size-[18px] shrink-0 text-primary" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        </div>
        )}

        <div className="pt-4 border-t border-outline-variant">
          <Link href="/" className="inline-flex items-center gap-2 font-body text-body-sm text-on-surface-variant hover:text-on-surface">
            <Store className="size-4" aria-hidden="true" />
            View storefront
          </Link>
        </div>
      </div>
    </main>
  );
}
