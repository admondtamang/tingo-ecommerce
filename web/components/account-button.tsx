"use client";

import { useAccount } from "./account-provider";
import { ButtonLink } from "./ds/button";
import { Login, User } from "./ds/icons";

export function AccountButton() {
  const { account } = useAccount();
  if (account === undefined) return <span className="inline-block h-8 w-24" aria-hidden="true" />;
  return account ? (
    <ButtonLink href="/account" variant="tertiary" size="sm" icon={User} aria-label={`Your account (${account.email})`}>
      <span className="max-sm:hidden">Account</span>
    </ButtonLink>
  ) : (
    <ButtonLink href="/account/login" variant="tertiary" size="sm" icon={Login}>
      <span className="max-sm:sr-only">Sign in</span>
    </ButtonLink>
  );
}
