"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import { TablePaginationBar } from "@/components/shared/TablePaginationBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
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
import {
  slicePage,
  type TablePageSize,
} from "@/lib/ui/table-pagination";

type Category = {
  id: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  status: string;
  sortOrder: number;
  productCount: number;
};

type CategoryTableProps = {
  storeId: string;
  initialCategories: Category[];
  canWrite: boolean;
};

export function CategoryTable({
  storeId,
  initialCategories,
  canWrite,
}: CategoryTableProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "create" | "edit" | "move">(
    "idle",
  );
  const [targetId, setTargetId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState<TablePageSize>(25);
  const [pageIndex, setPageIndex] = useState(0);
  const [archiveTarget, setArchiveTarget] = useState<Category | null>(null);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);

  const activeParents = initialCategories.filter((c) => c.status === "active");

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return initialCategories;
    return initialCategories.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.parentName?.toLowerCase().includes(q) ?? false),
    );
  }, [initialCategories, query]);

  const { pageItems, pageCount, safePage, from, to } = slicePage(
    filteredCategories,
    pageIndex,
    pageSize,
  );

  useEffect(() => {
    if (pageIndex !== safePage) setPageIndex(safePage);
  }, [pageIndex, safePage]);

  function clearFeedback() {
    setError(null);
    setMessage(null);
  }

  function closePanel() {
    if (pending) return;
    setMode("idle");
    setTargetId(null);
  }

  function openCreate() {
    setMode("create");
    setTargetId(null);
    setName("");
    setParentId("");
    setSortOrder("0");
    clearFeedback();
  }

  function openEdit(c: Category) {
    setMode("edit");
    setTargetId(c.id);
    setName(c.name);
    setSortOrder(String(c.sortOrder));
    clearFeedback();
  }

  function openMove(c: Category) {
    setMode("move");
    setTargetId(c.id);
    setParentId(c.parentId ?? "");
    clearFeedback();
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch("/api/catalogue/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          name,
          parentId: parentId || null,
          sortOrder: Number(sortOrder) || 0,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create category.");
        return;
      }
      setMessage("Category created.");
      setMode("idle");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function onSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!targetId) return;
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch(`/api/catalogue/categories/${targetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          name,
          sortOrder: Number(sortOrder) || 0,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not update category.");
        return;
      }
      setMessage("Category updated.");
      setMode("idle");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function onMove(e: FormEvent) {
    e.preventDefault();
    if (!targetId) return;
    clearFeedback();
    setPending(true);
    try {
      const res = await fetch(`/api/catalogue/categories/${targetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          action: "move",
          parentId: parentId || null,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not move category.");
        return;
      }
      setMessage("Category moved.");
      setMode("idle");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setPending(false);
    }
  }

  async function onArchive(
    c: Category,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    clearFeedback();
    setConfirmFailure(null);
    setBusyId(c.id);
    try {
      const res = await fetch(`/api/catalogue/categories/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId, action: "archive" }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Could not archive category.";
        setError(msg);
        return { ok: false, error: msg };
      }
      setMessage(`Archived ${c.name}.`);
      router.refresh();
      return { ok: true };
    } catch {
      const msg = "Network error.";
      setError(msg);
      return { ok: false, error: msg };
    } finally {
      setBusyId(null);
    }
  }

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Categories"
          description="Hierarchy-ready catalogue categories. Archive instead of delete so product links stay valid."
          actions={
            canWrite ? (
              <button type="button" className={BTN_PRIMARY} onClick={openCreate}>
                Add category
              </button>
            ) : undefined
          }
        />
      }
    >
      <div className="mb-4 border-y border-border bg-surface/30 px-3 py-3 sm:max-w-md">
        <label className={FIELD_LABEL} htmlFor="category-search">
          Search categories
        </label>
        <input
          id="category-search"
          className={`${FIELD_INPUT} mt-1.5`}
          value={query}
          placeholder="Name or parent…"
          onChange={(e) => {
            setQuery(e.target.value);
            setPageIndex(0);
          }}
        />
      </div>

      <div className={`${DATA_TABLE_WRAP} rounded-sm border border-border`}>
        <table className={DATA_TABLE}>
          <thead>
            <tr>
              <th className={DATA_TH}>Name</th>
              <th className={DATA_TH}>Parent</th>
              <th className={DATA_TH}>Status</th>
              <th className={DATA_TH}>Order</th>
              <th className={DATA_TH}>Products</th>
              <th className={`${DATA_TH} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((c) => (
              <tr
                key={c.id}
                className={targetId === c.id ? DATA_ROW_ACTIVE : undefined}
              >
                <td className={DATA_TD}>{c.name}</td>
                <td className={`${DATA_TD} ${DATA_TD_MUTED}`}>
                  {c.parentName ?? "—"}
                </td>
                <td className={DATA_TD}><StatusBadge status={c.status} /></td>
                <td className={`${DATA_TD} tabular-nums`}>{c.sortOrder}</td>
                <td className={`${DATA_TD} tabular-nums`}>{c.productCount}</td>
                <td className={DATA_TD}>
                  {canWrite && c.status === "active" ? (
                    <div className={DATA_ROW_ACTIONS}>
                      <button
                        type="button"
                        className={BTN_GHOST}
                        disabled={busyId !== null}
                        onClick={() => openEdit(c)}
                      >
                        {mode === "edit" && targetId === c.id
                          ? "Editing…"
                          : "Edit"}
                      </button>
                      <button
                        type="button"
                        className={BTN_GHOST}
                        disabled={busyId !== null}
                        onClick={() => openMove(c)}
                      >
                        {mode === "move" && targetId === c.id
                          ? "Moving…"
                          : "Move"}
                      </button>
                      <button
                        type="button"
                        className={BTN_DANGER}
                        disabled={busyId !== null}
                        onClick={() => setArchiveTarget(c)}
                      >
                        {busyId === c.id ? "…" : "Archive"}
                      </button>
                    </div>
                  ) : (
                    <span className={`${DATA_TD_MUTED} block text-right`}>—</span>
                  )}
                </td>
              </tr>
            ))}
            {pageItems.length === 0 ? (
              <tr>
                <td colSpan={6} className={DATA_TD}>
                  {initialCategories.length === 0 ? (
                    <EmptyState title="No categories yet." />
                  ) : (
                    <EmptyState title="No categories match this search." />
                  )}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <TablePaginationBar
        total={initialCategories.length}
        filteredTotal={filteredCategories.length}
        pageIndex={safePage}
        pageCount={pageCount}
        pageSize={pageSize}
        from={from}
        to={to}
        noun="categories"
        onPageChange={setPageIndex}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPageIndex(0);
        }}
      />

      <FormSidePanel
        open={canWrite && mode === "create"}
        title="New category"
        description="Categories are global. Archive instead of delete so product links stay valid."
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
              form="category-create-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Creating…" : "Create category"}
            </button>
          </>
        }
      >
        <form
          id="category-create-form"
          onSubmit={onCreate}
          className="grid gap-3 sm:grid-cols-2"
        >
          <div className="space-y-1.5 sm:col-span-2">
            <label className={FIELD_LABEL} htmlFor="cat-name">
              Name
            </label>
            <input
              id="cat-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <label className={FIELD_LABEL} htmlFor="cat-parent">
              Parent (optional)
            </label>
            <select
              id="cat-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            >
              <option value="">— Root —</option>
              {activeParents.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className={FIELD_LABEL} htmlFor="cat-order">
              Sort order
            </label>
            <input
              id="cat-order"
              type="number"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            />
          </div>
          {error && mode === "create" ? (
            <FlashMessage tone="danger" className="sm:col-span-2">
              {error}
            </FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      <FormSidePanel
        open={canWrite && mode === "edit" && Boolean(targetId)}
        title="Edit category"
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
              form="category-edit-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Saving…" : "Save"}
            </button>
          </>
        }
      >
        <form
          id="category-edit-form"
          onSubmit={onSaveEdit}
          className="grid gap-3 sm:grid-cols-2"
        >
          <div className="space-y-1.5">
            <label className={FIELD_LABEL} htmlFor="edit-name">
              Name
            </label>
            <input
              id="edit-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            />
          </div>
          <div className="space-y-1.5">
            <label className={FIELD_LABEL} htmlFor="edit-order">
              Sort order
            </label>
            <input
              id="edit-order"
              type="number"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            />
          </div>
          {error && mode === "edit" ? (
            <FlashMessage tone="danger" className="sm:col-span-2">
              {error}
            </FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      <FormSidePanel
        open={canWrite && mode === "move" && Boolean(targetId)}
        title="Move category"
        description="Choose a new parent, or root."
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
              form="category-move-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Moving…" : "Move"}
            </button>
          </>
        }
      >
        <form id="category-move-form" onSubmit={onMove} className="space-y-3">
          <div className="space-y-1.5">
            <label className={FIELD_LABEL} htmlFor="move-parent">
              New parent
            </label>
            <select
              id="move-parent"
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className={FIELD_INPUT}
              disabled={pending}
            >
              <option value="">— Root —</option>
              {activeParents
                .filter((p) => p.id !== targetId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          {error && mode === "move" ? (
            <FlashMessage tone="danger">{error}</FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      {error && mode === "idle" ? (
        <FlashMessage tone="danger" className="mt-3">
          {error}
        </FlashMessage>
      ) : null}
      {message ? (
        <FlashMessage tone="success" className="mt-3">
          {message}
        </FlashMessage>
      ) : null}

      {archiveTarget ? (
        <ConfirmDialog
          open
          title={`Archive ${archiveTarget.name}?`}
          description="This will archive the category. Products keep their links; the category is hidden from active pickers."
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
          onConfirm={() => {
            void onArchive(archiveTarget).then((result) => {
              if (result.ok) {
                setArchiveTarget(null);
                setConfirmFailure(null);
                return;
              }
              setConfirmFailure(result.error);
            });
          }}
        />
      ) : null}
    </PageScaffold>
  );
}