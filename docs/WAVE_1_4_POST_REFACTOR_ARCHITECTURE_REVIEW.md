# BKG Stock — Wave 1.4 Post-Refactor Architecture Review

**Status:** Discovery only — no implementation in this pass.  
**Date:** 2026-09-15  
**Authority for next steps:** This document supersedes the Wave 2 proposals in `docs/COMPONENTS_AUDIT.md` where they conflict.  
**Repository source of truth:** Post–Wave 0 / Wave 1 working tree (Inventory + Product structural splits present; Wave 2 not started).

---

## Evidence discipline

Throughout this document:

| Label | Meaning |
|-------|---------|
| **Observed** | Directly present in the repository (files, imports, sizes, call sites). |
| **Inferred** | Reasonable conclusion from observed structure and domain differences. |
| **Recommended** | Proposed next action — not existing architecture. |

Recommendations are never presented as current architecture.

---

## 1. Executive Summary

**Observed:** Wave 0 inventory semantics and Wave 1 structural decomposition are present in the tree. The former P0 monoliths are gone:

| Before (audit) | After (Wave 1) |
|----------------|----------------|
| `InventoryTable.tsx` ~968 lines | Orchestrator **272** + Health / Filters / Products / Locations / StockOp |
| `ProductImportExport.tsx` ~839 lines | Shell **235** + `product-import/*` steps + hook |
| `ProductTable.tsx` ~924 lines | Orchestrator **135** + Filters / List / FormPanel + `useProductTableState` |

**Inferred:** The architecture is materially healthier. Responsibility boundaries for Inventory and Products are clear enough that further structural convergence is no longer the bottleneck.

**Recommended (verdict):** **Option C — Skip structural Wave 2.**

The smallest shared architecture BKG Stock still needs before real UI/UX implementation is **almost none beyond primitives already built**. Remaining repetition is either:

1. **False duplication** (similar JSX, different domain semantics), or  
2. **Primitive non-adoption** (`FlashMessage`, `ConfirmDialog`, tokenized feedback) that belongs in **UI/UX Phase 5**, not a new abstraction wave, or  
3. **Presentation chrome** (`LineItemEditor`, lifecycle header) better introduced when Phase 6 redesigns those surfaces.

Do not manufacture Wave 2 work to “complete” a roadmap number.

---

## 2. Current Component Architecture

### 2.1 Folder health (post–Wave 1)

| Folder | Role | Health | Notes |
|--------|------|--------|-------|
| `layout/` | Shell, nav, store context, page chrome | **Good** | Unchanged by Wave 1; Phase 4 foundation |
| `shared/` | Design-system primitives | **Good foundation, uneven adoption** | Primitives exist; Flash/Confirm largely unwired |
| `lib/ui/`, `lib/navigation/` | Tokens, formatters, pagination, nav | **Good** | Correct layer for cross-cutting presentation |
| `inventory/` | Stock ops | **Healthy after Wave 1** | Orchestrator + views; semantics in server/lib |
| `catalogue/` | Products, categories, hub, import | **Much improved** | Product list/import split; Hub still large |
| `orders/`, `purchasing/`, `transfers/` | Transactional list + detail | **Acceptable domain shells** | Repeated chrome; divergent lifecycle |
| `customers/`, `suppliers/` | Party CRUD twins | **Moderate copy-paste** | Near-identical interaction model |
| `warehouses/` | Location CRUD | **Moderate** | Same panel pattern; different fields |
| `stores/TeamTable` | Membership | **Domain-specific** | Not FormSidePanel CRUD |
| `overview/` | Operational dashboard | **Keep minimal** | Inventory snippet local; unused sections remain |
| `brand/`, `auth/`, `onboarding/` | Entry | **Good** | Out of Wave 2 scope |

### 2.2 Size ranking (current, largest domain surfaces)

