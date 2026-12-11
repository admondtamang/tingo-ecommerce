"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { authApi } from "@/lib/api";
import { hardNavigate, safeNext } from "../account-provider";
import { PasswordField, TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";

function AuthCard({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={`${cls.card} mx-auto w-full max-w-[440px] p-6 md:p-8 flex flex-col gap-5`}>
      <div className="flex flex-col gap-1">
        <h1 className="text-headline-lg font-bold">{title}</h1>
        {intro && <p className="font-body text-body-md text-on-surface-variant">{intro}</p>}
      </div>
      {children}
    </div>
  );
}

const linkCls = "font-semibold text-primary hover:underline";

export function LoginView() {
  const next = safeNext(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await authApi.login(email.trim(), password);
      hardNavigate(next);
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Sign in" intro="See your orders and check out faster.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} required />
        <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={setPassword} error={errors.password} required />
        <Link href="/forgot-password" className={`${linkCls} font-body text-body-sm self-start`}>
          Forgot password?
        </Link>
        {failure && <Notice>{failure}</Notice>}
        <button type="submit" className={cls.btnPrimary} disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="font-body text-body-md text-on-surface-variant">
        New to TINGO?{" "}
        <Link href={`/account/register${next !== "/account" ? `?next=${encodeURIComponent(next)}` : ""}`} className={linkCls}>
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}

export function RegisterView() {
  const next = safeNext(useSearchParams().get("next"));
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await authApi.register(email.trim(), password, name.trim());
      hardNavigate(next);
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Create an account" intro="Your cart comes with you, and your orders stay in one place.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField id="name" label="Full name" autoComplete="name" value={name} onChange={setName} error={errors.name} />
        <TextField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} />
        <PasswordField
          id="password"
          label="Password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint="At least 10 characters."
        />
        {failure && <Notice>{failure}</Notice>}
        <button type="submit" className={cls.btnPrimary} disabled={busy}>
          {busy ? "Creating account…" : "Create account"}
        </button>
      </form>
      <p className="font-body text-body-md text-on-surface-variant">
        Already have an account?{" "}
        <Link href={`/account/login${next !== "/account" ? `?next=${encodeURIComponent(next)}` : ""}`} className={linkCls}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}

export function ForgotPasswordView() {
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await authApi.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <AuthCard title="Check your email">
        <Notice tone="info">
          If an account exists for <strong>{email.trim()}</strong>, we sent a link to choose a new password. It works once and expires in 1 hour.
        </Notice>
        <Link href="/account/login" className={cls.btnSecondary}>
          Back to sign in
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Forgot your password?" intro="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} />
        {failure && <Notice>{failure}</Notice>}
        <button type="submit" className={cls.btnPrimary} disabled={busy}>
          {busy ? "Sending…" : "Send link"}
        </button>
      </form>
      <Link href="/account/login" className={`${linkCls} font-body text-body-md`}>
        Back to sign in
      </Link>
    </AuthCard>
  );
}

export function ResetPasswordView() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      const me = await authApi.resetPassword(token, password);
      hardNavigate(me.is_admin ? "/admin" : "/account");
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthCard title="Choose a password">
        <Notice>This link is incomplete. Open the link from your email again, or ask for a new one.</Notice>
        <Link href="/forgot-password" className={cls.btnSecondary}>
          Get a new link
        </Link>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a password" intro="You'll be signed in right after. Other devices are signed out.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <PasswordField
          id="password"
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint="At least 10 characters."
        />
        {failure && (
          <Notice>
            {failure}{" "}
            {failure.includes("expired") && (
              <Link href="/forgot-password" className="underline font-semibold">
                Get a new link
              </Link>
            )}
          </Notice>
        )}
        <button type="submit" className={cls.btnPrimary} disabled={busy}>
          {busy ? "Saving…" : "Save password"}
        </button>
      </form>
    </AuthCard>
  );
}
