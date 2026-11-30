"use client";

import type { Dispatch, FormEvent, SetStateAction } from "react";
import { FlashMessage } from "@/components/shared/FlashMessage";
import { FormSidePanel } from "@/components/shared/FormSidePanel";
import type {
  CategoryOption,
  ProductDraft,
  ProductFormMode,
  ProductRow,
} from "@/components/catalogue/product-types";
import {
  BTN_GHOST,
  BTN_PRIMARY,
  FIELD_INPUT,
  FIELD_LABEL,
} from "@/lib/ui/app-shell-styles";

type ProductFormPanelProps = {
  mode: ProductFormMode;
  canWrite: boolean;
  draft: ProductDraft;
  setDraft: Dispatch<SetStateAction<ProductDraft>>;
  categories: CategoryOption[];
  editing: ProductRow | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (e: FormEvent) => void;
  onSaveEdit: (e: FormEvent) => void;
};

function ProductFormFields({
  mode,
  draft,
  setDraft,
  categories,
  pending,
  skuLocked = false,
}: {
  mode: ProductFormMode;
  draft: ProductDraft;
  setDraft: Dispatch<SetStateAction<ProductDraft>>;
  categories: CategoryOption[];
  pending: boolean;
  skuLocked?: boolean;
}) {
  return (
    <>
      <div className="sm:col-span-2 space-y-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
          Catalogue identity
        </p>
        <p className="text-xs text-muted-foreground">
          Global product record. SKU is the inventory identity used later in stock.
        </p>
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label className={FIELD_LABEL} htmlFor="p-name">
          Name
        </label>
        <input
          id="p-name"
          required
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          className={FIELD_INPUT}
          disabled={pending}
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label className={FIELD_LABEL} htmlFor="p-desc">
          Description / specification
        </label>
        <input
          id="p-desc"
          value={draft.description}
          onChange={(e) =>
            setDraft((d) => ({ ...d, description: e.target.value }))
          }
          className={FIELD_INPUT}
          disabled={pending}
        />
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-brand">
          Brand
        </label>
        <input
          id="p-brand"
          value={draft.brand}
          onChange={(e) => setDraft((d) => ({ ...d, brand: e.target.value }))}
          className={FIELD_INPUT}
          disabled={pending}
          placeholder="Optional"
        />
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-unit">
          Unit label
        </label>
        <input
          id="p-unit"
          value={draft.unitLabel}
          onChange={(e) =>
            setDraft((d) => ({ ...d, unitLabel: e.target.value }))
          }
          className={FIELD_INPUT}
          disabled={pending}
          placeholder="pcs, m, box…"
        />
      </div>
      <div className="space-y-1.5 sm:col-span-2">
        <label className={FIELD_LABEL} htmlFor="p-qty-mode">
          Quantity mode
        </label>
        <select
          id="p-qty-mode"
          value={draft.quantityMode}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              quantityMode: e.target.value as ProductDraft["quantityMode"],
              unitLabel:
                d.unitLabel ||
                (e.target.value === "measured" ? "m" : "pcs"),
            }))
          }
          className={FIELD_INPUT}
          disabled={pending}
        >
          <option value="discrete">Discrete — whole units (switches, taps)</option>
          <option value="measured">Measured — fractional (cable, pipe)</option>
        </select>
        <p className="text-xs text-muted-foreground">
          Sell unit matches stock unit. No automatic pack or length conversion.
        </p>
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-sku">
          SKU {mode === "create" ? "(optional — auto if blank)" : ""}
        </label>
        <input
          id="p-sku"
          value={draft.skuCode}
          onChange={(e) =>
            setDraft((d) => ({ ...d, skuCode: e.target.value }))
          }
          className={FIELD_INPUT}
          disabled={pending}
          readOnly={skuLocked}
          aria-describedby={skuLocked ? "p-sku-locked" : undefined}
          placeholder="PRD-EXAMPLE"
        />
        {skuLocked ? (
          <p id="p-sku-locked" className="text-xs text-muted-foreground">
            Locked: this SKU has been used in stock or documents.
          </p>
        ) : null}
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-type">
          Type
        </label>
        <select
          id="p-type"
          value={draft.type}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              type: e.target.value as ProductDraft["type"],
              trackingPolicy:
                e.target.value === "non_stocked" ? "none" : d.trackingPolicy,
            }))
          }
          className={FIELD_INPUT}
          disabled={pending}
        >
          <option value="stocked">stocked</option>
          <option value="non_stocked">non_stocked</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-cat">
          Category
        </label>
        <select
          id="p-cat"
          value={draft.categoryId}
          onChange={(e) =>
            setDraft((d) => ({ ...d, categoryId: e.target.value }))
          }
          className={FIELD_INPUT}
          disabled={pending}
        >
          <option value="">— None —</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <label className={FIELD_LABEL} htmlFor="p-track">
          Tracking policy
        </label>
        <select
          id="p-track"
          value={draft.trackingPolicy}
          onChange={(e) =>
            setDraft((d) => ({
              ...d,
              trackingPolicy: e.target
                .value as ProductDraft["trackingPolicy"],
            }))
          }
          className={FIELD_INPUT}
          disabled={pending || draft.type === "non_stocked"}
        >
          <option value="none">None</option>
          {/* G5 Option B: visible but not selectable until enforcement ships. */}
          <option value="lot" disabled>
            Lot (not available yet)
          </option>
          <option value="serial" disabled>
            Serial (not available yet)
          </option>
        </select>
        {draft.trackingPolicy === "lot" || draft.trackingPolicy === "serial" ? (
          <p className="text-xs text-muted-foreground">
            This product is marked {draft.trackingPolicy}, but lot/serial
            inventory is not enforced yet. Choose None to clear the setting, or
            leave it unchanged.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Lot and serial tracking are not available yet.
          </p>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={draft.isSellable}
          onChange={(e) =>
            setDraft((d) => ({ ...d, isSellable: e.target.checked }))
          }
          disabled={pending}
        />
        Sellable
      </label>
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={draft.isPurchasable}
          onChange={(e) =>
            setDraft((d) => ({ ...d, isPurchasable: e.target.checked }))
          }
          disabled={pending}
        />
        Purchasable
      </label>
    </>
  );
}