| Lines | File | Classification |
|------:|------|----------------|
| **603** | `catalogue/ProductHubView.tsx` | Large multi-section detail — **not a Wave 1 failure**; different job |
| **575** | `catalogue/CategoryTable.tsx` | CRUD + hierarchy + move panel |
| **502** | `suppliers/SupplierTable.tsx` | Standard CRUD twin |
| **501** | `customers/CustomerTable.tsx` | Standard CRUD twin |
| **497** | `orders/OrderWorkspace.tsx` | List + create + line editor |
| **466** | `purchasing/PurchasingWorkspace.tsx` | Twin pattern of orders |
| **444** | `warehouses/WarehouseTable.tsx` | CRUD |
| **407** | `transfers/TransferWorkspace.tsx` | List + create (qty-only lines) |
| **391** | `catalogue/ProductFormPanel.tsx` | Extracted form chrome (create + edit panels) |
| **383** | `catalogue/product-import/useProductImportFlow.ts` | Domain import orchestration hook |
| **356** | `catalogue/useProductTableState.ts` | Product mutations + client filter/pagination |
| **347** | `purchasing/PurchaseOrderDetailView.tsx` | Detail + receive UI |
| ≤272 | Inventory orchestration and view pieces | Within healthy guideline |

**Observed:** No remaining ≥900-line UI monolith in Inventory/Products/Import.

---

## 3. Wave 1 Validation

### 3.1 Inventory (W1.1) — **boundaries clear**

| Piece | Responsibility |
|-------|----------------|
| `InventoryTable` | Page orchestration: URL filters, view toggle, feedback, compose children |
| `InventoryHealthSummary` | Metrics presentation (products vs locations) |
| `InventoryFilterBar` | View-appropriate filters; pushes URL via parent |
| `InventoryProductsView` | SKU-aggregate table (read-only ops) |
| `InventoryLocationsView` | SKU × warehouse table + row actions |
| `InventoryStockOpPanel` | Opening / receive / adjust via `FormSidePanel` |
| `inventory-types` | Shared client types for the page |
| Server + `lib/inventory/product-inventory-summary.ts` | Wave 0 semantics (aggregate vs location status) |

**Observed:** Products vs Locations are separate view components; stock ops only attach to locations. Pagination and import entry remain on the orchestrator.

**Inferred:** Further splitting the view toggle chrome out of `InventoryTable` would be cosmetic, not architectural.

### 3.2 Product import (W1.2) — **boundaries clear**

| Piece | Responsibility |
|-------|----------------|
| `ProductImportExport` | Entry buttons + panel shell + footer actions |
| `useProductImportFlow` | Phase state, API calls, profiles, failure CSV |
| Upload / Mapping / Preview / Result / FileMeta / PhaseIndicator | Declarative step UI |
| `product-import/types` | Phase + report types |

**Observed:** Mirrors inventory import’s shell + hook + steps pattern without sharing a framework.

### 3.3 Products (W1.3) — **boundaries clear**

| Piece | Responsibility |
|-------|----------------|
| `ProductTable` | Page chrome composition |
| `useProductTableState` | Filters, client pagination, draft/mode, create/edit/lifecycle mutations |
| `ProductFilters` | Search + status filter UI |
| `ProductListTable` | Table + `StatusBadge` + `RowActionsMenu` |
| `ProductFormPanel` | Create/edit `FormSidePanel` fields |
| `product-types` | Row/draft helpers + lifecycle action map |

**Observed:** Presentation components are largely declarative; mutations live in the hook.

**Inferred:** Hook length (~356) reflects catalogue domain complexity (store configs, SKU patch, lifecycle), not a failed split.

### 3.4 Wave 1 result

**Recommended:** Treat Wave 1 as **complete for structural purposes**. Do not reopen Inventory/Product decomposition unless a new responsibility appears (e.g. a third inventory view mode).

---

## 4. Repeated Pattern Inventory

### 4.1 Patterns that look alike but are **not** the same responsibility

