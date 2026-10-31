# BKG Stock — Components Architecture Audit

**Status:** Discovery only — no implementation in this pass.  
**Date:** 2026-09-15  
**Scope:** `components/` (52 files, ~11.7k lines)

---

## 1. Executive verdict

The UI layer has a **healthy shared foundation** (layout + `shared/` primitives from Feature 5 Phase 3) and a **growing set of domain “god components”** that mix:

- page chrome / filters / tables  
- create-edit side panels  
- fetch/mutation orchestration  
- local view-models and formatting  
- multi-mode UI (list + detail + import + operations)

**Inventory was the symptom, not the only case.** Catalogue, CRUD masters, and transactional workspaces follow the same pattern at smaller scale.

**Do not mass-refactor everything at once.** Separate:

1. **Semantic correctness** (Inventory Products vs Locations) — domain correctness first  
2. **Structural decomposition** — extract hooks/steps without behavior change  
3. **Presentation convergence** — already partially done via StatusBadge / formatters  

---

## 2. Folder map

| Folder | Role | Health |
|--------|------|--------|
| `layout/` | Shell, nav, store context, page chrome | **Good** — recently refined, modular |
| `shared/` | Design-system primitives | **Good** — StatusBadge, FormSidePanel, ConfirmDialog, EmptyState, FlashMessage, SkuCombobox |
| `brand/`, `auth/`, `onboarding/` | Entry / brand | **Good** — sized appropriately |
| `inventory/` | Stock ops | **At risk** — Table monolith; Import recently split |
| `catalogue/` | Products / categories / hub / import | **At risk** — ProductTable + ProductImportExport large |
| `overview/` | Dashboard sections | **Mixed** — sectioned, but inventory snippet duplicates filter UX |
| `orders/`, `purchasing/`, `transfers/` | Transactional list + detail | **Moderate** — repeated list+panel pattern |
| `customers/`, `suppliers/`, `warehouses/`, `stores/` | CRUD tables | **Moderate** — copy-paste FormSidePanel CRUD |

---

## 3. Size ranking (largest first)

| Lines | File | Classification |
|------:|------|----------------|
| **968** | `inventory/InventoryTable.tsx` | **P0 monolith** — products/locations views, health, filters, mutations, import entry, op panel |
| **924** | `catalogue/ProductTable.tsx` | **P0 monolith** — list, filters, lifecycle, create/edit panels, client pagination |
| **839** | `catalogue/ProductImportExport.tsx` | **P0 monolith** — same pattern as pre-split inventory import |
| **603** | `catalogue/ProductHubView.tsx` | **P1 large** — multi-section detail; local `money()` still present |
| **575** | `catalogue/CategoryTable.tsx` | **P1** — CRUD + 3 side panels |
| **502** | `suppliers/SupplierTable.tsx` | **P2** — standard CRUD table |
| **501** | `customers/CustomerTable.tsx` | **P2** — nearly identical to suppliers |
| **497** | `orders/OrderWorkspace.tsx` | **P1** — list + create panel + line editor |
| **466** | `purchasing/PurchasingWorkspace.tsx` | **P1** — twin of orders |
| **444** | `warehouses/WarehouseTable.tsx` | **P2** — CRUD table |
| **407** | `transfers/TransferWorkspace.tsx` | **P1** — list + create panel |
| **379** | `shared/SkuCombobox.tsx` | **P2 shared** — complex but appropriately isolated |
| **347** | `purchasing/PurchaseOrderDetailView.tsx` | **P2** — detail + receive/cancel |
| **314** | `stores/TeamTable.tsx` | **P2** — CRUD-ish |
| **271** | `overview/OverviewInventorySection.tsx` | **P1** — dashboard inventory snippet + filters |
| ≤230 | Detail views, layout, auth, import steps | Acceptable / already split |

**Healthy threshold (guideline):** prefer ≤300 lines for domain shells; extract when a file owns ≥3 of {list, filters, form panel, mutations, secondary view mode, import}.

---

## 4. Pattern inventory

### A. Shared primitives (keep / adopt more)

Already exist and should be the default vocabulary:

- `PageScaffold`, `PageHeader`
- `FormSidePanel`, `RowActionsMenu`, `TablePaginationBar`
- `StatusBadge`, `FlashMessage`, `EmptyState`, `ConfirmDialog`
- `SkuCombobox`
- `lib/ui/format.ts`, `lib/ui/status.ts`, `lib/ui/app-shell-styles.ts`

**Debt:** many tables still use ad-hoc `text-rose` / local flashes instead of `FlashMessage`; `ConfirmDialog` is largely unwired; Product Hub still has local `money()`.

### B. “List + FormSidePanel CRUD” (repeated)

Nearly identical structure in:

- Customers, Suppliers, Warehouses, Categories, Team (variant)
- Products (heavier)

**Observed:** duplicated draft state, `pending`/`error`/`message`, fetch create/update/archive, dual create/edit panels.

**Recommendation:** later extract a thin `useEntityCrudPanel` + shared table chrome — **after** Inventory/Product import splits. Do not invent a heavy framework.

### C. “Transactional workspace” (repeated)

Orders / Purchasing / Transfers share:

- filter bar + status table  
- create draft panel with line editor + `SkuCombobox`  
- detail page with lifecycle actions  

**Recommendation:** extract shared `LineItemEditor` (headered columns) and `DocumentLifecycleHeader` — presentation-only.

### D. Spreadsheet import (two copies)

