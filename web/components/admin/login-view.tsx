"use client";

import { useEffect, useState } from "react";
import { ApiRequestError, adminApi, authApi, errorMessage } from "@/lib/api";
import type { DevLoginUser } from "@/lib/types";
import { hardNavigate } from "../account-provider";
import { Button, ButtonLink } from "../ds/button";
import { Card } from "../ds/card";
import { PasswordField, TextField } from "../ds/field";
import { ArrowRight2, Shop } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";
import { Logo } from "../ds/logo";
import { apiFailure, type FieldErrors } from "@/lib/form";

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
    <main className="grid flex-1 place-items-center bg-surface-muted p-4 font-sans text-body-1 text-body">
      <Card className="flex w-full max-w-105 flex-col gap-6">
        <div className="flex flex-col items-start gap-1">
          <Logo word="TINGO Admin" />
          <h1 className="mt-4 text-h4">Sign in</h1>
          <p className="text-muted">Manage vendor orders and products.</p>
        </div>

        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <TextField id="email" label="Email" type="email" autoComplete="username" value={email} onChange={setEmail} error={errors.email} />
          <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={errors.password} />
          <ButtonLink href="/forgot-password" variant="link" className="self-start">Forgot password?</ButtonLink>
          {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
          <Button type="submit" size="lg" pending={busy === "password"} disabled={busy !== null}>Sign in</Button>
        </form>

        {users && users.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-divider pt-6">
            <InlineAlert>Test mode (DEV_LOGIN): choose an account, no password needed.</InlineAlert>
            <ul className="flex flex-col gap-2">
              {users.map((u) => (
                <li key={u.id}>
                  <Button
                    variant="bare"
                    onClick={() => devSignIn(u.email)}
                    disabled={busy !== null}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-control px-4 py-2 text-left transition-colors duration-150 not-data-disabled:hover:border-primary not-data-disabled:hover:bg-primary-subtle focus-ring data-disabled:opacity-60"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-heading">{u.is_super_admin ? "Super admin" : `Vendor · ${u.org_names}`}</span>
                      <span className="block truncate text-body-2 text-muted">{u.email}</span>
                    </span>
                    <ArrowRight2 className="size-4 shrink-0 text-icon-default" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="border-t border-divider pt-4">
          <ButtonLink href="/" variant="link" icon={Shop}>View storefront</ButtonLink>
        </div>
      </Card>
    </main>
  );
}