| Surface similarity | Why it is false / weak duplication |
|--------------------|-------------------------------------|
| Order / PO / Transfer line editors | Columns differ: **unitPrice** (+ pricing resolve) vs **unitCost** vs **qty-only**; different APIs and stock consequences |
| Customer / Supplier tables | Near-identical UI, but separate resources, APIs, permissions, and future evolution (supplier purchasing vs customer sales) |
| Product list vs Inventory products view | Catalogue identity/lifecycle vs balance aggregates — must not merge |
| Product Hub inventory section vs Inventory page | Hub = product-centric summary; Inventory = operational browse/ops |
| Overview inventory snippet vs InventoryFilterBar | Overview is a **constrained operational surface**; full inventory filters would pull Overview toward a second inventory app |
| Product vs Inventory import wizards | Same phase *shape*; different commit semantics, options (AI/profiles/activate vs opening/receipt), result model |

### 4.2 Patterns with **real** shared semantics

| Pattern | Locations | Semantic equivalence |
|---------|-----------|----------------------|
| `PageScaffold` + `PageHeader` | Most workspace pages | **High** — already shared |
| `FormSidePanel` create/edit | CRUD + transactional create + imports + stock ops | **High** — already shared |
| `StatusBadge` + `lib/ui/status` | Most status columns / lifecycle headers | **High** — largely adopted |
| `TablePaginationBar` | Lists with paging | **High** — adopted on major lists |
| `SkuCombobox` | Order / PO / Transfer create lines | **High** — already shared |
| `formatMoney` / `formatQty` / `formatTimestamp` | Transactional + inventory + overview | **High** — mostly adopted; Hub local `money()` remains |
| Inline success/error `<p className="text-*-…">` | Nearly every mutating surface | **High** — should be `FlashMessage` |
| Lifecycle chrome (“Lifecycle” + `StatusBadge`) | Order / PO / Transfer detail | **High visual / medium structural** |
| Draft document create: filters → table → side panel → lines → POST | Three workspaces | **Medium** — shared *interaction shape*, divergent domain rules |
| Confirm-before-consequence | Detail lifecycle actions | **High need** — `ConfirmDialog` exists, **zero domain imports** |

### 4.3 Harmless duplication

- Local `Draft` types and empty-draft helpers per CRUD entity  
- Local `pending` / `error` / `message` / `busyId` state tuples  
- Dual create/edit `FormSidePanel` blocks with entity-specific fields  
- Per-workspace filter push to URL  

**Inferred:** These cost less than a generic CRUD framework would cost in opacity.

---

## 5. Transactional Convergence Analysis

### 5.1 Compared surfaces

- `OrderWorkspace` + `OrderDetailView`
- `PurchasingWorkspace` + `PurchaseOrderDetailView`
- `TransferWorkspace` + `TransferDetailView`

### 5.2 Shared (observed)

| Concern | Evidence |
|---------|----------|
| List + status filter + pagination | All three workspaces |
| Create draft via `FormSidePanel` | All three |
| Line editing with `SkuCombobox` + add/remove | All three |
| `StatusBadge` on list + detail | All three |
| `formatTimestamp` on created/lifecycle stamps | All three |
| Money totals on SO/PO; qty on transfer | Formatters used appropriately |
| Detail “Lifecycle” label + `StatusBadge` | Near-identical markup |
| Cancel with optional reason | All three detail views |
| Local `pending` / `error` / inline flashes | All three; **no** `FlashMessage` / `ConfirmDialog` |

### 5.3 Different (observed / inferred)

| Concern | Orders | Purchasing | Transfers |
|---------|--------|------------|-----------|
| Line draft | `skuId`, `quantity`, `unitPrice` | `skuId`, `quantityOrdered`, `unitCost` | `skuId`, `quantity` |
| Price/cost | Resolves sell price via `/api/pricing` on SKU pick | Manual unit cost | None |
| SKU options | Warehouse stock map; `inStockOnly` | Purchasable catalogue SKUs | Transfer-eligible SKUs |
| Document money | Subtotal | Ordered total | N/A |
| Lifecycle actions | Confirm (reserve) → Fulfill (issue) | Mark ordered → **partial receive editor** | Ship → Receive |
| Inventory consequence | Reserve then issue | Receipt increases on-hand | Move between warehouses |
| Permissions / APIs | `/api/orders/*` | `/api/purchasing/*` | `/api/inventory/transfers/*` |
| Unique UI | Stock-at-warehouse gate | Receive qty per line + receipt history | From/to warehouse pair |

