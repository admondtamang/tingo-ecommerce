"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ds/badge";
import { Button, IconButton } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { DataTable } from "@/components/ds/data-table";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { Trash, UserAdd } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { Select, SelectField } from "@/components/ds/select";
import { SidePanel } from "@/components/ds/side-panel";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminMember, MemberRole } from "@/lib/types";
import { AdminHeader, useAdmin, useCanManageMembers, useVendor, useVendorLinks } from "./admin-shell";
import { AdminPage, usePagedRows, useSave } from "./common";
import { adminKeys } from "./query-keys";

const roles: { value: MemberRole; label: string }[] = [
  { value: "owner", label: "Owner" },
  { value: "staff", label: "Staff" },
];
const blank = { email: "", name: "", role: "staff" as MemberRole };
const col = createColumnHelper<AdminMember>();

export function MembersView() {
  const vendor = useVendor();
  const { orgs } = useVendorLinks();
  const { me } = useAdmin();
  const canManage = useCanManageMembers();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: adminKeys.vendorList(vendor.id, "members"), queryFn: () => adminApi.members(vendor.id) });
  const { items, bar } = usePagedRows(query.data);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(blank); // stays while the panel slides out
  const save = useSave();
  const [ask, question] = useConfirm();
  // Members also show in the platform's member and organization lists.
  const load = useCallback(() => qc.invalidateQueries({ queryKey: adminKeys.all }), [qc]);

  /** Gives a member another role, or removes them when it is null. */
  const change = useCallback(
    async (m: AdminMember, role: MemberRole | null) => {
      const text = <span className="wrap-anywhere">{m.email} can no longer open the shops of {vendor.org_name}. You can add them again later.</span>;
      if (!role && !(await ask({ title: "Remove this member?", text, action: "Remove member", destructive: true }))) return;
      setBusy(true);
      setFailure(null);
      setNotice(null);
      try {
        if (role) await adminApi.setMemberRole(vendor.id, m.user_id, role);
        else await adminApi.removeMember(vendor.id, m.user_id);
        await load();
      } catch (err) {
        setFailure(errorMessage(err));
      } finally {
        setBusy(false);
      }
    },
    [ask, load, vendor.id, vendor.org_name],
  );

  // Kept between renders: rebuilt cells would drop the button the focus goes back to when the question closes.
  const columns = useMemo(
    () => [
      col.accessor("email", {
        header: "Member",
        cell: ({ row: { original: m } }) => (
          <>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-heading">{m.name || m.email}</span>
              {m.user_id === me.id && <span className="text-muted">(you)</span>}
              {!m.has_password && <Badge>Invitation pending</Badge>}
            </span>
            <span className="block text-muted">{m.email}</span>
          </>
        ),
        meta: { className: "min-w-36 whitespace-normal wrap-anywhere" },
      }),
      col.accessor("role", {
        header: "Role",
        cell: ({ row: { original: m } }) =>
          canManage ? (
            <Select aria-label={`Role of ${m.email}`} value={m.role} onChange={(role) => change(m, role)} options={roles} disabled={busy} className="w-28" />
          ) : (
            <Badge variant="outline">{m.role === "owner" ? "Owner" : "Staff"}</Badge>
          ),
      }),
      ...(canManage
        ? [
            col.display({
              id: "actions",
              header: () => <span className="sr-only">Actions</span>,
              cell: ({ row: { original: m } }) => <IconButton label={`Remove ${m.email}`} icon={Trash} danger onClick={() => change(m, null)} disabled={busy} />,
              meta: { pin: "right" },
            }),
          ]
        : []),
    ],
    [busy, canManage, change, me.id],
  );

  function add() {
    save.reset();
    setDraft(blank);
    setAdding(true);
  }
  const set = (patch: Partial<typeof blank>) => setDraft((d) => ({ ...d, ...patch }));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const added = await save.run(async () => {
      const m = await adminApi.addMember(vendor.id, { ...draft, email: draft.email.trim(), name: draft.name.trim() });
      setNotice(`Invitation sent to ${m.email}.`);
    });
    if (!added) return focusInvalid(form);
    setAdding(false);
    setFailure(null);
    await load();
  }

  return (
    <>
      <AdminHeader title="Members" crumbs={orgs ? [{ href: orgs, label: "Organizations" }] : undefined}>
        {canManage && <Button icon={UserAdd} onClick={add}>Add member</Button>}
      </AdminHeader>
      <AdminPage>
        {notice && <InlineAlert tone="success" live>{notice}</InlineAlert>}
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Card compact className="flex flex-col gap-3">
          <DataTable
            columns={columns}
            data={items}
            loading={query.isFetching}
            empty={`No members yet.${canManage ? " Add the first owner." : ""}`}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(m) => m.user_id}
            minWidth={300}
            caption="Members"
          />
          {bar}
        </Card>
        <p className="text-muted">Owners manage members; staff handle orders and products. An organization always keeps at least one owner.</p>
      </AdminPage>

      <SidePanel
        open={adding}
        onClose={() => setAdding(false)}
        title="Add member"
        formId="member-form"
        saveLabel="Send invitation"
        pending={save.busy}
        dirty={!!(draft.email || draft.name)}
      >
        <form id="member-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          <TextField id="m-email" label="Email" type="email" value={draft.email} onChange={(email) => set({ email })} error={save.errors.email} />
          <TextField id="m-name" label="Name" optional value={draft.name} onChange={(name) => set({ name })} error={save.errors.name} />
          <SelectField id="m-role" label="Role" value={draft.role} onChange={(role) => set({ role })} options={roles} error={save.errors.role} />
          <p className="text-muted">They get an email with a link to set their password.</p>
        </form>
      </SidePanel>
      {question}
    </>
  );
}
