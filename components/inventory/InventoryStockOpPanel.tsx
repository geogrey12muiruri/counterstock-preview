"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import {
  STOCK_ADJUSTMENT_REASONS,
  adjustmentReasonLabel,
} from "@/lib/validations/inventory";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";
import { formatQty } from "@/lib/ui/format";
import type {
  InventoryRow,
  InventoryStockOpMode,
  InventoryWarehouseOption,
} from "@/components/inventory/inventory-types";

type InventoryStockOpPanelProps = {
  mode: InventoryStockOpMode | "idle";
  target: InventoryRow | null;
  /** Active warehouses for optional picker (product-originated ops). */
  warehouses?: InventoryWarehouseOption[];
  /** When true and multiple warehouses, show a warehouse select. */
  warehouseEditable?: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

/**
 * Opening / Receive / Adjust side panel.
 * Presentation + local form state only — mutations hit existing APIs.
 */
export function InventoryStockOpPanel({
  mode,
  target,
  warehouses = [],
  warehouseEditable = false,
  onClose,
  onSuccess,
  onError,
}: InventoryStockOpPanelProps) {
  const router = useRouter();
  const [qty, setQty] = useState("");
  const [adjustMode, setAdjustMode] = useState<"delta" | "setTo">("delta");
  const [reasonCode, setReasonCode] =
    useState<(typeof STOCK_ADJUSTMENT_REASONS)[number]>("COUNT");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [adjustConfirmOpen, setAdjustConfirmOpen] = useState(false);
  const [confirmFailure, setConfirmFailure] = useState<string | null>(null);
  const [warehouseId, setWarehouseId] = useState(target?.warehouseId ?? "");

  const open = mode !== "idle" && target !== null;
  const activeWarehouses = warehouses.filter((w) => w.status === "active");
  const showWarehouseSelect =
    warehouseEditable && activeWarehouses.length > 1 && mode !== "adjust";

  const selectedWarehouse =
    activeWarehouses.find((w) => w.id === warehouseId) ??
    activeWarehouses.find((w) => w.id === target?.warehouseId) ??
    null;
  const warehouseName =
    selectedWarehouse?.name ?? target?.warehouseName ?? "Warehouse";
  const effectiveWarehouseId =
    selectedWarehouse?.id ?? target?.warehouseId ?? "";

  useEffect(() => {
    if (target?.warehouseId) setWarehouseId(target.warehouseId);
  }, [target?.warehouseId]);

  function resetForm() {
    setQty("");
    setNotes("");
    setAdjustMode("delta");
    setReasonCode("COUNT");
  }

  function handleClose() {
    if (pending) return;
    setAdjustConfirmOpen(false);
    setConfirmFailure(null);
    resetForm();
    onClose();
  }

  async function runMutation(fromAdjustConfirm: boolean) {
    if (!target || mode === "idle" || !effectiveWarehouseId) return;
    setPending(true);
    setConfirmFailure(null);

    try {
      let url = "";
      let body: Record<string, unknown> = {
        warehouseId: effectiveWarehouseId,
        skuId: target.skuId,
        notes: notes.trim() || undefined,
      };

      const n = Number(qty);
      if (mode === "opening") {
        url = "/api/inventory/opening-stock";
        body = { ...body, quantity: n };
      } else if (mode === "receive") {
        url = "/api/inventory/receipts";
        body = { ...body, quantity: n };
      } else if (mode === "adjust") {
        url = "/api/inventory/adjustments";
        body = {
          ...body,
          mode: adjustMode,
          reasonCode,
          ...(adjustMode === "delta"
            ? { quantityDelta: n }
            : { countedQuantity: n }),
        };
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { error?: string; code?: string };
      if (!res.ok) {
        const errMsg = data.error ?? "Stock operation failed.";
        if (fromAdjustConfirm) {
          setConfirmFailure(errMsg);
        } else {
          onError(errMsg);
        }
        return;
      }
      setAdjustConfirmOpen(false);
      const qtyLabel = formatQty(Number(qty));
      resetForm();
      onSuccess(
        mode === "opening"
          ? `Opening stock set (${qtyLabel}). Available should now show on the list.`
          : mode === "receive"
            ? `Received ${qtyLabel}. Available updated.`
            : "Stock adjusted. Available updated.",
      );
      onClose();
      router.refresh();
    } catch {
      const errMsg = "Network error. Try again.";
      if (fromAdjustConfirm) {
        setConfirmFailure(errMsg);
      } else {
        onError(errMsg);
      }
    } finally {
      setPending(false);
    }
  }

  function submitOp(event: FormEvent) {
    event.preventDefault();
    if (!target || mode === "idle") return;
    if (mode === "adjust") {
      setConfirmFailure(null);
      setAdjustConfirmOpen(true);
      return;
    }
    void runMutation(false);
  }

  const previewAfter =
    target && mode === "adjust" && adjustMode === "delta" && qty !== ""
      ? target.quantityOnHand + Number(qty)
      : target && mode === "adjust" && adjustMode === "setTo" && qty !== ""
        ? Number(qty)
        : null;

  const adjustConfirmDescription =
    target && mode === "adjust"
      ? previewAfter != null && Number.isFinite(previewAfter)
        ? `At ${warehouseName}, SKU ${target.skuCode} on hand will change from ${formatQty(target.quantityOnHand)} to ${formatQty(previewAfter)}.`
        : `At ${warehouseName}, SKU ${target.skuCode} on hand will be updated.`
      : "";

  return (
    <>
      <FormSidePanel
        open={open}
        title={
          mode === "opening"
            ? "Set opening stock"
            : mode === "receive"
              ? "Receive stock"
              : "Adjust stock"
        }
        description={
          target
            ? mode === "opening"
              ? `Establishes the initial on-hand quantity for ${target.productName} (${target.skuCode})${showWarehouseSelect ? "." : ` at ${warehouseName}.`}`
              : mode === "receive"
                ? `Increases on-hand for ${target.productName} (${target.skuCode})${showWarehouseSelect ? ". Opening must already exist at the warehouse you choose." : ` at ${warehouseName}. Opening must already exist.`}`
                : `Changes on-hand for ${target.productName} (${target.skuCode}) at ${warehouseName}.`
            : undefined
        }
        onClose={handleClose}
        closeDisabled={pending}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={handleClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="inventory-op-form"
              className={BTN_PRIMARY}
              disabled={pending || !effectiveWarehouseId}
            >
              {pending ? "Saving…" : "Confirm"}
            </button>
          </div>
        }
      >
        <form id="inventory-op-form" className="space-y-4" onSubmit={submitOp}>
          {showWarehouseSelect ? (
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="inv-op-warehouse">
                Warehouse
              </label>
              <select
                id="inv-op-warehouse"
                className={FIELD_INPUT}
                value={effectiveWarehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                disabled={pending}
                required
              >
                {activeWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {mode === "adjust" ? (
            <div className="space-y-1.5">
              <span className={FIELD_LABEL}>How to adjust</span>
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="adjust-mode"
                    checked={adjustMode === "delta"}
                    onChange={() => setAdjustMode("delta")}
                  />
                  Change by (+/−)
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="adjust-mode"
                    checked={adjustMode === "setTo"}
                    onChange={() => setAdjustMode("setTo")}
                  />
                  Set counted quantity
                </label>
              </div>
            </div>
          ) : null}

          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="inv-op-qty">
              {mode === "adjust" && adjustMode === "delta"
                ? "Quantity change"
                : mode === "adjust"
                  ? "Counted quantity"
                  : "Quantity"}
            </label>
            <input
              id="inv-op-qty"
              className={FIELD_INPUT}
              type="number"
              required
              min={target?.quantityMode === "discrete" ? 1 : 0.0001}
              step={target?.quantityMode === "discrete" ? 1 : "any"}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              disabled={pending}
            />
            <p className="text-xs text-muted-foreground">
              {target?.unitLabel ? `Unit: ${target.unitLabel}` : null}
              {target?.quantityMode === "measured"
                ? `${target?.unitLabel ? " · " : ""}Fractional quantities allowed (max 4 decimal places).`
                : target?.quantityMode === "discrete"
                  ? `${target?.unitLabel ? " · " : ""}Whole units only.`
                  : null}
            </p>
            {previewAfter != null && Number.isFinite(previewAfter) ? (
              <p className="text-xs text-muted-foreground">
                On hand after:{" "}
                <span className="tabular-nums text-foreground">
                  {formatQty(previewAfter)}
                  {target?.unitLabel ? ` ${target.unitLabel}` : ""}
                </span>
              </p>
            ) : null}
          </div>

          {mode === "adjust" ? (
            <div className="space-y-1">
              <label className={FIELD_LABEL} htmlFor="inv-op-reason">
                Reason
              </label>
              <select
                id="inv-op-reason"
                className={FIELD_INPUT}
                value={reasonCode}
                onChange={(e) =>
                  setReasonCode(
                    e.target.value as (typeof STOCK_ADJUSTMENT_REASONS)[number],
                  )
                }
                disabled={pending}
              >
                {STOCK_ADJUSTMENT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {adjustmentReasonLabel(r)}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="space-y-1">
            <label className={FIELD_LABEL} htmlFor="inv-op-notes">
              Notes
            </label>
            <textarea
              id="inv-op-notes"
              className={`${FIELD_INPUT} min-h-[4.5rem] py-2`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={pending}
            />
          </div>
        </form>
      </FormSidePanel>

      {mode === "adjust" && target ? (
        <ConfirmDialog
          open={adjustConfirmOpen}
          title="Adjust stock?"
          description={adjustConfirmDescription}
          confirmLabel="Adjust"
          pending={pending}
          failure={confirmFailure}
          onCancel={() => {
            if (pending) return;
            setAdjustConfirmOpen(false);
            setConfirmFailure(null);
          }}
          onConfirm={() => void runMutation(true)}
        />
      ) : null}
    </>
  );
}
