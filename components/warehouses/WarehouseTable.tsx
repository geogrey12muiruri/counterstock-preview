"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  WAREHOUSE_TYPES,
  warehouseTypeLabel,
} from "@/lib/validations/warehouse";
import {
  BTN_DANGER,
  BTN_GHOST,
  BTN_PRIMARY,
  DATA_ROW_ACTIONS,
  DATA_ROW_ACTIVE,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_MUTED,
  DATA_TH,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type Warehouse = {
  id: string;
  name: string;
  code: string | null;
  type: string;
  address: string | null;
  status: string;
};

type WarehouseTableProps = {
  storeId: string;
  initialWarehouses: Warehouse[];
  canWrite: boolean;
};

type Draft = {
  name: string;
  code: string;
  type: (typeof WAREHOUSE_TYPES)[number];
  address: string;
};

const emptyDraft = (): Draft => ({
  name: "",
  code: "",
  type: "satellite",
  address: "",
});

function draftFromWarehouse(wh: Warehouse): Draft {
  return {
    name: wh.name,
    code: wh.code ?? "",
    type: (WAREHOUSE_TYPES.includes(wh.type as Draft["type"])
      ? wh.type
      : "other") as Draft["type"],
    address: wh.address ?? "",
  };
}

export function WarehouseTable({
  storeId,
  initialWarehouses,
  canWrite,
}: WarehouseTableProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "create" | "edit">("idle");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Warehouse | null>(
    null,
  );
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  function clearFeedback() {
    setError(null);
    setMessage(null);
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

  function openEdit(wh: Warehouse) {
    setMode("edit");
    setEditingId(wh.id);
    setDraft(draftFromWarehouse(wh));
    clearFeedback();
  }

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch(`/api/stores/${storeId}/warehouses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          type: draft.type,
          ...(draft.code.trim() ? { code: draft.code.trim() } : {}),
          ...(draft.address.trim() ? { address: draft.address.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create warehouse.");
        return;
      }
      setMessage("Warehouse created.");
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
      const res = await fetch(`/api/warehouses/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draft.name.trim(),
          code: draft.code.trim() === "" ? null : draft.code.trim(),
          type: draft.type,
          address: draft.address.trim() === "" ? null : draft.address.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update warehouse.");
        return;
      }
      setMessage("Warehouse updated.");
      setMode("idle");
      setEditingId(null);
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function toggleStatus(wh: Warehouse) {
    clearFeedback();
    setConfirmFailure(null);
    setBusyId(wh.id);
    const next = wh.status === "active" ? "inactive" : "active";
    try {
      const res = await fetch(`/api/warehouses/${wh.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Could not update warehouse.";
        if (deactivateTarget && next === "inactive") setConfirmFailure(msg);
        else setError(msg);
        return;
      }
      setDeactivateTarget(null);
      setMessage(`Marked ${wh.name} as ${next}.`);
      router.refresh();
    } catch {
      const msg = "Network error. Try again.";
      if (deactivateTarget && wh.status === "active") setConfirmFailure(msg);
      else setError(msg);
    } finally {
      setBusyId(null);
    }
  }

  const formFields = (
    <>
      <div className="space-y-1.5 sm:col-span-2">
        <label htmlFor="wh-name" className={FIELD_LABEL}>
          Name
        </label>
        <input
          id="wh-name"
          required
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          placeholder="e.g. Westlands satellite"
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="wh-code" className={FIELD_LABEL}>
          Code (optional — blank clears)
        </label>
        <input
          id="wh-code"
          value={draft.code}
          onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
          placeholder="WH-02"
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="wh-type" className={FIELD_LABEL}>
          Type
        </label>
        <select
          id="wh-type"
          value={draft.type}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              type: e.target.value as Draft["type"],
            }))
          }
          disabled={pending}
          className={FIELD_INPUT}
        >
          {WAREHOUSE_TYPES.map((t) => (
            <option key={t} value={t}>
              {warehouseTypeLabel(t)}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label htmlFor="wh-address" className={FIELD_LABEL}>
          Address (optional — blank clears)
        </label>
        <input
          id="wh-address"
          value={draft.address}
          onChange={(e) =>
            setDraft((d) => ({ ...d, address: e.target.value }))
          }
          placeholder="Street, city"
          disabled={pending}
          className={FIELD_INPUT}
        />
      </div>
    </>
  );

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Warehouses"
          description="Physical locations under this store. Keep at least one. Use Edit to fix typos in name, code, type, or address."
          actions={
            canWrite ? (
              <button type="button" className={BTN_PRIMARY} onClick={openCreate}>
                Add warehouse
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

        <div className={DATA_TABLE_WRAP}>
        <table className={DATA_TABLE}>
          <thead>
            <tr>
              <th className={DATA_TH}>Name</th>
              <th className={DATA_TH}>Code</th>
              <th className={DATA_TH}>Type</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH}>Address</th>
              <th className={`${DATA_TH} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {initialWarehouses.map((wh) => (
              <tr
                key={wh.id}
                className={editingId === wh.id ? DATA_ROW_ACTIVE : undefined}
              >
                <td className={DATA_TD}>{wh.name}</td>
                <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                  {wh.code ?? "—"}
                </td>
                <td className={DATA_TD}>{warehouseTypeLabel(wh.type)}</td>
                <td className={DATA_TD}>
                  <StatusBadge status={wh.status} />
                </td>
                <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                  {wh.address ?? "—"}
                </td>
                <td className={DATA_TD}>
                  {canWrite ? (
                    <div className={DATA_ROW_ACTIONS}>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => openEdit(wh)}
                        className={BTN_GHOST}
                      >
                        {editingId === wh.id ? "Editing…" : "Edit"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          if (wh.status === "active") {
                            setConfirmFailure(null);
                            setDeactivateTarget(wh);
                          } else {
                            void toggleStatus(wh);
                          }
                        }}
                        className={
                          wh.status === "active" ? BTN_DANGER : BTN_GHOST
                        }
                      >
                        {busyId === wh.id
                          ? "…"
                          : wh.status === "active"
                            ? "Deactivate"
                            : "Activate"}
                      </button>
                    </div>
                  ) : (
                    <span className={DATA_TD_MUTED}>—</span>
                  )}
                </td>
              </tr>
            ))}
            {initialWarehouses.length === 0 ? (
              <tr>
                <td colSpan={6} className={DATA_TD}>
                  <EmptyState
                    title="No warehouses yet"
                    description={
                      canWrite
                        ? "Add a warehouse for stock operations at this store."
                        : "No warehouse locations for this store."
                    }
                    action={
                      canWrite ? (
                        <button
                          type="button"
                          className={BTN_PRIMARY}
                          onClick={openCreate}
                        >
                          Add warehouse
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
      </div>

      <FormSidePanel
        open={canWrite && mode === "create"}
        title="New warehouse"
        description="Physical location under this store."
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
              form="warehouse-create-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Creating…" : "Create warehouse"}
            </button>
          </>
        }
      >
        <form
          id="warehouse-create-form"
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
        title="Edit warehouse"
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
              form="warehouse-edit-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        <form
          id="warehouse-edit-form"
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

      {deactivateTarget ? (
        <ConfirmDialog
          open
          title={`Deactivate ${deactivateTarget.name}?`}
          description="Inactive warehouses cannot receive new stock operations. Deactivation is blocked while this warehouse still has open sales orders, reservations, transfers, or purchase orders."
          confirmLabel="Deactivate"
          cancelLabel="Back"
          destructive
          pending={busyId === deactivateTarget.id}
          failure={confirmFailure}
          onCancel={() => {
            if (busyId) return;
            setDeactivateTarget(null);
            setConfirmFailure(null);
          }}
          onConfirm={() => void toggleStatus(deactivateTarget)}
        />
      ) : null}
    </PageScaffold>
  );
}