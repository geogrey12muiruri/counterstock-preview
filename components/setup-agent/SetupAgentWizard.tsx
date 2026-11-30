"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { FlashMessage } from "@/components/shared/FlashMessage";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type StoreReq = { key: string; name: string; code?: string };
type AssignReq = {
  email: string;
  memberRole: "owner" | "operator";
  storeKey?: string;
  existingStoreId?: string;
};
type PriceReq = { storeId: string; skuCode: string; unitPrice: number };
type OpeningReq = {
  storeId: string;
  warehouseId?: string;
  skuCode: string;
  quantity: number;
  notes?: string;
};

type ProposalSnapshot = {
  organizationName: string;
  workflowStage?: string;
  billing: {
    effectivePlan: string;
    maxStores: number | null;
    maxSeats: number | null;
    storeCount: number;
    seatCount: number;
  };
  actions: Array<{
    key: string;
    type: string;
    input: Record<string, unknown>;
  }>;
  blocked: Array<{ code: string; message: string; relatedKey?: string }>;
  warnings: string[];
};

type SessionPayload = {
  session: {
    id: string;
    status: string;
    organizationId: string;
    workflowStage: string;
  };
  requirements: {
    businessNameConfirm?: string;
    notes?: string;
    stores: StoreReq[];
    assignments: AssignReq[];
    catalogue?: {
      storeId: string;
      csvText: string;
      activate: boolean;
      enableForStore: boolean;
      createMissingCategories: boolean;
    };
    prices?: PriceReq[];
    openingStock?: OpeningReq[];
  } | null;
  proposal: {
    id: string;
    version: number;
    status: string;
    workflowStage?: string;
    snapshot: ProposalSnapshot;
    approvedAt: string | null;
  } | null;
  actions: Array<{
    id: string;
    actionKey: string;
    actionType: string;
    status: string;
    errorMessage: string | null;
    attemptCount: number;
  }>;
  configurationComplete: boolean;
  operationallyReady: boolean;
  created?: boolean;
};

type ExistingStore = { id: string; name: string };

