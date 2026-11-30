"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { PageScaffold } from "@/components/layout/PageScaffold";
import { PosReceipt, type PosReceiptData } from "@/components/pos/PosReceipt";
import { FlashMessage } from "@/components/shared/FlashMessage";
import {
  BTN_GHOST,
  DATA_TABLE,
  DATA_TABLE_WRAP,
  DATA_TD,
  DATA_TD_NUMERIC,
  DATA_TH,
  DATA_TH_NUMERIC,
  FIELD_INPUT,
  FIELD_LABEL,
  FOCUS_RING,
} from "@/lib/ui/app-shell-styles";
import { formatMoney, formatQty, formatTimestamp } from "@/lib/ui/format";
import { BarcodeCameraScanner } from "@/components/scanning/BarcodeCameraScanner";
import { paymentMethodLabel } from "@/lib/validations/pos";
import { cn } from "@/lib/utils";

/** Prussian fill — primary till actions (tokenized for light workspace). */
const TILL_BTN_PRIMARY = cn(
  "inline-flex h-9 items-center justify-center rounded-sm bg-till-primary px-3 text-sm font-medium text-till-primary-foreground transition hover:bg-till-primary-hover active:opacity-90 disabled:opacity-60",
  FOCUS_RING,
);

/** Quiet remove — text only, no boxed chrome. */
const TILL_BTN_REMOVE = cn(
  "inline-flex h-8 items-center justify-center px-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-60",
  FOCUS_RING,
);

type WarehouseOpt = { id: string; name: string };
type CustomerOpt = { id: string; name: string };

type CartLine = {
  skuId: string;
  code: string;
  name: string;
  quantity: number;
  unitPrice: number;
  stocked: boolean;
  available: number | null;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
};

type SearchHit = {
  skuId: string;
  code: string;
  name: string;
  stocked: boolean;
  unitPrice: number | null;
  available: number | null;
  warehouseId: string;
  unitLabel: string | null;
  quantityMode: "discrete" | "measured";
  matchKind?: "sku_exact" | "barcode_exact" | "fuzzy" | "browse";
};

type HistoryRow = {
  id: string;
  receiptNumber: string;
  customerName: string | null;
  paymentMethod: string;
  grandTotal: number;
  fulfilledAt: string;
};

type Props = {
  storeId: string;
  storeName: string;
  warehouses: WarehouseOpt[];
  customers: CustomerOpt[];
  canCheckout: boolean;
};

type PaymentMethod = "CASH" | "MOBILE_MONEY" | "CARD";

