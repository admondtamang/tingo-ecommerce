"use client";

import { useCallback, useEffect, useState } from "react";
import { MailCheck, Trash2, UserPlus } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import type { AdminMember, MemberRole } from "@/lib/types";
import { SelectField, TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useAdmin, useCanManageMembers, useOnUnauthorized, useVendor } from "./admin-shell";

export function MembersView() {
  const vendor = useVendor();
  const { me } = useAdmin();
  const canManage = useCanManageMembers();
  const onUnauthorized = useOnUnauthorized();
  const [rows, setRows] = useState<AdminMember[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await adminApi.members(vendor.id));
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
    }
  }, [vendor.id, onUnauthorized]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    load();
  }, [load]);

  async function change(m: AdminMember, role: MemberRole | null) {
    if (role === null && !window.confirm(`Remove ${m.email} from ${vendor.org_name}?`)) return;
    setBusy(m.user_id);
    setFailure(null);
    setNotice(null);
    try {
      if (role) await adminApi.setMemberRole(vendor.id, m.user_id, role);
      else await adminApi.removeMember(vendor.id, m.user_id);
      await load();
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <AdminHeader title="Members" />
      <div className="p-4 md:p-8 flex flex-col gap-6 max-w-[960px]">
        {canManage && (
          <AddMember
            vendorId={vendor.id}
            onAdded={async (m) => {
              setNotice(`Invitation sent to ${m.email}.`);
              await load();
            }}
          />
        )}
        {notice && <Notice tone="info">{notice}</Notice>}
        {failure && <Notice>{failure}</Notice>}
        <div className={`${cls.card} overflow-hidden`}>
          <ul className="divide-y divide-outline-variant">
            {rows === null && !failure && <li className="h-20 bg-surface-container animate-pulse" />}
            {rows?.length === 0 && <li className="px-6 py-8 text-center font-body text-body-md text-on-surface-variant">No members yet. Add the first owner above.</li>}
            {rows?.map((m) => (
              <li key={m.user_id} className="flex flex-wrap items-center gap-3 px-4 md:px-6 py-3">
                <div className="flex-1 min-w-[200px]">
                  <p className="font-body text-label-lg font-semibold">
                    {m.name || m.email}
                    {m.user_id === me.id && <span className="ml-2 font-normal text-on-surface-variant">(you)</span>}
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {m.email}
                    {!m.has_password && (
                      <span className="ml-2 inline-flex items-center gap-1 text-primary">
                        <MailCheck className="size-3.5" aria-hidden="true" />
                        Invitation pending
                      </span>
                    )}
                  </p>
                </div>
                {canManage ? (
                  <>
                    <label className="sr-only" htmlFor={`role-${m.user_id}`}>
                      Role of {m.email}
                    </label>
                    <select
                      id={`role-${m.user_id}`}
                      value={m.role}
                      disabled={busy !== null}
                      onChange={(e) => change(m, e.target.value as MemberRole)}
                      className="h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md"
                    >
                      <option value="owner">Owner</option>
                      <option value="staff">Staff</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => change(m, null)}
                      disabled={busy !== null}
                      aria-label={`Remove ${m.email}`}
                      className="size-10 grid place-items-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container disabled:opacity-40"
                    >
                      <Trash2 className="size-[18px]" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <span className="rounded-full border border-outline-variant px-2.5 py-0.5 font-body text-label-sm capitalize">{m.role}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <p className="font-body text-body-sm text-on-surface-variant">
          Owners manage members; staff handle orders and products. An organization always keeps at least one owner.
        </p>
      </div>
    </>
  );
}

function AddMember({ vendorId, onAdded }: { vendorId: string; onAdded: (m: AdminMember) => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<MemberRole>("staff");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      const m = await adminApi.addMember(vendorId, { email: email.trim(), name: name.trim(), role });
      setEmail("");
      setName("");
      await onAdded(m);
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <h2 className="text-title-lg font-semibold">Add a member</h2>
      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr_140px]">
        <TextField id="m-email" label="Email" type="email" value={email} onChange={setEmail} error={errors.email} />
        <TextField id="m-name" label="Name" optional value={name} onChange={setName} error={errors.name} />
        <SelectField id="m-role" label="Role" value={role} onChange={(v) => setRole(v as MemberRole)} error={errors.role}>
          <option value="staff">Staff</option>
          <option value="owner">Owner</option>
        </SelectField>
      </div>
      {failure && <Notice>{failure}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={cls.btnPrimary.replace("h-12", "h-10")} disabled={busy}>
          <UserPlus className="size-[18px]" aria-hidden="true" />
          {busy ? "Adding…" : "Add and send invitation"}
        </button>
        <span className="font-body text-body-sm text-on-surface-variant">They get an email with a link to set their password.</span>
      </div>
    </form>
  );
}