const STATUS_LABEL: Record<string, string> = {
  COLLECTING_REQUIREMENTS: "Collecting requirements",
  VALIDATING: "Validating",
  PROPOSAL_READY: "Proposal ready",
  AWAITING_APPROVAL: "Awaiting approval",
  EXECUTING: "Executing",
  PARTIALLY_COMPLETED: "Partially completed",
  COMPLETED: "Configuration complete",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

const STAGE_LABEL: Record<string, string> = {
  org_structure: "1. Stores & team",
  catalogue: "2. Product catalogue",
  pricing: "3. Store prices",
  opening_stock: "4. Opening stock",
  completed: "Done",
};

function emptyStore(i: number): StoreReq {
  return { key: `store_${i + 1}`, name: "", code: "" };
}

export function SetupAgentWizard({
  organizationName,
  existingStores,
}: {
  organizationName: string;
  existingStores: ExistingStore[];
}) {
  const [payload, setPayload] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [businessNameConfirm, setBusinessNameConfirm] = useState(organizationName);
  const [notes, setNotes] = useState("");
  const [stores, setStores] = useState<StoreReq[]>([emptyStore(0)]);
  const [assignments, setAssignments] = useState<AssignReq[]>([]);
  const [catalogueStoreId, setCatalogueStoreId] = useState(
    existingStores[0]?.id ?? "",
  );
  const [catalogueCsv, setCatalogueCsv] = useState("");
  const [catalogueActivate, setCatalogueActivate] = useState(true);
  const [prices, setPrices] = useState<PriceReq[]>([]);
  const [openingStock, setOpeningStock] = useState<OpeningReq[]>([]);

  const applyPayload = useCallback(
    (data: SessionPayload) => {
      setPayload(data);
      const req = data.requirements;
      if (req) {
        setBusinessNameConfirm(req.businessNameConfirm ?? organizationName);
        setNotes(req.notes ?? "");
        setStores(req.stores.length ? req.stores : [emptyStore(0)]);
        setAssignments(req.assignments ?? []);
        if (req.catalogue) {
          setCatalogueStoreId(req.catalogue.storeId);
          setCatalogueCsv(req.catalogue.csvText);
          setCatalogueActivate(req.catalogue.activate);
        }
        setPrices(req.prices ?? []);
        setOpeningStock(req.openingStock ?? []);
      }
    },
    [organizationName],
  );

  const refresh = useCallback(async () => {
    setError(null);
    const res = await fetch("/api/setup-agent/sessions");
    const data = (await res.json()) as Partial<SessionPayload> & {
      error?: string;
      session?: SessionPayload["session"] | null;
    };
    if (!res.ok) {
      setError(data.error ?? "Could not load setup session.");
      return;
    }
    if (!data.session) {
      setPayload(null);
      return;
    }
    applyPayload({
      session: data.session,
      requirements: data.requirements ?? null,
      proposal: data.proposal ?? null,
      actions: data.actions ?? [],
      configurationComplete: Boolean(data.configurationComplete),
      operationallyReady: Boolean(data.operationallyReady),
    });
  }, [applyPayload]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await refresh();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  const stage = payload?.session.workflowStage ?? "org_structure";
  const status = payload?.session.status;
  const proposalApproved = payload?.proposal?.status === "approved";
  const canEdit =
    !status ||
    [
      "COLLECTING_REQUIREMENTS",
      "VALIDATING",
      "PROPOSAL_READY",
      "AWAITING_APPROVAL",
    ].includes(status);

  const storeKeyOptions = useMemo(
    () => stores.map((s) => s.key).filter(Boolean),
    [stores],
  );

  async function startSession() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/setup-agent/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as SessionPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not start setup.");
        return;
      }
      applyPayload(data);
      setMessage(data.created ? "Setup session started." : "Resumed existing setup session.");
    } finally {
      setBusy(false);
    }
  }

  function buildRequirementsPayload() {
    const cleanedStores = stores
      .map((s) => ({
        key: s.key.trim(),
        name: s.name.trim(),
        ...(s.code?.trim() ? { code: s.code.trim() } : {}),
      }))
      .filter((s) => s.name.length > 0);
    const cleanedAssignments = assignments
      .map((a) => ({
        email: a.email.trim().toLowerCase(),
        memberRole: a.memberRole,
        ...(a.storeKey ? { storeKey: a.storeKey } : {}),
        ...(a.existingStoreId ? { existingStoreId: a.existingStoreId } : {}),
      }))
      .filter((a) => a.email.length > 0);

    const base = {
      businessNameConfirm: businessNameConfirm.trim() || undefined,
      notes: notes.trim() || undefined,
      stores: cleanedStores,
      assignments: cleanedAssignments,
      prices,
      openingStock,
    };

    if (catalogueCsv.trim() && catalogueStoreId) {
      return {
        ...base,
        catalogue: {
          storeId: catalogueStoreId,
          csvText: catalogueCsv,
          activate: catalogueActivate,
          enableForStore: true,
          createMissingCategories: true,
        },
      };
    }
    return base;
  }

  async function saveRequirements(e: FormEvent) {
    e.preventDefault();
    if (!payload?.session.id) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/requirements`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requirements: buildRequirementsPayload() }),
        },
      );
      const data = (await res.json()) as SessionPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not save requirements.");
        return;
      }
      applyPayload(data);
      setMessage("Requirements saved.");
    } finally {
      setBusy(false);
    }
  }

  async function generateProposal() {
    if (!payload?.session.id) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/proposal`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const data = (await res.json()) as SessionPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not generate proposal.");
        return;
      }
      applyPayload(data);
      setMessage("Proposal generated. Review carefully before approving.");
    } finally {
      setBusy(false);
    }
  }

  async function approveProposal() {
    if (!payload?.session.id || !payload.proposal) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            proposalId: payload.proposal.id,
            version: payload.proposal.version,
          }),
        },
      );
      const data = (await res.json()) as SessionPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not approve proposal.");
        return;
      }
      applyPayload(data);
      setMessage("Proposal approved. You can now execute configuration.");
    } finally {
      setBusy(false);
    }
  }

  async function executeProposal() {
    if (!payload?.session.id || !payload.proposal) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/execute`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proposalId: payload.proposal.id }),
        },
      );
      const data = (await res.json()) as SessionPayload & {
        error?: string;
        stageAdvanced?: boolean;
        configurationComplete?: boolean;
      };
      if (!res.ok) {
        setError(data.error ?? "Execution failed.");
        return;
      }
      await refresh();
      if (data.configurationComplete) {
        setMessage("All setup stages complete.");
      } else if (data.stageAdvanced) {
        setMessage("Stage complete. Continue with the next stage.");
      } else {
        setMessage("Execution finished with remaining work. You can retry safely.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function skipStage() {
    if (!payload?.session.id) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/skip`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const data = (await res.json()) as SessionPayload & { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not skip stage.");
        return;
      }
      applyPayload(data);
      setMessage("Stage skipped.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelSession() {
    if (!payload?.session.id) return;
    if (!window.confirm("Cancel this setup session? You can start a new one later.")) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/setup-agent/sessions/${payload.session.id}/cancel`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not cancel.");
        return;
      }
      setPayload(null);
      setMessage("Setup session cancelled.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <PageScaffold header={<PageHeader title="Setup Agent" description="Loading…" />}>
        <p className="text-sm text-muted-foreground">Loading setup session…</p>
      </PageScaffold>
    );
  }

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Setup Agent"
          description="Guided multi-stage setup: stores & team, catalogue, prices, then opening stock. Changes require explicit approval."
        />
      }
    >
      <div className="space-y-6">
        {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}
        {message ? <FlashMessage tone="success">{message}</FlashMessage> : null}

        {!payload ? (
          <section className="space-y-4 border border-border p-4">
            <p className="text-sm text-muted-foreground">
              Configure stores, assign registered users, import products, set
              prices, and record opening stock. Subscription limits are
              enforced before anything is created.
            </p>
            <p className="text-sm">
              Organization: <span className="font-medium">{organizationName}</span>
            </p>
            <button
              type="button"
              className={BTN_PRIMARY}
              disabled={busy}
              onClick={() => void startSession()}
            >
              {busy ? "Starting…" : "Start setup"}
            </button>
          </section>
        ) : (
          <>
            <section className="space-y-2 border border-border px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Stage:{" "}
                  <strong>{STAGE_LABEL[stage] ?? stage}</strong>
                </span>
                <span>
                  Status:{" "}
                  <strong>{STATUS_LABEL[status ?? ""] ?? status}</strong>
                </span>
                {payload.configurationComplete ? (
                  <span className="text-emerald-400">Configuration complete</span>
                ) : null}
                {canEdit && status !== "COMPLETED" ? (
                  <button
                    type="button"
                    className={`${BTN_GHOST} ml-auto`}
                    disabled={busy}
                    onClick={() => void cancelSession()}
                  >
                    Cancel session
                  </button>
                ) : null}
              </div>
              <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                {["org_structure", "catalogue", "pricing", "opening_stock", "completed"].map(
                  (s) => (
                    <li
                      key={s}
                      className={
                        s === stage
                          ? "font-semibold text-foreground"
                          : undefined
                      }
                    >
                      {STAGE_LABEL[s]}
                    </li>
                  ),
                )}
              </ol>
            </section>

            {canEdit && status !== "COMPLETED" ? (
              <form onSubmit={(e) => void saveRequirements(e)} className="space-y-6">
                {stage === "org_structure" ? (
                  <>
                    <section className="space-y-3 border border-border p-4">
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Business
                      </h2>
                      <label className="block space-y-1">
                        <span className={FIELD_LABEL}>Confirm business name</span>
                        <input
                          className={FIELD_INPUT}
                          value={businessNameConfirm}
                          onChange={(e) => setBusinessNameConfirm(e.target.value)}
                          maxLength={120}
                        />
                      </label>
                      <p className="text-xs text-muted-foreground">
                        Confirmation only — organization rename is not applied by
                        this agent.
                      </p>
                    </section>

                    <section className="space-y-3 border border-border p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                          Stores to create
                        </h2>
                        <button
                          type="button"
                          className={BTN_GHOST}
                          onClick={() =>
                            setStores((prev) => [...prev, emptyStore(prev.length)])
                          }
                        >
                          Add store
                        </button>
                      </div>
                      {stores.map((store, index) => (
                        <div
                          key={`${store.key}-${index}`}
                          className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3"
                        >
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Key</span>
                            <input
                              className={FIELD_INPUT}
                              value={store.key}
                              onChange={(e) => {
                                const v = e.target.value;
                                setStores((prev) =>
                                  prev.map((s, i) =>
                                    i === index ? { ...s, key: v } : s,
                                  ),
                                );
                              }}
                              required
                            />
                          </label>
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Name</span>
                            <input
                              className={FIELD_INPUT}
                              value={store.name}
                              onChange={(e) => {
                                const v = e.target.value;
                                setStores((prev) =>
                                  prev.map((s, i) =>
                                    i === index ? { ...s, name: v } : s,
                                  ),
                                );
                              }}
                              required
                            />
                          </label>
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Code (optional)</span>
                            <input
                              className={FIELD_INPUT}
                              value={store.code ?? ""}
                              onChange={(e) => {
                                const v = e.target.value;
                                setStores((prev) =>
                                  prev.map((s, i) =>
                                    i === index ? { ...s, code: v } : s,
                                  ),
                                );
                              }}
                            />
                          </label>
                        </div>
                      ))}
                    </section>

                    <section className="space-y-3 border border-border p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                          Assign existing users
                        </h2>
                        <button
                          type="button"
                          className={BTN_GHOST}
                          onClick={() =>
                            setAssignments((prev) => {
                              const next: AssignReq = {
                                email: "",
                                memberRole: "operator",
                              };
                              const firstKey = storeKeyOptions[0];
                              if (firstKey) next.storeKey = firstKey;
                              return [...prev, next];
                            })
                          }
                        >
                          Add assignment
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Users must already have CounterStock accounts.
                      </p>
                      {assignments.map((row, index) => (
                        <div
                          key={`assign-${index}`}
                          className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3"
                        >
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Email</span>
                            <input
                              className={FIELD_INPUT}
                              type="email"
                              value={row.email}
                              onChange={(e) => {
                                const v = e.target.value;
                                setAssignments((prev) =>
                                  prev.map((a, i) =>
                                    i === index ? { ...a, email: v } : a,
                                  ),
                                );
                              }}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Store</span>
                            <select
                              className={FIELD_INPUT}
                              value={
                                row.storeKey
                                  ? `new:${row.storeKey}`
                                  : row.existingStoreId
                                    ? `existing:${row.existingStoreId}`
                                    : ""
                              }
                              onChange={(e) => {
                                const v = e.target.value;
                                setAssignments((prev) =>
                                  prev.map((a, i) => {
                                    if (i !== index) return a;
                                    if (v.startsWith("new:")) {
                                      return {
                                        email: a.email,
                                        memberRole: a.memberRole,
                                        storeKey: v.slice(4),
                                      };
                                    }
                                    if (v.startsWith("existing:")) {
                                      return {
                                        email: a.email,
                                        memberRole: a.memberRole,
                                        existingStoreId: v.slice(9),
                                      };
                                    }
                                    return a;
                                  }),
                                );
                              }}
                            >
                              <option value="">Select…</option>
                              {storeKeyOptions.map((key) => (
                                <option key={`new-${key}`} value={`new:${key}`}>
                                  New: {key}
                                </option>
                              ))}
                              {existingStores.map((s) => (
                                <option key={s.id} value={`existing:${s.id}`}>
                                  Existing: {s.name}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className={FIELD_LABEL}>Store member role</span>
                            <select
                              className={FIELD_INPUT}
                              value={row.memberRole}
                              onChange={(e) => {
                                const v = e.target.value as "owner" | "operator";
                                setAssignments((prev) =>
                                  prev.map((a, i) =>
                                    i === index ? { ...a, memberRole: v } : a,
                                  ),
                                );
                              }}
                            >
                              <option value="operator">Operator</option>
                              <option value="owner">Store owner label</option>
                            </select>
                          </label>
                        </div>
                      ))}
                    </section>
                  </>
                ) : null}

                {stage === "catalogue" ? (
                  <section className="space-y-3 border border-border p-4">
                    <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                      Product catalogue CSV
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Max 500 rows. Products are created through the normal
                      catalogue path. Keep Activate on so opening stock can run
                      later.
                    </p>
                    <label className="block space-y-1">
                      <span className={FIELD_LABEL}>Target store</span>
                      <select
                        className={FIELD_INPUT}
                        value={catalogueStoreId}
                        onChange={(e) => setCatalogueStoreId(e.target.value)}
                        required
                      >
                        <option value="">Select…</option>
                        {existingStores.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={catalogueActivate}
                        onChange={(e) => setCatalogueActivate(e.target.checked)}
                      />
                      Activate imported products
                    </label>
                    <label className="block space-y-1">
                      <span className={FIELD_LABEL}>CSV text</span>
                      <textarea
                        className={FIELD_INPUT}
                        rows={10}
                        value={catalogueCsv}
                        onChange={(e) => setCatalogueCsv(e.target.value)}
                        placeholder="name,sku,category,..."
                      />
                    </label>
                  </section>
                ) : null}

                {stage === "pricing" ? (
                  <section className="space-y-3 border border-border p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Store selling prices
                      </h2>
                      <button
                        type="button"
                        className={BTN_GHOST}
                        onClick={() =>
                          setPrices((prev) => [
                            ...prev,
                            {
                              storeId: existingStores[0]?.id ?? "",
                              skuCode: "",
                              unitPrice: 1,
                            },
                          ])
                        }
                      >
                        Add price
                      </button>
                    </div>
                    {prices.map((row, index) => (
                      <div
                        key={`price-${index}`}
                        className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3"
                      >
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>Store</span>
                          <select
                            className={FIELD_INPUT}
                            value={row.storeId}
                            onChange={(e) => {
                              const v = e.target.value;
                              setPrices((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, storeId: v } : p,
                                ),
                              );
                            }}
                          >
                            {existingStores.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>SKU code</span>
                          <input
                            className={FIELD_INPUT}
                            value={row.skuCode}
                            onChange={(e) => {
                              const v = e.target.value;
                              setPrices((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, skuCode: v } : p,
                                ),
                              );
                            }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>Unit price</span>
                          <input
                            className={FIELD_INPUT}
                            type="number"
                            min={0.0001}
                            step="0.01"
                            value={row.unitPrice}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setPrices((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, unitPrice: v } : p,
                                ),
                              );
                            }}
                          />
                        </label>
                      </div>
                    ))}
                  </section>
                ) : null}

                {stage === "opening_stock" ? (
                  <section className="space-y-3 border border-border p-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                        Opening stock
                      </h2>
                      <button
                        type="button"
                        className={BTN_GHOST}
                        onClick={() =>
                          setOpeningStock((prev) => [
                            ...prev,
                            {
                              storeId: existingStores[0]?.id ?? "",
                              skuCode: "",
                              quantity: 1,
                            },
                          ])
                        }
                      >
                        Add row
                      </button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Uses each store&apos;s Main warehouse when warehouse is
                      omitted. Products must be active.
                    </p>
                    {openingStock.map((row, index) => (
                      <div
                        key={`open-${index}`}
                        className="grid gap-3 border-t border-border pt-3 sm:grid-cols-3"
                      >
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>Store</span>
                          <select
                            className={FIELD_INPUT}
                            value={row.storeId}
                            onChange={(e) => {
                              const v = e.target.value;
                              setOpeningStock((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, storeId: v } : p,
                                ),
                              );
                            }}
                          >
                            {existingStores.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>SKU code</span>
                          <input
                            className={FIELD_INPUT}
                            value={row.skuCode}
                            onChange={(e) => {
                              const v = e.target.value;
                              setOpeningStock((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, skuCode: v } : p,
                                ),
                              );
                            }}
                          />
                        </label>
                        <label className="space-y-1">
                          <span className={FIELD_LABEL}>Quantity</span>
                          <input
                            className={FIELD_INPUT}
                            type="number"
                            min={0.0001}
                            step="any"
                            value={row.quantity}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setOpeningStock((prev) =>
                                prev.map((p, i) =>
                                  i === index ? { ...p, quantity: v } : p,
                                ),
                              );
                            }}
                          />
                        </label>
                      </div>
                    ))}
                  </section>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button type="submit" className={BTN_PRIMARY} disabled={busy}>
                    {busy ? "Saving…" : "Save requirements"}
                  </button>
                  <button
                    type="button"
                    className={BTN_GHOST}
                    disabled={busy}
                    onClick={() => void generateProposal()}
                  >
                    Generate proposal
                  </button>
                  {stage !== "org_structure" && stage !== "completed" ? (
                    <button
                      type="button"
                      className={BTN_GHOST}
                      disabled={busy}
                      onClick={() => void skipStage()}
                    >
                      Skip this stage
                    </button>
                  ) : null}
                </div>
              </form>
            ) : null}

            {payload.proposal ? (
              <section className="space-y-3 border border-border p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  Proposal v{payload.proposal.version}
                  {payload.proposal.workflowStage
                    ? ` · ${STAGE_LABEL[payload.proposal.workflowStage] ?? payload.proposal.workflowStage}`
                    : ""}
                </h2>
                <p className="text-sm">
                  Plan:{" "}
                  <strong>{payload.proposal.snapshot.billing.effectivePlan}</strong>{" "}
                  · Stores used{" "}
                  {payload.proposal.snapshot.billing.storeCount}
                  {payload.proposal.snapshot.billing.maxStores != null
                    ? ` / ${payload.proposal.snapshot.billing.maxStores}`
                    : " (unlimited)"}
                </p>

                {payload.proposal.snapshot.warnings.length ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm text-amber-300">
                    {payload.proposal.snapshot.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                ) : null}

                {payload.proposal.snapshot.blocked.length ? (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-rose-300">
                      Cannot execute yet
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-sm text-rose-200">
                      {payload.proposal.snapshot.blocked.map((b) => (
                        <li key={`${b.code}-${b.relatedKey ?? b.message}`}>
                          {b.message}{" "}
                          {b.code === "STORE_LIMIT" || b.code === "SEAT_LIMIT" ? (
                            <Link
                              href="/workspace/billing"
                              className="underline underline-offset-2"
                            >
                              Review billing
                            </Link>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="space-y-2">
                  <p className="text-sm font-medium">Actions that will run</p>
                  {payload.proposal.snapshot.actions.length === 0 ? (
                    <p className="text-sm text-muted-foreground">None.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {payload.proposal.snapshot.actions.map((a) => (
                        <li key={a.key} className="border border-border px-3 py-2">
                          <span className="font-medium">{a.type}</span> — {a.key}
                          <pre className="mt-1 overflow-x-auto text-xs text-muted-foreground">
                            {JSON.stringify(a.input, null, 2)}
                          </pre>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {!proposalApproved &&
                  payload.proposal.snapshot.actions.length > 0 &&
                  (status === "AWAITING_APPROVAL" ||
                    status === "PROPOSAL_READY") ? (
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={busy}
                      onClick={() => void approveProposal()}
                    >
                      Approve proposal v{payload.proposal.version}
                    </button>
                  ) : null}
                  {proposalApproved &&
                  (status === "AWAITING_APPROVAL" ||
                    status === "PARTIALLY_COMPLETED" ||
                    status === "FAILED") ? (
                    <button
                      type="button"
                      className={BTN_PRIMARY}
                      disabled={busy}
                      onClick={() => void executeProposal()}
                    >
                      {status === "PARTIALLY_COMPLETED" || status === "FAILED"
                        ? "Retry remaining actions"
                        : "Execute approved actions"}
                    </button>
                  ) : null}
                </div>
              </section>
            ) : null}

            {payload.actions.length ? (
              <section className="space-y-3 border border-border p-4">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  Execution history (current proposal)
                </h2>
                <ul className="space-y-2 text-sm">
                  {payload.actions.map((a) => (
                    <li
                      key={a.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 border border-border px-3 py-2"
                    >
                      <span>
                        <strong>{a.actionType}</strong> {a.actionKey}
                      </span>
                      <span
                        className={
                          a.status === "succeeded"
                            ? "text-emerald-400"
                            : a.status === "failed"
                              ? "text-rose-300"
                              : "text-muted-foreground"
                        }
                      >
                        {a.status}
                        {a.attemptCount > 1 ? ` (attempts ${a.attemptCount})` : ""}
                      </span>
                      {a.errorMessage ? (
                        <span className="w-full text-xs text-rose-200">
                          {a.errorMessage}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {status === "COMPLETED" ? (
              <section className="space-y-2 border border-border p-4 text-sm">
                <p className="font-medium text-emerald-400">
                  Configuration complete
                </p>
                <p className="text-muted-foreground">
                  Approved setup stages finished. Operational POS verification
                  remains a later milestone.
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Link href="/workspace/overview" className={BTN_PRIMARY}>
                    Go to overview
                  </Link>
                  <Link href="/workspace/products" className={BTN_GHOST}>
                    Review products
                  </Link>
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </PageScaffold>
  );
}