### 5.4 LineItemEditor evaluation

**Observed:** Orders and POs use the same CSS grid (`sku | qty | money | remove`); Transfers use a labeled flex layout with qty only. Order SKU change triggers async price resolve — not a pure controlled input.

**Inferred:** A shared component that only renders “headered columns + children slots” could reduce ~40–80 lines of JSX thrice, but would not share validation, mutation, or quantity field names without becoming a framework.

| Proposal | Classification | Why |
|----------|----------------|-----|
| Shared `LineItemEditor` (slot/column chrome only) | **POSSIBLY JUSTIFIED** | Real visual repetition; safe if **presentation-only** and domain keeps field state |
| Shared line-item **state** / schema hook | **NOT JUSTIFIED** | Divergent drafts and side effects (pricing) |
| Generic transactional workspace component | **NOT JUSTIFIED** | Would hide lifecycle and inventory differences |
| Shared `DocumentLifecycleHeader` | **POSSIBLY JUSTIFIED** | Tiny, high visual equivalence; low risk if props stay dumb |
| Shared detail ActionBar | **DEFER** | Action *verbs* and consequences differ; better as Phase 5/6 layout work with `ConfirmDialog` |

**Recommended boundary if ever built:**

```
LineItemEditor (presentation)
  - column headers
  - row layout shell
  - add/remove affordances (optional)
  - does NOT own: pricing resolve, cost defaults, stock filters, API payloads
```

**Recommended timing:** Not Wave 2 now — introduce when Phase 6 redesigns create panels so layout and abstraction land together.

### 5.5 Transactional verdict

They share an **interaction shape**, not a **domain architecture**. Convergence should stop at existing primitives (`FormSidePanel`, `SkuCombobox`, `StatusBadge`, formatters) plus future Flash/Confirm adoption.

---

## 6. CRUD Convergence Analysis

### 6.1 Compared surfaces