function roundMoney(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function TillWorkspace({
  storeName,
  warehouses,
  customers,
  canCheckout,
}: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const idempotencyKeyRef = useRef(newIdempotencyKey());
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [customerId, setCustomerId] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [amountTendered, setAmountTendered] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PosReceiptData | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [historyQ, setHistoryQ] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyInFlightRef = useRef(false);
  const HISTORY_PAGE_SIZE = 15;
  const [lookupReceipt, setLookupReceipt] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);

  const subtotal = useMemo(
    () => roundMoney(cart.reduce((s, l) => s + l.quantity * l.unitPrice, 0)),
    [cart],
  );
  const discountAmount = useMemo(() => {
    const n = Number(discount);
    return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
  }, [discount]);
  const discountInvalid = discountAmount > subtotal;
  const grandTotal = useMemo(
    () => roundMoney(Math.max(0, subtotal - discountAmount)),
    [subtotal, discountAmount],
  );
  const cashChangeDue = useMemo(() => {
    if (paymentMethod !== "CASH") return null;
    const raw = amountTendered.trim();
    const tendered = raw === "" ? grandTotal : Number(raw);
    return Number.isFinite(tendered) && tendered >= grandTotal
      ? roundMoney(tendered - grandTotal)
      : null;
  }, [amountTendered, grandTotal, paymentMethod]);

  const addHit = useCallback((hit: SearchHit) => {
    if (hit.unitPrice === null) {
      setError(`No sell price for ${hit.code}. Set a store price first.`);
      return;
    }
    if (hit.stocked && (hit.available ?? 0) <= 0) {
      setError(`${hit.code} has no available stock.`);
      return;
    }
    setError(null);
    setCart((prev) => {
      const existing = prev.find((l) => l.skuId === hit.skuId);
      if (existing) {
        const nextQty = existing.quantity + 1;
        if (
          hit.stocked &&
          hit.available !== null &&
          nextQty > hit.available
        ) {
          setError(`Only ${hit.available} available for ${hit.code}.`);
          return prev;
        }
        return prev.map((l) =>
          l.skuId === hit.skuId ? { ...l, quantity: nextQty } : l,
        );
      }
      return [
        ...prev,
        {
          skuId: hit.skuId,
          code: hit.code,
          name: hit.name,
          quantity: 1,
          unitPrice: hit.unitPrice!,
          stocked: hit.stocked,
          available: hit.available,
          unitLabel: hit.unitLabel,
          quantityMode: hit.quantityMode ?? "discrete",
        },
      ];
    });
    setQuery("");
    setHits([]);
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!warehouseId || !canCheckout) return;
    const q = query.trim();
    if (q.length === 0) {
      setHits([]);
      return;
    }

    const handle = window.setTimeout(async () => {
      setSearching(true);
      try {
        const sp = new URLSearchParams({
          q,
          warehouseId,
          limit: "12",
        });
        const res = await fetch(`/api/pos/products?${sp.toString()}`);
        const data = (await res.json()) as {
          items?: SearchHit[];
          error?: string;
        };
        if (!res.ok) {
          setHits([]);
          return;
        }
        const items = data.items ?? [];
        setHits(items);

        const exact =
          items.length === 1 &&
          (items[0]!.matchKind === "sku_exact" ||
            items[0]!.matchKind === "barcode_exact" ||
            items[0]!.code.toLowerCase() === q.toLowerCase());
        if (exact) {
          addHit(items[0]!);
        } else if (
          items.length === 0 &&
          q.length >= 8 &&
          /^[\dA-Za-z\-]+$/.test(q) &&
          !/\s/.test(q)
        ) {
          // Likely a scanned code / SKU, not a partial name search.
          setError(
            `No product found for “${q}”. Register the barcode on the product, or search by name.`,
          );
        }
      } finally {
        setSearching(false);
      }
    }, 180);

    return () => window.clearTimeout(handle);
  }, [query, warehouseId, canCheckout, addHit]);

  const loadHistory = useCallback(async (q?: string) => {
    if (historyInFlightRef.current) return;
    historyInFlightRef.current = true;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const sp = new URLSearchParams({
        page: "1",
        pageSize: String(HISTORY_PAGE_SIZE),
      });
      if (q?.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/pos/sales?${sp.toString()}`);
      const data = (await res.json()) as {
        items?: HistoryRow[];
        total?: number;
        error?: string;
      };
      if (!res.ok) {
        setHistory([]);
        setHistoryPage(1);
        setHistoryTotal(0);
        setHistoryError(data.error ?? "Could not load sales history.");
        return;
      }
      setHistory(data.items ?? []);
      setHistoryPage(1);
      setHistoryTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setHistory([]);
      setHistoryPage(1);
      setHistoryTotal(0);
      setHistoryError("Could not load sales history.");
    } finally {
      historyInFlightRef.current = false;
      setHistoryLoading(false);
    }
  }, []);

  const loadMoreHistory = useCallback(async () => {
    if (historyInFlightRef.current) return;
    if (history.length >= historyTotal) return;
    historyInFlightRef.current = true;
    setHistoryLoading(true);
    setHistoryError(null);
    const nextPage = historyPage + 1;
    try {
      const sp = new URLSearchParams({
        page: String(nextPage),
        pageSize: String(HISTORY_PAGE_SIZE),
      });
      if (historyQ.trim()) sp.set("q", historyQ.trim());
      const res = await fetch(`/api/pos/sales?${sp.toString()}`);
      const data = (await res.json()) as {
        items?: HistoryRow[];
        total?: number;
        error?: string;
      };
      if (!res.ok) {
        setHistoryError(data.error ?? "Could not load more history.");
        return;
      }
      const incoming = data.items ?? [];
      setHistory((prev) => {
        const seen = new Set(prev.map((r) => r.id));
        const appended = incoming.filter((r) => !seen.has(r.id));
        return [...prev, ...appended];
      });
      setHistoryPage(nextPage);
      if (typeof data.total === "number") setHistoryTotal(data.total);
    } catch {
      setHistoryError("Could not load more history.");
    } finally {
      historyInFlightRef.current = false;
      setHistoryLoading(false);
    }
  }, [history.length, historyTotal, historyPage, historyQ]);

  useEffect(() => {
    if (!canCheckout) return;
    void loadHistory();
  }, [canCheckout, loadHistory]);

  const historyHasMore = history.length < historyTotal;

  function setLineQty(skuId: string, quantity: number) {
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    const rounded = Math.round(quantity * 10_000) / 10_000;
    if (rounded !== quantity) return;
    setCart((prev) =>
      prev.map((l) => {
        if (l.skuId !== skuId) return l;
        if (l.quantityMode === "discrete" && !Number.isInteger(quantity)) {
          setError(`${l.code} is sold in whole units only.`);
          return l;
        }
        if (l.stocked && l.available !== null && quantity > l.available) {
          setError(`Only ${formatQty(l.available)} available for ${l.code}.`);
          return l;
        }
        return { ...l, quantity };
      }),
    );
  }

  function removeLine(skuId: string) {
    setCart((prev) => prev.filter((l) => l.skuId !== skuId));
  }

  function resetSale() {
    setCart([]);
    setDiscount("0");
    setAmountTendered("");
    setPaymentReference("");
    setPaymentMethod("CASH");
    setCustomerId("");
    setReceipt(null);
    setError(null);
    setMessage(null);
    idempotencyKeyRef.current = newIdempotencyKey();
    searchRef.current?.focus();
  }

  async function openSaleFromHistory(receiptNumber: string) {
    setError(null);
    setPending(true);
    try {
      const sp = new URLSearchParams({ receiptNumber });
      const res = await fetch(`/api/pos/sales/by-receipt?${sp.toString()}`);
      const data = (await res.json()) as {
        sale?: {
          receiptNumber: string;
          subtotal: number;
          discountAmount: number;
          grandTotal: number;
          amountTendered: number;
          changeDue: number;
          paymentMethod: string;
          paymentReference: string | null;
          customerName: string | null;
          fulfilledAt: string;
          lines: Array<{
            skuId: string;
            skuCode: string;
            productName: string;
            quantity: number;
            unitPrice: number;
            unitLabel?: string | null;
          }>;
        };
        error?: string;
      };
      if (!res.ok || !data.sale) {
        setError(data.error ?? "Receipt not found in this store.");
        return;
      }
      const sale = data.sale;
      setReceipt({
        receiptNumber: sale.receiptNumber,
        subtotal: sale.subtotal,
        discountAmount: sale.discountAmount,
        grandTotal: sale.grandTotal,
        amountTendered: sale.amountTendered,
        changeDue: sale.changeDue,
        paymentMethod: sale.paymentMethod,
        paymentReference: sale.paymentReference,
        customerName: sale.customerName,
        completedAt: sale.fulfilledAt,
        lines: sale.lines.map((l) => ({
          skuId: l.skuId,
          code: l.skuCode,
          name: l.productName,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          unitLabel: l.unitLabel ?? null,
        })),
      });
      setCart([]);
      setMessage(`Loaded receipt ${sale.receiptNumber} (reprint).`);
    } catch {
      setError("Network error loading receipt.");
    } finally {
      setPending(false);
    }
  }

  async function completeSale() {
    if (!canCheckout || cart.length === 0 || pending) return;
    if (discountInvalid) {
      setError("Discount cannot exceed the sale subtotal.");
      return;
    }
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const body: Record<string, unknown> = {
        warehouseId: warehouseId || undefined,
        lines: cart.map((l) => ({
          skuId: l.skuId,
          quantity: l.quantity,
        })),
        paymentMethod,
        discountAmount,
        idempotencyKey: idempotencyKeyRef.current,
      };
      if (customerId) body.customerId = customerId;

      if (paymentMethod === "CASH") {
        const raw = amountTendered.trim();
        // Blank = exact total (including zero-total comps).
        const tendered = raw === "" ? grandTotal : Number(raw);
        if (!Number.isFinite(tendered) || tendered < 0) {
          setError("Enter a valid cash amount tendered.");
          setPending(false);
          return;
        }
        if (tendered < grandTotal) {
          setError(
            `Amount tendered (KES ${formatMoney(tendered)}) is less than total (KES ${formatMoney(grandTotal)}).`,
          );
          setPending(false);
          return;
        }
        // Zero-total: tender 0 is valid; non-zero sales still require tender ≥ total.
        if (grandTotal > 0 && tendered <= 0 && raw !== "") {
          setError("Enter the cash amount tendered.");
          setPending(false);
          return;
        }
        body.amountTendered = tendered;
      } else if (amountTendered.trim()) {
        const tendered = Number(amountTendered);
        if (!Number.isFinite(tendered)) {
          setError("Amount tendered must be a number.");
          setPending(false);
          return;
        }
        body.amountTendered = tendered;
      }
      if (paymentReference.trim()) {
        body.paymentReference = paymentReference.trim();
      }

      const res = await fetch("/api/pos/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: string;
        result?: {
          orderId: string;
          receiptNumber: string;
          subtotal: number;
          discountAmount: number;
          grandTotal: number;
          amountTendered: number;
          changeDue: number;
          paymentMethod: string;
          paymentReference: string | null;
          customerName: string | null;
          fulfilledAt: string;
          lines: Array<{
            skuId: string;
            skuCode: string;
            productName: string;
            quantity: number;
            unitPrice: number;
            unitLabel?: string | null;
          }>;
        };
      };
      if (!res.ok || !data.result) {
        setError(data.error ?? "Checkout failed.");
        return;
      }
      const result = data.result;
      setReceipt({
        receiptNumber: result.receiptNumber,
        subtotal: result.subtotal,
        discountAmount: result.discountAmount,
        grandTotal: result.grandTotal,
        amountTendered: result.amountTendered,
        changeDue: result.changeDue,
        paymentMethod: result.paymentMethod,
        paymentReference: result.paymentReference,
        customerName: result.customerName,
        completedAt: result.fulfilledAt,
        lines: result.lines.map((l) => ({
          skuId: l.skuId,
          code: l.skuCode,
          name: l.productName,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          unitLabel: l.unitLabel ?? null,
        })),
      });
      setCart([]);
      setMessage(`Sale ${result.receiptNumber} completed.`);
      idempotencyKeyRef.current = newIdempotencyKey();
      void loadHistory(historyQ);
    } catch {
      setError("Network error during checkout.");
    } finally {
      setPending(false);
    }
  }

  function printReceipt() {
    window.print();
  }

  const checkoutDisabled =
    !canCheckout || cart.length === 0 || pending || discountInvalid;

  const paymentMethodPicker = (
    <div className="flex gap-0.5 rounded-sm border border-border/80 bg-surface-page p-0.5">
      {(
        [
          ["CASH", "Cash"],
          ["MOBILE_MONEY", "M-Pesa"],
          ["CARD", "Card"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          className={cn(
            "min-h-10 flex-1 rounded-[3px] px-2 text-sm transition-colors",
            paymentMethod === value
              ? "bg-till-primary font-medium text-till-primary-foreground"
              : "text-muted-foreground hover:bg-surface-hover hover:text-foreground",
          )}
          aria-pressed={paymentMethod === value}
          onClick={() => setPaymentMethod(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <PageScaffold
      header={
        <PageHeader
          title="Till"
          description={`Scan or search, build the cart, take payment · ${storeName}`}
        />
      }
    >
      {!canCheckout ? (
        <p className="text-sm text-muted-foreground">
          You do not have permission to complete till sales.
        </p>
      ) : null}

      {error ? <FlashMessage tone="danger">{error}</FlashMessage> : null}
      {message && !receipt ? (
        <FlashMessage tone="success">{message}</FlashMessage>
      ) : null}

      {receipt ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              type="button"
              className={TILL_BTN_PRIMARY}
              onClick={printReceipt}
            >
              Print receipt
            </button>
            <button type="button" className={BTN_GHOST} onClick={resetSale}>
              New sale
            </button>
          </div>
          <PosReceipt storeName={storeName} receipt={receipt} />
        </div>
      ) : (
        <div className="space-y-3 pb-28 xl:space-y-4 xl:pb-0">
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem] xl:gap-5">
          <section className="flex min-w-0 flex-col gap-3 xl:gap-4">
            {/* Primary action: scan / search — first on every viewport */}
            <div className="flex gap-2">
              <label className="sr-only" htmlFor="till-scan-input">
                Scan or search
              </label>
              <input
                id="till-scan-input"
                ref={searchRef}
                className={cn(
                  FIELD_INPUT,
                  "h-12 min-w-0 flex-1 border-till-primary/35 text-base focus-visible:border-till-primary/70",
                )}
                value={query}
                onChange={(e) => {
                  setError(null);
                  setQuery(e.target.value);
                }}
                placeholder="Scan or search"
                autoFocus
                disabled={!canCheckout}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
              <button
                type="button"
                className={cn(TILL_BTN_PRIMARY, "min-h-12 shrink-0 px-4")}
                disabled={!canCheckout}
                onClick={() => setCameraOpen(true)}
              >
                Scan
              </button>
            </div>

            {/* Warehouse / customer — secondary, collapsed on small screens */}
            <details className="group border-b border-border pb-2 xl:hidden">
              <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-sm text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
                <span>Sale options</span>
                <span className="text-xs">
                  {customerId
                    ? customers.find((c) => c.id === customerId)?.name ?? "Customer"
                    : "Walk-in"}
                  {warehouses.length > 1
                    ? ` · ${warehouses.find((w) => w.id === warehouseId)?.name ?? ""}`
                    : ""}
                </span>
              </summary>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                {warehouses.length > 1 ? (
                  <label className="flex w-full max-w-xs flex-col gap-1.5">
                    <span className={FIELD_LABEL}>Warehouse</span>
                    <select
                      className={FIELD_INPUT}
                      value={warehouseId}
                      onChange={(e) => {
                        setWarehouseId(e.target.value);
                        setCart([]);
                        setHits([]);
                      }}
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="flex w-full max-w-sm flex-col gap-1.5">
                  <span className={FIELD_LABEL}>Customer</span>
                  <select
                    className={FIELD_INPUT}
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    disabled={!canCheckout}
                  >
                    <option value="">Walk-in</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>

            {/* Always show warehouse/customer row on xl without needing details open */}
            <div className="hidden gap-3 xl:flex xl:flex-wrap">
              {warehouses.length > 1 ? (
                <label className="flex w-full max-w-xs flex-col gap-1.5">
                  <span className={FIELD_LABEL}>Warehouse</span>
                  <select
                    className={FIELD_INPUT}
                    value={warehouseId}
                    onChange={(e) => {
                      setWarehouseId(e.target.value);
                      setCart([]);
                      setHits([]);
                    }}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="flex w-full max-w-sm flex-col gap-1.5">
                <span className={FIELD_LABEL}>Customer</span>
                <select
                  className={FIELD_INPUT}
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  disabled={!canCheckout}
                >
                  <option value="">Walk-in</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {searching ? (
              <p className="text-xs text-muted-foreground">Searching…</p>
            ) : null}

            {hits.length > 0 ? (
              <ul
                className="divide-y divide-border border border-border"
                aria-label="Product search results"
              >
                {hits.map((hit) => (
                  <li key={hit.skuId}>
                    <button
                      type="button"
                      className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                      onClick={() => addHit(hit)}
                    >
                      <span className="min-w-0">
                        <span className="font-medium text-foreground">
                          {hit.code}
                        </span>
                        <span className="mt-0.5 block truncate text-muted-foreground">
                          {hit.name}
                        </span>
                      </span>
                      <span className="shrink-0 text-right tabular-nums text-foreground">
                        {hit.unitPrice === null
                          ? "—"
                          : `KES ${formatMoney(hit.unitPrice)}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="flex items-baseline justify-between gap-2 border-b border-border pb-2">
              <h2 className="text-sm font-semibold text-foreground">Cart</h2>
              <span className="text-xs tabular-nums text-muted-foreground">
                {cart.length === 0
                  ? "Empty"
                  : `${cart.length} · KES ${formatMoney(subtotal)}`}
              </span>
            </div>

            {cart.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Scan a product to start
              </p>
            ) : null}

            {cart.length > 0 ? (
              <ul
                className="divide-y divide-border/80 border-y border-border/80 sm:hidden"
                aria-label="Cart items"
              >
                {cart.map((line) => {
                  const availableHint =
                    line.stocked && line.available !== null
                      ? `${formatQty(line.available)} available${line.unitLabel ? ` ${line.unitLabel}` : ""}`
                      : undefined;
                  return (
                    <li key={line.skuId} className="min-w-0 py-3">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium text-foreground">
                            {line.name}
                          </p>
                          <p className="mt-0.5 break-all font-mono text-[11px] text-muted-foreground">
                            {line.code}
                          </p>
                        </div>
                        <button
                          type="button"
                          className={cn(TILL_BTN_REMOVE, "min-h-10 shrink-0")}
                          onClick={() => removeLine(line.skuId)}
                          aria-label={`Remove ${line.name} from cart`}
                        >
                          Remove
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <label className="flex w-[6.5rem] shrink-0 items-center gap-1.5">
                          <span className="sr-only">Quantity</span>
                          <input
                            className={cn(FIELD_INPUT, "h-10 text-right")}
                            type="number"
                            min={line.quantityMode === "measured" ? 0.0001 : 1}
                            step={line.quantityMode === "measured" ? "any" : 1}
                            value={line.quantity}
                            onChange={(e) =>
                              setLineQty(line.skuId, Number(e.target.value))
                            }
                            aria-label={`Quantity for ${line.name}`}
                            title={availableHint}
                          />
                          {line.unitLabel ? (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {line.unitLabel}
                            </span>
                          ) : null}
                        </label>
                        <p className="min-w-0 flex-1 truncate text-right text-sm tabular-nums text-foreground">
                          <span className="text-muted-foreground">
                            {formatMoney(line.unitPrice)} ×{" "}
                          </span>
                          <span className="font-medium">
                            {formatMoney(line.quantity * line.unitPrice)}
                          </span>
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {cart.length > 0 ? (
              <div className={cn(DATA_TABLE_WRAP, "hidden sm:block")}>
                <table className={cn(DATA_TABLE, "min-w-[32rem]")}>
                  <thead>
                    <tr>
                      <th className={DATA_TH}>Product</th>
                      <th className={DATA_TH_NUMERIC}>Qty</th>
                      <th className={DATA_TH_NUMERIC}>Price</th>
                      <th className={DATA_TH_NUMERIC}>Line</th>
                      <th className={cn(DATA_TH, "w-10")}>
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cart.map((line) => {
                      const availableHint =
                        line.stocked && line.available !== null
                          ? `${formatQty(line.available)} available${line.unitLabel ? ` ${line.unitLabel}` : ""}`
                          : undefined;
                      return (
                        <tr key={line.skuId}>
                          <td className={cn(DATA_TD, "max-w-[16rem]")}>
                            <span className="block truncate font-medium text-foreground">
                              {line.name}
                            </span>
                            <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
                              {line.code}
                            </span>
                          </td>
                          <td className={DATA_TD_NUMERIC}>
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <input
                                className={cn(
                                  FIELD_INPUT,
                                  "h-9 w-[4.75rem] text-right",
                                )}
                                type="number"
                                min={
                                  line.quantityMode === "measured" ? 0.0001 : 1
                                }
                                step={
                                  line.quantityMode === "measured" ? "any" : 1
                                }
                                value={line.quantity}
                                onChange={(e) =>
                                  setLineQty(line.skuId, Number(e.target.value))
                                }
                                aria-label={`Quantity for ${line.name}`}
                                title={availableHint}
                              />
                              {line.unitLabel ? (
                                <span className="w-8 shrink-0 text-left text-xs font-normal text-muted-foreground">
                                  {line.unitLabel}
                                </span>
                              ) : (
                                <span className="w-8 shrink-0" aria-hidden />
                              )}
                            </div>
                          </td>
                          <td className={DATA_TD_NUMERIC}>
                            {formatMoney(line.unitPrice)}
                          </td>
                          <td className={DATA_TD_NUMERIC}>
                            {formatMoney(line.quantity * line.unitPrice)}
                          </td>
                          <td className={cn(DATA_TD, "text-right")}>
                            <button
                              type="button"
                              className={TILL_BTN_REMOVE}
                              onClick={() => removeLine(line.skuId)}
                              aria-label={`Remove ${line.name}`}
                            >
                              ×
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>

          {/* Desktop / large tablet checkout column */}
          <aside className="hidden flex-col gap-4 border border-border bg-surface p-4 shadow-sm print:hidden xl:sticky xl:top-4 xl:flex">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Checkout
            </h2>

            <div className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted-foreground">Subtotal</span>
                <span className="tabular-nums">KES {formatMoney(subtotal)}</span>
              </div>
              <label className="flex items-center justify-between gap-3">
                <span className={FIELD_LABEL}>Discount</span>
                <input
                  className={cn(
                    FIELD_INPUT,
                    "w-28 text-right",
                    discountInvalid && "border-danger",
                  )}
                  value={discount}
                  onChange={(e) => setDiscount(e.target.value)}
                  inputMode="decimal"
                />
              </label>
              {discountInvalid ? (
                <p className="text-xs text-danger">
                  Discount cannot exceed subtotal.
                </p>
              ) : null}
              <div className="mt-1 flex justify-between gap-3 border-t border-border pt-3 text-base font-medium">
                <span>Total</span>
                <span className="text-lg font-semibold tabular-nums text-till-primary">
                  KES {formatMoney(grandTotal)}
                </span>
              </div>
              {paymentMethod === "CASH" && cashChangeDue !== null ? (
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-muted-foreground">Change</span>
                  <span className="font-medium tabular-nums text-foreground">
                    KES {formatMoney(cashChangeDue)}
                  </span>
                </div>
              ) : null}
            </div>

            {paymentMethodPicker}

            {paymentMethod === "CASH" ? (
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>Tendered</span>
                <input
                  className={FIELD_INPUT}
                  value={amountTendered}
                  onChange={(e) => setAmountTendered(e.target.value)}
                  inputMode="decimal"
                  placeholder={
                    grandTotal === 0 ? "0" : `Blank = ${formatMoney(grandTotal)}`
                  }
                />
              </label>
            ) : (
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>Reference</span>
                <input
                  className={FIELD_INPUT}
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder={
                    paymentMethod === "MOBILE_MONEY" ? "M-Pesa code" : "Auth code"
                  }
                />
              </label>
            )}

            <button
              type="button"
              className={cn(TILL_BTN_PRIMARY, "min-h-11 w-full")}
              disabled={checkoutDisabled}
              onClick={() => void completeSale()}
            >
              {pending ? "Completing…" : "Complete sale"}
            </button>
          </aside>
          </div>

          {/* Mobile / tablet sticky checkout — core actions only */}
          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface p-3 shadow-[0_-4px_16px_rgb(28_25_23/0.08)] print:hidden xl:hidden">
            <div className="mx-auto flex w-full max-w-[96rem] flex-col gap-2 px-1">
              <details className="group">
                <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
                  <span className="font-semibold tabular-nums text-till-primary">
                    KES {formatMoney(grandTotal)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {paymentMethod === "CASH"
                      ? "Cash"
                      : paymentMethod === "MOBILE_MONEY"
                        ? "M-Pesa"
                        : "Card"}{" "}
                    · options
                  </span>
                </summary>
                <div className="mt-2 flex flex-col gap-2 border-t border-border pt-2">
                  {paymentMethodPicker}
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span className={FIELD_LABEL}>Discount</span>
                    <input
                      className={cn(
                        FIELD_INPUT,
                        "w-28 text-right",
                        discountInvalid && "border-danger",
                      )}
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      inputMode="decimal"
                    />
                  </label>
                  {paymentMethod === "CASH" ? (
                    <label className="flex flex-col gap-1">
                      <span className={FIELD_LABEL}>Tendered</span>
                      <input
                        className={FIELD_INPUT}
                        value={amountTendered}
                        onChange={(e) => setAmountTendered(e.target.value)}
                        inputMode="decimal"
                        placeholder={
                          grandTotal === 0
                            ? "0"
                            : `Blank = ${formatMoney(grandTotal)}`
                        }
                      />
                      {cashChangeDue !== null ? (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          Change KES {formatMoney(cashChangeDue)}
                        </span>
                      ) : null}
                    </label>
                  ) : (
                    <label className="flex flex-col gap-1">
                      <span className={FIELD_LABEL}>Reference</span>
                      <input
                        className={FIELD_INPUT}
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder={
                          paymentMethod === "MOBILE_MONEY"
                            ? "M-Pesa code"
                            : "Auth code"
                        }
                      />
                    </label>
                  )}
                </div>
              </details>
              <button
                type="button"
                className={cn(TILL_BTN_PRIMARY, "min-h-12 w-full text-base")}
                disabled={checkoutDisabled}
                onClick={() => void completeSale()}
              >
                {pending ? "Completing…" : "Complete sale"}
              </button>
            </div>
          </div>

          <details className="border-t border-border print:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2.5 text-sm font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
              <span>Earlier sales</span>
              <span className="text-xs font-normal">
                {historyTotal} {historyTotal === 1 ? "sale" : "sales"} · open to
                search
              </span>
            </summary>
            <aside className="flex flex-col gap-3 border-t border-border py-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
                <span className={FIELD_LABEL}>Search sales</span>
                <input
                  className={FIELD_INPUT}
                  value={historyQ}
                  onChange={(e) => setHistoryQ(e.target.value)}
                  placeholder="Search receipts"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void loadHistory(historyQ);
                  }}
                />
              </label>
              <button
                type="button"
                className={cn(BTN_GHOST, "min-h-9")}
                onClick={() => void loadHistory(historyQ)}
                disabled={historyLoading}
              >
                {historyLoading ? "Loading…" : "Search"}
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5">
                <span className={FIELD_LABEL}>Open exact receipt</span>
                <input
                  className={FIELD_INPUT}
                  value={lookupReceipt}
                  onChange={(e) => setLookupReceipt(e.target.value)}
                  placeholder="Receipt number"
                />
              </label>
              <button
                type="button"
                className={cn(BTN_GHOST, "min-h-9")}
                disabled={!lookupReceipt.trim() || pending}
                onClick={() => void openSaleFromHistory(lookupReceipt.trim())}
              >
                Open receipt
              </button>
            </div>
            {historyError ? (
              <p className="text-sm text-destructive" role="alert">
                {historyError}
              </p>
            ) : null}
            <ul className="divide-y divide-border border-y border-border text-sm">
              {history.length === 0 && !historyLoading ? (
                <li className="py-4 text-muted-foreground">
                  No POS sales yet for this store.
                </li>
              ) : (
                history.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="flex min-h-14 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                      onClick={() => void openSaleFromHistory(row.receiptNumber)}
                    >
                      <span className="min-w-0">
                        <span className="block font-medium tabular-nums text-foreground">
                          {row.receiptNumber}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {formatTimestamp(row.fulfilledAt)} ·{" "}
                          {paymentMethodLabel(row.paymentMethod)}
                          {row.customerName ? ` · ${row.customerName}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 font-medium tabular-nums text-foreground">
                        KES {formatMoney(row.grandTotal)}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
            {historyHasMore ? (
              <button
                type="button"
                className={BTN_GHOST}
                disabled={historyLoading}
                onClick={() => void loadMoreHistory()}
              >
                {historyLoading ? "Loading…" : "Load more"}
              </button>
            ) : null}
            </aside>
          </details>
        </div>
      )}
      <BarcodeCameraScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onDetected={(value) => {
          setCameraOpen(false);
          setError(null);
          setQuery(value);
          searchRef.current?.focus();
        }}
      />
    </PageScaffold>
  );
}