| Feature | File | State |
|---------|------|--------|
| Inventory import | Split into `import/*` + client API | **Done** (recent) |
| Product import | `ProductImportExport.tsx` (839 lines) | **Still monolithic** |

**Recommendation:** mirror inventory import structure for products.

### E. Overview / dashboard

`app/workspace/overview/page.tsx` + `components/overview/*`:

- Metrics + inventory snippet (primary surface)  
- Attention / Activity / Snapshot section files still present (may be unused or secondary)

**Risk:** Overview inventory filters duplicate Inventory page UX without sharing components — drift likely.

---

## 5. Concern matrix (what each large file owns)

| Component | UI list | Filters | Side panel | Fetch/mutations | View-model / aggregate | Import | Detail sections |
|-----------|:-------:|:-------:|:----------:|:---------------:|:----------------------:|:------:|:---------------:|
| InventoryTable | ✓ | ✓ | ✓ ops | ✓ | ✓ products/locations | ✓ entry | — |
| ProductTable | ✓ | ✓ | ✓ | ✓ | lifecycle helpers | via child | — |
| ProductImportExport | steps | — | — | ✓ | mapping/preview | ✓ | — |
| ProductHubView | — | — | price form | ✓ price | section chrome | — | ✓ |
| OrderWorkspace | ✓ | ✓ | ✓ create | ✓ | lines | — | — |
| PurchasingWorkspace | ✓ | ✓ | ✓ create | ✓ | lines | — | — |
| TransferWorkspace | ✓ | ✓ | ✓ create | ✓ | lines | — | — |
| Category/Customer/Supplier/Warehouse | ✓ | ✓ | ✓ | ✓ | drafts | — | — |
| OverviewInventorySection | snippet | ✓ | — | via page query | — | — | — |

---

## Wave 0 — Inventory Products vs Locations semantics (2026-09-15)

**Status:** Implemented (correctness pass). Wave 1.1 InventoryTable decomposition remains deferred.

### Semantics

| View | Entity | Status |
|------|--------|--------|
| Products | SKU aggregate across warehouses | Out of stock only if **aggregate available = 0** |
| Locations | SKU × warehouse | Existing Zero / Low / OK (reorder-point) |

Distribution on products: locations / stocked / zero-stock location counts.

### Metrics

Full filtered result (not page slice). Labels distinguish products vs locations vs units.

### Filters

- Locations: Zero stock, Low only (unchanged meaning)
- Products: All / Out of stock / Has zero-stock locations
- Default `includeZero=true` on first Locations visit preserved (Opening accessibility)

### Code

- `lib/inventory/product-inventory-summary.ts` (+ tests)
- `listInventoryProductSummaries` + metrics on `listInventoryBalances`
- Inventory page loads by `view=` query param

---


### Wave 0 — Correctness (before more polish)

| ID | Item | Why |
|----|------|-----|
| W0.1 | Inventory Products vs Locations **semantic model** | Mixed status/filter/count scopes (user-reported) |
| W0.2 | Health metrics scoped to full filtered set, not page slice | Misleading 795 vs 2 products |

### Wave 1 — Structural splits (behavior-preserving)

| ID | Item | Target shape |
|----|------|----------------|
| W1.1 | `InventoryTable` decomposition | `InventoryHealthSummary`, `InventoryFilterBar`, `InventoryProductsView`, `InventoryLocationsView`, `InventoryStockOpPanel`, `lib/inventory/product-inventory-summary.ts` (+ tests) |
| W1.2 | `ProductImportExport` split | Mirror `inventory/import/*` |
| W1.3 | `ProductTable` split | `ProductFilters`, `ProductListTable`, `ProductFormPanel`, `useProductTableState` |

### Wave 2 — Transactional / CRUD convergence

| ID | Item |
|----|------|
| W2.1 | Shared `LineItemEditor` for Orders / PO / Transfers |
| W2.2 | Shared flash/confirm adoption on detail actions |
| W2.3 | Optional light CRUD hook for Customer/Supplier twins |

### Wave 3 — Overview cohesion

| ID | Item |
|----|------|
| W3.1 | Reuse Inventory filter/table primitives in Overview snippet (or thin wrapper) |
| W3.2 | Delete or clearly gate unused overview section components |
| W3.3 | Keep Overview minimal: metrics card + inventory surface (product decision already leaning this way) |

---

## 7. What NOT to do

- Do not rewrite all tables into a generic DataTable framework.  
- Do not introduce shadcn/Radix solely for structure.  
- Do not mix semantic Inventory fixes with visual redesign in one PR.  
- Do not “cardify” lists while cleaning structure.  
- Do not change APIs/RBAC/stock math under a refactor banner.

---

## 8. Recommended next implementation (single next step)

After this discovery is accepted:

**Next:** Wave 0 (Inventory Products/Locations semantics + metric scope)  
**Then:** Wave 1.1 (`InventoryTable` split)  
**Then:** Wave 1.2 (`ProductImportExport` split — same pattern as inventory import)

Customers / Purchasing / Orders are **structurally repetitive but not yet critical monoliths**; schedule them after Inventory + Product import.

---

## 9. Healthy reference examples (preserve)

- `layout/WorkspaceNav.tsx`, `StoreContextBlock.tsx`, `AppSidebar.tsx`  
- `shared/*` primitives  
- `inventory/import/*` post-split pattern  
- Detail views under ~350 lines (Transfers/Orders) as acceptable until ConfirmDialog wiring  

---

*This audit is the discovery gate before further component refactors.*
