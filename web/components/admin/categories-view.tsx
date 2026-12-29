"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { DataTable } from "@/components/ds/data-table";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { Add, Edit2, Trash } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SelectField } from "@/components/ds/select";
import { SidePanel } from "@/components/ds/side-panel";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminCategory, AdminCategoryInput } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, usePagedRows, useSave } from "./common";
import { adminKeys } from "./query-keys";

/** What is in the panel. Without a `row` it adds a category. */
type Draft = { row?: AdminCategory; c: AdminCategoryInput; position: string; dirty?: boolean };

const blankDraft = (position: number): Draft => ({ c: { name: "", slug: "", parent_id: null, position: 0 }, position: String(position) });

const TOP = "top"; // Select has no "" option: that is its "nothing chosen"

const col = createColumnHelper<AdminCategory>();
const dataColumns = [
  col.accessor("name", {
    header: "Category",
    cell: (c) =>
      c.row.original.parent_id ? (
        <span className="pl-6">
          <span className="mr-1 text-muted" aria-hidden="true">
            ↳
          </span>
          {c.getValue()}
        </span>
      ) : (
        <span className="font-semibold text-heading">{c.getValue()}</span>
      ),
  }),
  col.accessor("slug", { header: "Slug", meta: { className: "font-mono" } }),
  col.accessor("product_count", { header: "Products", meta: { align: "right", className: "tabular-nums" } }),
  col.accessor("position", { header: "Position", meta: { align: "right", className: "tabular-nums" } }),
];

export function CategoriesView() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: adminKeys.platform("categories"), queryFn: adminApi.platform.categories });
  // Category names and counts also show in product filters and forms.
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: adminKeys.all }), [qc]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => blankDraft(1)); // stays while the panel slides out
  const [failure, setFailure] = useState<string | null>(null);
  const [ask, question] = useConfirm();
  const save = useSave();
  const { reset } = save;

  const show = useCallback(
    (d: Draft) => {
      reset();
      setDraft(d);
      setOpen(true);
    },
    [reset],
  );

  const remove = useCallback(
    async (c: AdminCategory) => {
      if (!(await ask({ title: `Delete category ${c.name}?`, text: "Only an empty category can be deleted, and it can't be undone.", action: "Delete category", destructive: true }))) return;
      setFailure(null);
      try {
        await adminApi.platform.deleteCategory(c.id);
        await reload();
      } catch (err) {
        setFailure(errorMessage(err));
      }
    },
    [ask, reload],
  );

  // Kept between renders: rebuilt cells would drop the button the focus goes back to when the panel closes.
  const columns = useMemo(
    () => [
      ...dataColumns,
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: c } }) => (
          <span className="inline-flex gap-1">
            <IconButton
              label={`Edit ${c.name}`}
              icon={Edit2}
              onClick={() => show({ row: c, c: { name: c.name, slug: c.slug, parent_id: c.parent_id, position: c.position }, position: String(c.position) })}
            />
            <IconButton label={`Delete ${c.name}`} icon={Trash} danger onClick={() => remove(c)} />
          </span>
        ),
        meta: { pin: "right", className: "w-px" },
      }),
    ],
    [show, remove],
  );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { row, c, position } = draft;
    if (!/^\d+$/.test(position.trim())) {
      save.setErrors({ position: "Enter a whole number." });
      return focusInvalid(form);
    }
    const input = { ...c, name: c.name.trim(), slug: c.slug?.trim(), position: Number(position) };
    if (!(await save.run(() => (row ? adminApi.platform.updateCategory(row.id, input) : adminApi.platform.createCategory(input))))) return focusInvalid(form);
    setOpen(false);
    await reload();
  }

  const rows = query.data ?? [];
  const tops = rows.filter((c) => !c.parent_id);
  const ordered = tops.flatMap((t) => [t, ...rows.filter((c) => c.parent_id === t.id)]);
  const { items, bar } = usePagedRows(query.data && ordered);
  const set = <K extends keyof AdminCategoryInput>(k: K) => (v: AdminCategoryInput[K]) => setDraft((d) => ({ ...d, c: { ...d.c, [k]: v }, dirty: true }));
  const { row, c } = draft;

  return (
    <>
      <AdminHeader title="Categories">
        <Button icon={Add} onClick={() => show(blankDraft(rows.length + 1))}>New category</Button>
      </AdminHeader>
      <AdminPage>
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Card compact className="flex flex-col gap-3">
          <DataTable
            columns={columns}
            data={items}
            loading={query.isFetching}
            empty="No categories yet."
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(x) => x.id}
            caption="Categories"
          />
          {bar}
        </Card>
      </AdminPage>

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title={row ? `Edit ${row.name}` : "New category"}
        formId="category-form"
        saveLabel={row ? "Save category" : "Create category"}
        pending={save.busy}
        dirty={draft.dirty}
      >
        <form id="category-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          <TextField id="cat-name" label="Name" value={c.name} onChange={set("name")} error={save.errors.name} />
          <TextField id="cat-slug" label="URL slug" optional value={c.slug ?? ""} onChange={set("slug")} error={save.errors.slug} hint="Made from the name when empty." />
          <SelectField
            id="cat-parent"
            label="Parent"
            value={c.parent_id ?? TOP}
            onChange={(id) => set("parent_id")(id === TOP ? null : id)}
            error={save.errors.parent_id}
            options={[{ value: TOP, label: "None (top level)" }, ...tops.filter((t) => t.id !== row?.id).map((t) => ({ value: t.id, label: t.name }))]}
          />
          <TextField
            id="cat-pos"
            label="Position"
            inputMode="numeric"
            value={draft.position}
            onChange={(position) => setDraft((d) => ({ ...d, position, dirty: true }))}
            error={save.errors.position}
            hint="Lower comes first."
          />
        </form>
      </SidePanel>
      {question}
    </>
  );
}