function StoreConfigFields({
  draft,
  setDraft,
  pending,
}: {
  draft: ProductDraft;
  setDraft: Dispatch<SetStateAction<ProductDraft>>;
  pending: boolean;
}) {
  return (
    <div className="sm:col-span-2 mt-2 space-y-3 border-t border-border pt-4">
      <div className="space-y-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
          This store
        </p>
        <p className="text-xs text-muted-foreground">
          Store enablement and planning hints — not physical stock quantities.
          Stock lives under Inventory by warehouse.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) =>
              setDraft((d) => ({ ...d, enabled: e.target.checked }))
            }
            disabled={pending}
          />
          Enabled for store
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={draft.salesEnabled}
            onChange={(e) =>
              setDraft((d) => ({ ...d, salesEnabled: e.target.checked }))
            }
            disabled={pending}
          />
          Sales enabled
        </label>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={draft.purchasingEnabled}
            onChange={(e) =>
              setDraft((d) => ({ ...d, purchasingEnabled: e.target.checked }))
            }
            disabled={pending}
          />
          Purchasing enabled
        </label>
        <div className="space-y-1.5">
          <label className={FIELD_LABEL} htmlFor="p-rop">
            Reorder point (hint)
          </label>
          <input
            id="p-rop"
            type="number"
            min={0}
            step="any"
            value={draft.reorderPoint}
            onChange={(e) =>
              setDraft((d) => ({ ...d, reorderPoint: e.target.value }))
            }
            className={FIELD_INPUT}
            disabled={pending}
          />
        </div>
        <div className="space-y-1.5">
          <label className={FIELD_LABEL} htmlFor="p-roq">
            Reorder qty (hint)
          </label>
          <input
            id="p-roq"
            type="number"
            min={0}
            step="any"
            value={draft.reorderQuantity}
            onChange={(e) =>
              setDraft((d) => ({ ...d, reorderQuantity: e.target.value }))
            }
            className={FIELD_INPUT}
            disabled={pending}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Create / edit product side panels — presentation only; mutations via callbacks.
 */
export function ProductFormPanel({
  mode,
  canWrite,
  draft,
  setDraft,
  categories,
  editing,
  pending,
  error,
  onClose,
  onCreate,
  onSaveEdit,
}: ProductFormPanelProps) {
  return (
    <>
      <FormSidePanel
        open={canWrite && mode === "create"}
        title="New product"
        description="Create → activate → set opening stock → sell. Only active products can take stock in."
        onClose={onClose}
        closeDisabled={pending}
        footer={
          <>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="product-create-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending
                ? "Creating…"
                : draft.activateOnCreate
                  ? "Create & activate"
                  : "Create as draft"}
            </button>
          </>
        }
      >
        <form
          id="product-create-form"
          onSubmit={onCreate}
          className="grid gap-3 sm:grid-cols-2"
        >
          <ProductFormFields
            mode={mode}
            draft={draft}
            setDraft={setDraft}
            categories={categories}
            pending={pending}
          />
          <label className="flex items-start gap-2 text-sm text-muted-foreground sm:col-span-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={draft.activateOnCreate}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  activateOnCreate: e.target.checked,
                }))
              }
              disabled={pending}
            />
            <span>
              <span className="font-medium text-foreground">
                Activate when creating
              </span>
              <span className="mt-0.5 block text-xs">
                Required before Set opening, receive, or sell. Leave unchecked
                only when you still need to review the draft.
              </span>
            </span>
          </label>
          {error && mode === "create" ? (
            <FlashMessage tone="danger" className="sm:col-span-2">
              {error}
            </FlashMessage>
          ) : null}
        </form>
      </FormSidePanel>

      <FormSidePanel
        open={canWrite && mode === "edit" && editing !== null}
        title={editing ? `Edit ${editing.name}` : "Edit product"}
        description={
          editing
            ? `Lifecycle: ${editing.status} · SKU ${editing.skuCode}. Store fields below are enablement — not stock.`
            : undefined
        }
        onClose={onClose}
        closeDisabled={pending}
        footer={
          <>
            <button
              type="button"
              className={BTN_GHOST}
              disabled={pending}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form="product-edit-form"
              className={BTN_PRIMARY}
              disabled={pending}
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        {editing ? (
          <form
            id="product-edit-form"
            onSubmit={onSaveEdit}
            className="grid gap-3 sm:grid-cols-2"
          >
            <ProductFormFields
              mode={mode}
              draft={draft}
              setDraft={setDraft}
              categories={categories}
              pending={pending}
              skuLocked={editing?.skuLocked ?? false}
            />
            <StoreConfigFields
              draft={draft}
              setDraft={setDraft}
              pending={pending}
            />
            {error && mode === "edit" ? (
              <FlashMessage tone="danger" className="sm:col-span-2">
                {error}
              </FlashMessage>
            ) : null}
          </form>
        ) : null}
      </FormSidePanel>
    </>
  );
}
