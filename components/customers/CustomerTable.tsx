"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { pageCountFor, type TablePageSize } from "@/lib/ui/table-pagination";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  DATA_ROW_ACTIVE,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import type { CustomerRow } from "@/server/customers/customer-service";

type Draft = {
  name: string;
  email: string;
  phone: string;
  notes: string;
};

const emptyDraft = (): Draft => ({
  name: "",
  email: "",
  phone: "",
  notes: "",
});

type Props = {
  initialItems: CustomerRow[];
  total: number;
  page: number;
  pageSize: number;
  statusFilter?: string | undefined;
  q?: string | undefined;
  canWrite: boolean;
};

export function CustomerTable({
  initialItems,
  total,
  page,
  pageSize,
  statusFilter,
  q,
  canWrite,
}: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "create" | "edit">("idle");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [search, setSearch] = useState(q ?? "");
  const [archiveTarget, setArchiveTarget] = useState<CustomerRow | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  function pushFilters(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const next = {
      status: statusFilter,
      q,
      page: String(page),
      pageSize: String(pageSize),
      ...patch,
    };
    for (const [k, v] of Object.entries(next)) {
      if (v) params.set(k, v);
    }
    router.push(`/workspace/customers?${params.toString()}`);
  }

  function closePanel() {
    if (pending) return;
    setMode("idle");
    setEditingId(null);
  }

  function openCreate() {
    setMode("create");
    setEditingId(null);
    setDraft(emptyDraft());
    clearFeedback();
  }

  function openEdit(row: CustomerRow) {
    setMode("edit");
    setEditingId(row.id);
    setDraft({
      name: row.name,
      email: row.email ?? "",
      phone: row.phone ?? "",
      notes: row.notes ?? "",
    });
    clearFeedback();
  }

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          ...(draft.email.trim() ? { email: draft.email.trim() } : {}),
          ...(draft.phone.trim() ? { phone: draft.phone.trim() } : {}),
          ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create customer.");
        return;
      }
      setMessage("Customer created.");
      setMode("idle");
      setDraft(emptyDraft());
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function onSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingId) return;
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch(`/api/customers/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          email: draft.email.trim() === "" ? null : draft.email.trim(),
          phone: draft.phone.trim() === "" ? null : draft.phone.trim(),
          notes: draft.notes.trim() === "" ? null : draft.notes.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update customer.");
        return;
      }
      setMessage("Customer updated.");
      setMode("idle");
      setEditingId(null);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function setStatus(row: CustomerRow, status: "active" | "archived") {
    clearFeedback();
    setConfirmFailure(null);
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/customers/${row.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Could not update customer.";
        if (archiveTarget && status === "archived") setConfirmFailure(msg);
        else setError(msg);
        return;
      }
      setArchiveTarget(null);
      setMessage(
        status === "archived"
          ? `Archived ${row.name}. Hidden from active customer pickers.`
          : `Restored ${row.name}.`,
      );
      router.refresh();
    } catch {
      const msg = "Network error. Try again.";
      if (archiveTarget && status === "archived") setConfirmFailure(msg);
      else setError(msg);
    } finally {
      setBusyId(null);
    }
  }

  const formFields = (
    <>
      <div className="space-y-1.5 sm:col-span-2">
        <label htmlFor="cust-name" className={FIELD_LABEL}>
          Name
        </label>
        <input
          id="cust-name"
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          required
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="cust-email" className={FIELD_LABEL}>
          Email
        </label>
        <input
          id="cust-email"
          type="email"
          value={draft.email}
          onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))}
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="cust-phone" className={FIELD_LABEL}>
          Phone
        </label>
        <input
          id="cust-phone"
          value={draft.phone}
          onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label htmlFor="cust-notes" className={FIELD_LABEL}>
          Notes
        </label>
        <textarea
          id="cust-notes"
          value={draft.notes}
          onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
          disabled={pending}
          rows={3}
          className={FIELD_INPUT}
        />
      </div>
    </>
  );

  const pages = pageCountFor(total, pageSize as TablePageSize);

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Customers"
          description="Buyer records for this store. Optional on sales orders (walk-in allowed)."
          actions={
            canWrite ? (
              <button type="button" className={BTN_PRIMARY} onClick={openCreate}>
                Add customer
              </button>
            ) : undefined
          }
        />
      }
    >
      <div className="space-y-4">
        {message ? <FlashMessage tone="success">{message}</FlashMessage> : null}
        {error && mode === "idle" ? (
          <FlashMessage tone="danger">{error}</FlashMessage>
        ) : null}

        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="cust-status">
              Status
            </label>
            <select
              id="cust-status"
              className={FIELD_INPUT}
              value={statusFilter ?? ""}
              onChange={(e) =>
                pushFilters({
                  status: e.target.value || undefined,
                  page: "1",
                })
              }
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="cust-q">
              Search
            </label>
            <input
              id="cust-q"
              className={FIELD_INPUT}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  pushFilters({ q: search.trim() || undefined, page: "1" });
                }
              }}
              placeholder="Name, email, phone"
            />
          </div>
          <button
            type="button"
            className={BTN_GHOST}
            onClick={() =>
              pushFilters({ q: search.trim() || undefined, page: "1" })
            }
          >
            Apply
          </button>
        </div>

        <div className={DATA_TABLE_WRAP}>
          <table className={DATA_TABLE}>
            <thead>
              <tr>
                <th className={DATA_TH}>Name</th>
                <th className={DATA_TH}>Email</th>
                <th className={DATA_TH}>Phone</th>
                <th className={DATA_TH}>Status</th>
                <th className={`${DATA_TH} text-right`}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {initialItems.map((row) => (
                <tr
                  key={row.id}
                  className={editingId === row.id ? DATA_ROW_ACTIVE : undefined}
                >
                  <td className={DATA_TD}>{row.name}</td>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                    {row.email ?? "—"}
                  </td>
                  <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                    {row.phone ?? "—"}
                  </td>
                  <td className={DATA_TD}>
                    <StatusBadge status={row.status} />
                  </td>
                  <td className={DATA_TD}>
                    {canWrite ? (
                      <RowActionsMenu
                        disabled={busyId !== null}
                        items={[
                          {
                            id: "edit",
                            label: "Edit",
                            onSelect: () => openEdit(row),
                          },
                          row.status === "active"
                            ? {
                                id: "archive",
                                label: "Archive",
                                tone: "danger" as const,
                                onSelect: () => {
                                  setConfirmFailure(null);
                                  setArchiveTarget(row);
                                },
                              }
                            : {
                                id: "restore",
                                label: "Restore",
                                onSelect: () => void setStatus(row, "active"),
                              },
                        ]}
                      />
                    ) : (
                      <span className={DATA_TD_MUTED}>—</span>
                    )}
                  </td>
                </tr>
              ))}
              {initialItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className={DATA_TD}>
                    <EmptyState
                      title="No customers yet"
                      description={
                        canWrite
                          ? "Add a customer to use on sales orders, or leave orders as walk-in."
                          : "No customer records for this store."
                      }
                      action={
                        canWrite ? (
                          <button
                            type="button"
                            className={BTN_PRIMARY}
                            onClick={openCreate}
                          >
                            Add customer
                          </button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <TablePaginationBar
          total={total}
          filteredTotal={total}
          pageIndex={page - 1}
          pageCount={pages}
          pageSize={pageSize as TablePageSize}
          from={total === 0 ? 0 : (page - 1) * pageSize}
          to={Math.min(total, page * pageSize)}
          onPageChange={(p) => pushFilters({ page: String(p + 1) })}
          onPageSizeChange={(s) =>
            pushFilters({ pageSize: String(s), page: "1" })
          }
          noun="customers"
        />
      </div>

      <FormSidePanel
        open={canWrite && mode === "create"}
        title="New customer"
        description="Store-scoped buyer record (not a login)."
        onClose={closePanel}
        closeDisabled={pending}
        footer={
          <>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={closePanel}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="customer-create-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Creating…" : "Create customer"}
            </button>
          </>
        }
      >
        <form
          id="customer-create-form"
          onSubmit={onCreate}
          className="grid gap-3 sm:grid-cols-2"
        >
          {formFields}
          {error && mode === "create" ? (
            <FlashMessage tone="danger" className="sm:col-span-2">
              {error}
            </FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      <FormSidePanel
        open={canWrite && mode === "edit" && Boolean(editingId)}
        title="Edit customer"
        onClose={closePanel}
        closeDisabled={pending}
        footer={
          <>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={closePanel}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="customer-edit-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <form
          id="customer-edit-form"
          onSubmit={onSaveEdit}
          className="grid gap-3 sm:grid-cols-2"
        >
          {formFields}
          {error && mode === "edit" ? (
            <FlashMessage tone="danger" className="sm:col-span-2">
              {error}
            </FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      {archiveTarget ? (
        <ConfirmDialog
          open
          title={`Archive ${archiveTarget.name}?`}
          description="This will hide the customer from active pickers. Existing orders are unchanged. You can restore later."
          confirmLabel="Archive"
          cancelLabel="Back"
          destructive
          pending={busyId === archiveTarget.id}
          failure={confirmFailure}
          onCancel={() => {
            if (busyId) return;
            setArchiveTarget(null);
            setConfirmFailure(null);
          }}
          onConfirm={() => void setStatus(archiveTarget, "archived")}
        />
      ) : null}
    </PageScaffold>
  );
}
