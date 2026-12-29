"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { authApi } from "@/lib/api";
import { apiFailure, type FieldErrors } from "@/lib/form";
import { hardNavigate, safeNext } from "../account-provider";
import { Button, ButtonLink } from "../ds/button";
import { Card } from "../ds/card";
import { PasswordField, TextField } from "../ds/field";
import { InlineAlert } from "../ds/inline-alert";

function AuthCard({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Card className="mx-auto flex w-full max-w-[440px] flex-col gap-5 font-sans text-body-1 text-body">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-h4 text-heading">{title}</h1>
        {intro && <p className="text-muted">{intro}</p>}
      </div>
      {children}
    </Card>
  );
}

const linkCls = "rounded-xs text-link underline-offset-5 hover:underline focus-ring";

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
        <Link href="/forgot-password" className={`${linkCls} self-start`}>
          Forgot password?
        </Link>
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Button type="submit" size="lg" pending={busy}>
          Sign in
        </Button>
      </form>
      <p>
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
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Button type="submit" size="lg" pending={busy}>
          Create account
        </Button>
      </form>
      <p>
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
        <InlineAlert live>
          If an account exists for <strong>{email.trim()}</strong>, we sent a link to choose a new password. It works once and expires in 1 hour.
        </InlineAlert>
        <ButtonLink href="/account/login" variant="secondary">
          Back to sign in
        </ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Forgot your password?" intro="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextField id="email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} />
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Button type="submit" size="lg" pending={busy}>
          Send link
        </Button>
      </form>
      <Link href="/account/login" className={`${linkCls} self-start`}>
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
        <InlineAlert tone="error">This link is incomplete. Open the link from your email again, or ask for a new one.</InlineAlert>
        <ButtonLink href="/forgot-password" variant="secondary">
          Get a new link
        </ButtonLink>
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
          <InlineAlert tone="error" live>
            {failure}{" "}
            {failure.includes("expired") && (
              <Link href="/forgot-password" className="rounded-xs font-semibold text-heading underline underline-offset-4 focus-ring">
                Get a new link
              </Link>
            )}
          </InlineAlert>
        )}
        <Button type="submit" size="lg" pending={busy}>
          Save password
        </Button>
      </form>
    </AuthCard>
  );
}