| Component | Lines | Interaction model |
|-----------|------:|-------------------|
| `CustomerTable` | ~501 | URL filters → table → RowActions → dual FormSidePanel → archive |
| `SupplierTable` | ~502 | **Near twin** of Customer (+ `StatusBadge` column) |
| `WarehouseTable` | ~444 | Same panel pattern; different draft; no shared pagination bar usage observed |
| `CategoryTable` | ~575 | Client filter/pagination; create/edit/**move**; hierarchy |
| `TeamTable` | ~314 | Inline assign/edit; **no** FormSidePanel |
| `ProductTable` (+ splits) | orchestrated | Catalogue lifecycle + store config — heavier domain |

### 6.2 Shared UI structure vs shared domain behavior

**Observed UI structure (repeated):**

```
PageScaffold / PageHeader
  → search / status filters
  → table (+ optional RowActionsMenu)
  → TablePaginationBar (most)
  → FormSidePanel create + edit
  → local pending / error / message
```

**Observed domain behavior (not shared):**

- Customers / Suppliers: party records, archive via status PATCH, separate APIs  
- Warehouses: stock locations, status toggle semantics differ  
- Categories: parent/sort/move, product counts, client-side paging  
- Team: membership roles, self-protection rules, inline forms  
- Products: multi-endpoint save path, catalogue lifecycle actions, store enablement  

### 6.3 CRUD proposals

| Proposal | Classification | Why |
|----------|----------------|-----|
| Generic CRUD framework / DataTable | **NOT JUSTIFIED** | Violates domain clarity; design system forbids shadcn-style table kits |
| `useEntityCrudPanel` light hook | **DEFER** | Customer/Supplier twins are the only strong case; hook would still need endpoint/field injection — savings small vs opacity |
| Keep components domain-specific | **JUSTIFIED** | Clear files, separate evolution, Wave 1 already showed extract-when-monolithic works |
| Existing `FormSidePanel` + `RowActionsMenu` + pagination | **Already sufficient** | Real shared primitives |

**Conclusion:** **Keep CRUD components domain-specific.** Customer/Supplier copy-paste is real but **harmless** at current scale. Extract only if a third near-identical party entity appears or one twin becomes a monolith again.

---

## 7. Shared Primitive Adoption Audit

### 7.1 Adoption map

| Primitive | Used where (observed) | Gaps (observed) |
|-----------|----------------------|-----------------|
| `StatusBadge` | Inventory views, Products list, Categories, Suppliers, Team, transactional lists/details, Overview inventory | Customers table status styling may still be ad-hoc relative to Suppliers |
| `formatMoney` | Orders, Purchasing | **`ProductHubView` local `money()`** |
| `formatQty` | Inventory, Transfers, Overview, Detail | Good |
| `formatTimestamp` | Transactional + inventory detail + overview activity | Hub still uses `toLocaleString` locally |
| `formatDate` | Available in `lib/ui/format.ts` | Sparse domain use (acceptable) |
| `EmptyState` | Overview inventory + activity only | Most empty tables still inline copy |
| `FlashMessage` | **Only inside `ConfirmDialog`** | Domain pages use `text-rose-*` / `text-emerald-*` paragraphs |
| `ConfirmDialog` | **No domain imports** | Detail lifecycle actions fire immediately via `postAction` |
| `FormSidePanel` | Broad adoption | Good |
| `Button` / `Input` / `Select` as shared components | **Not separate components** — style constants (`BTN_*`, `FIELD_*`) | Intentional; do not invent a second button system |
| `TablePaginationBar` | Most major lists | Warehouses appears without it (all-in-memory or different paging) |
| `RowActionsMenu` | Products, Inventory locations, Customers, Suppliers | Categories/Team use inline action rows |

### 7.2 Local duplicates vs intentional locals

| Local | Semantically equivalent? | Migration? |
|-------|--------------------------|------------|
| Hub `money()` | Yes ≈ `formatMoney` | **Adopt** during Phase 5/Hub touch |
| Inline rose/emerald flashes | Yes ≈ `FlashMessage` tones | **Adopt** Phase 5 (design-system compliance) |
| Inline empty table messages | Often ≈ `EmptyState` | Adopt opportunistically; not a structural wave |
| Category/Team inline actions | Different density/model | **Remain local** |
| Inventory health metric tiles | Overview vs Inventory HealthSummary | Related but Overview must stay lighter — **do not force share** |

### 7.3 Should primitive migration be “Wave 2”?

**Recommended:** No. Treat as **UI/UX Phase 5 operational patterns** (already listed in `docs/UI_UX_ROADMAP.md`: StatusBadge/Flash/Confirm adoption). That is compliance work, not new architecture.

---

## 8. State Ownership Audit

### 8.1 `useProductTableState`

| Question | Assessment |
|----------|------------|
| Correct layer? | **Yes** — page orchestration hook beside domain components |
| Presentation declarative? | **Yes** — Filters / List / FormPanel receive props |
| Business-logic container? | **Appropriately** — catalogue mutations are domain logic, not generic CRUD |
| API isolation? | Fetch calls live in the hook (acceptable); no shared API client required yet |
| Duplicated async state? | Same pending/error pattern as other pages — **harmless** |
| Need `useCrud`? | **No** — would erase product-specific multi-call save path |

### 8.2 `useProductImportFlow` / `useInventoryImportFlow`

| Question | Assessment |
|----------|------------|
| Correct layer? | **Yes** — wizard state + API in hooks; steps declarative |
| Cross-import abstraction? | **Not needed** — different phases (`report` only on products), options, clients |
| Healthy pattern? | **Yes** — Wave 1 reference pattern |

### 8.3 Inventory / transactional state

**Observed:** `InventoryTable` keeps thin UI state (op mode, import open, flash). URL owns filters. Stock mutations live in `InventoryStockOpPanel`. Workspaces keep create-draft state locally.

**Inferred:** No sign that a generic transaction hook would improve clarity. It would centralize the wrong things (status machines that are not the same).

**Recommended:** Do **not** create a generic state framework. Prefer domain hooks only when a file owns ≥3 concerns (Wave 1 rule) and extraction clarifies reading.

---

## 9. Import Architecture Analysis

### 9.1 Comparison

| Aspect | Product import | Inventory import |
|--------|----------------|------------------|
| Shell | `ProductImportExport` | `InventoryImportPanel` |
| Hook | `useProductImportFlow` (~383) | `useInventoryImportFlow` (~218) |
| Phases | upload → map → preview → **report** | upload → map → preview |
| Options | activate, categories, enable-for-store, AI, **mapping profiles** | **defaultMode** opening/receipt |
| Commit result | Per-row succeed/fail + failure CSV download | Summary string + refresh |
| Client helpers | catalogue CSV/mapping libs | `lib/inventory/inventory-import-client.ts` |
| Phase indicator | Nearly identical JSX (+ report step) | Same visual language |

### 9.2 Direction

| Option | Classification |
|--------|----------------|
| Shared import **framework** | **NOT JUSTIFIED** |
| Keep domain-specific workflows | **JUSTIFIED** |
| Extract tiny shared primitive (e.g. `ImportPhaseIndicator`) | **DEFER / POSSIBLY** — only if a third importer appears or Phase 6 restyles both |

**Recommended:** Keep domain-specific import workflows. The structural pattern (shell + hook + steps) is already the reusable *idea*; encoding it as a framework would fight product-only features (AI, profiles, failure CSV).

---

## 10. Product Hub / Overview Analysis

### 10.1 Overview

**Observed:** `/workspace/overview` composes `OverviewAttentionSection` + `OverviewInventorySection` (+ setup checklist). `OverviewActivitySection` and `OverviewSnapshotSection` exist as components but are **not imported** by the page.

**Inferred:** Overview inventory filters/health are a **deliberate lightweight subset**, not a failed extract from Inventory.

| Question | Answer |
|----------|--------|
| Include Overview in transactional Wave 2? | **No** |
| Force-share InventoryFilterBar? | **No** — different job; risk of Overview becoming Inventory |
| Reuse StatusBadge / formatQty? | **Already does** |
| Cleanup unused Activity/Snapshot? | **DEFER** — docs/dead-code hygiene, not architecture |

### 10.2 ProductHubView

**Observed:** Multi-section product identity surface: commercial price, purchasing cost hint, inventory totals, per-warehouse balances, movements. Local `money()` and local timestamps. Own price mutation state.

**Compared to:**

| Surface | Concept |
|---------|---------|
| `ProductTable` | Catalogue list + lifecycle |
| `InventoryProductsView` | SKU aggregate balances |
| `InventoryLocationsView` | SKU × warehouse ops |

**Recommended:** Do **not** collapse these. Hub may later **compose** small presentational cells (money/qty/status) but must keep product identity, store configuration, and inventory balance as separate sections.

**Wave 2 participation:** **Out of scope** except opportunistic `formatMoney` / `FlashMessage` when Hub is visually redesigned (Phase 6).

---

## 11. Design-System Boundary

Cross-check against `docs/BKG_STOCK_DESIGN_SYSTEM.md`, `docs/BKG_STOCK_BRAND_DIRECTION.md`, `docs/UI_UX_BASELINE.md`.

### 11.1 Structural problems (architecture / consistency of *behavior chrome*)

| Issue | Type |
|-------|------|
| `ConfirmDialog` unwired on high-consequence lifecycle actions | Structural **adoption** gap (primitive exists) |
| Feedback via raw rose/emerald instead of `FlashMessage` / semantic tokens | Structural **adoption** gap + token compliance |
| Design-system *proposed* `LineItemEditor` / `DocumentLifecycleHeader` not built | Spec aspiration — **not** current debt that must be Wave 2 |
| Unused overview section components | Hygiene |

### 11.2 Visual implementation problems (later UI/UX)

| Issue | Defer to |
|-------|----------|
| Mobile nav / table responsiveness / density | Phase 7 / page redesign |
| Typography, spacing, visual hierarchy | Phase 6–7 |
| Action placement, side-panel polish, touch targets | Phase 5–7 |
| Status presentation fine-tuning | Phase 5 |
| Cardification pressure | **Reject** — design system forbids |

**Rule:** Do not mix visual redesign into architectural convergence PRs.

---

## 12. Abstraction Decision Matrix

| Pattern | Current locations | Semantic equivalence | Maintenance cost | Proposed abstraction | Decision |
|---------|-------------------|----------------------|------------------|----------------------|----------|
| StatusBadge | Broad | High | Low (already shared) | `StatusBadge` | **Already shared** — continue adopting gaps |
| Formatters | Broad; Hub local money | High | Low–Medium | `formatMoney` / `formatQty` / `formatTimestamp` | **Adopt existing** (Hub) |
| Flash feedback | Almost all mutating UIs | High | Medium (inconsistent tokens) | `FlashMessage` | **JUSTIFIED adoption** — Phase 5, not new abstraction |
| Confirmations | Detail lifecycle CTAs | High need | Medium risk if skipped | `ConfirmDialog` | **JUSTIFIED adoption** — Phase 5 |
| Empty states | Mostly inline; Overview uses primitive | Medium | Low | `EmptyState` | **Opportunistic adopt** |
| Form panels | Many domains | High (chrome) / Low (fields) | Medium | Existing `FormSidePanel` | **Keep primitive** — no further framework |
| Line items | Orders / PO / Transfers | Medium | Medium | `LineItemEditor` (slots only) | **POSSIBLY → DEFER** to Phase 6 |
| Lifecycle header | Three detail views | High visual | Low | `DocumentLifecycleHeader` | **POSSIBLY → DEFER** (tiny; optional with Phase 5 polish) |
| Transactional workspace shell | Three workspaces | Low–Medium | Would be High if forced | Generic document workspace | **NOT JUSTIFIED** |
| CRUD hooks | Customer/Supplier twins strongest | Low–Medium | Medium if generic | `useEntityCrudPanel` | **DEFER / NOT JUSTIFIED now** |
| CRUD DataTable framework | Many tables | Low (false) | High | Generic DataTable | **NOT JUSTIFIED** |
| Import flow | Product + Inventory | Medium (phases) / Low (domain) | Medium | Shared import framework | **NOT JUSTIFIED** |
| Import phase chrome | Two indicators | High visual | Low | Shared `ImportPhaseIndicator` | **DEFER** |
| Inventory filter reuse in Overview | Inventory + Overview | Low (intent differs) | Drift risk if forced | Shared FilterBar | **NOT JUSTIFIED** |
| Product Hub ↔ Inventory views | Hub / Inventory | Low (concepts differ) | High if collapsed | Shared “stock table” | **NOT JUSTIFIED** |

---

## 13. Recommended Wave 2

### Option selected: **C — Skip structural Wave 2**

**Observed rationale:** Wave 1 removed the monoliths that justified a structural program. Remaining work is primarily **adopting existing primitives** and **UI/UX implementation**, which the roadmap already schedules as Phase 5+.

### If planning needs a named “Wave 2” bucket

Call it **Wave 2′ — Primitive adoption only** (non-structural), and limit it to:

1. Replace ad-hoc success/error strips with `FlashMessage` on mutating surfaces touched next.  
2. Wire `ConfirmDialog` on high-consequence detail actions (cancel / fulfill / ship / receive / archive) with consequence copy.  
3. Replace `ProductHubView` local `money()` / ad-hoc timestamps with `formatMoney` / `formatTimestamp`.

**Explicitly exclude from any Wave 2:**

- `LineItemEditor`  
- `DocumentLifecycleHeader` (unless free during a detail redesign)  
- Generic CRUD / transaction hooks  
- Shared import framework  
- Overview/Inventory filter unification  
- Product Hub structural merge with inventory/product tables  

### Mapping to original Wave 2 proposal

| Original item | Post–Wave 1 classification |
|---------------|----------------------------|
| W2.1 Shared `LineItemEditor` | **DEFER** (possibly later with Phase 6) |
| W2.2 Shared flash/confirm adoption | **JUSTIFIED** as Phase 5 adoption — **not** new architecture |
| W2.3 Optional light CRUD hook | **NOT JUSTIFIED / DEFER** |

---

## 14. Deliberately Deferred Work

| Item | Why defer |
|------|-----------|
| LineItemEditor / lifecycle header components | Wait for visual redesign of those surfaces |
| Customer/Supplier hook extraction | Harmless duplication; preserve domain files |
| Import framework | Domain semantics diverge |
| Overview filter/table sharing with Inventory | Keeps Overview operational and minimal |
| Deleting unused Overview Activity/Snapshot | Hygiene; confirm product intent first |
| ProductHubView structural split | Size ≠ wrong architecture; split when Phase 6 redesigns Hub |
| EmptyState mass migration | Visual consistency pass, not architecture |
| Mobile/responsive/density/typography | UI/UX Phases 6–7 |
| Any API / RBAC / schema / inventory math changes under “refactor” | Hard constraint |

### UI/UX implementation later (separate track)

- Mobile navigation refinement  
- Table responsiveness and column priority  
- Spacing, typography, density, hierarchy  
- Action placement and side-panel behavior  
- Touch targets  
- Status presentation polish  
- Desktop/tablet layout tuning  
- Brand asset polish (Phase 8)

These must **not** be mixed into structural convergence unless they force a responsibility split.

---

## 15. Architectural Guardrails

Future implementation agents must follow:

1. **Architecture before code.** Do not create abstractions because JSX looks similar.  
2. **Same responsibility, semantics, lifecycle, interaction model, and likely evolution** — all required for a shared abstraction.  
3. **Prefer a clear 200-line domain component over a 50-line component behind five generics.**  
4. **Adopt existing primitives before inventing new ones** (`FlashMessage`, `ConfirmDialog`, formatters, `StatusBadge`, `FormSidePanel`).  
5. **Do not introduce** shadcn, Radix, Lucide, generic DataTable, generic CRUD, or generic transaction frameworks.  
6. **Do not cardify tables** or alter BKG Stock’s dark, table-first, cinnamon-led direction.  
7. **Do not collapse** product identity, store configuration, inventory balance, and warehouse/location into one reusable “product row” concept.  
8. **Do not change** APIs, schema, RBAC, store scoping, inventory semantics, or lifecycle rules under a UI refactor banner.  
9. **Extract domain hooks** only when a component owns multiple concerns (Wave 1 bar), not to chase line count.  
10. **Overview stays minimal and operational** — not a second Inventory or analytics dashboard.  
11. **Transactional workspaces remain domain-specific shells** that compose shared primitives.  
12. When uncertain, **document and defer** rather than abstract.

---

## 16. Final Answer

> After Wave 1, what is the smallest amount of shared architecture BKG Stock actually needs before we move into the real UI/UX implementation work?

**Answer:** The shared architecture already exists (`layout/*`, `shared/*`, `lib/ui/*`). Wave 1 made Inventory and Products legible. **No new structural shared layer is required.**

The smallest useful next step is **UI/UX Phase 5 primitive adoption** (FlashMessage + ConfirmDialog + remaining formatter gaps), then Phase 6 page redesigns — **not** a transactional/CRUD convergence wave.

---

## 17. Verification note

Inspection-only pass. Methods used:

- Glob / `find` / `wc -l` on domain component trees  
- `rg` across `components/` for primitive imports and feedback patterns  
- Direct reads of Wave 1 inventory/catalogue modules, transactional workspaces/details, CRUD tables, import hooks, Overview/Hub, and design-system docs  
- Structural diffs of Customer vs Supplier vs Warehouse signatures  
- Confirm: `ConfirmDialog` / `FlashMessage` have **no** domain import call sites outside `shared/` (ConfirmDialog self-import of FlashMessage only)

No application code was modified in this phase. No tests were required for discovery.

---

*End of Wave 1.4 architecture review.*
