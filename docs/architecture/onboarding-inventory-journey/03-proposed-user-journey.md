# 03 — Proposed User Journey

Design only — **not authorized for implementation**. Preserves Product/Service split, `applyStockChange`, G1, and G23 decisions.

Theme: keep current dark workspace (theme pass deferred). Principles: business concepts, no repetition, scenario branches, integrity, recovery, meaningful completion.

---

## 1. Milestones (persisted meaning)

| Milestone | Persisted meaning | User-facing |
|---|---|---|
| **M0 Account** | User active + Org active + OWNER | “Account verified” |
| **M1 Location** | ≥1 Store + ≥1 active warehouse | “You have a place that holds stock” |
| **M2 Catalogue seed** | ≥1 active Product enabled for store **or** successful catalogue import (≥1 enabled) | “You have products to stock” |
| **M3 Stock truth** | ≥1 OPENING_STOCK for an enabled SKU in that store **or** explicit skip recorded for setup guide | “Books match the shelf (or you chose to start empty)” |
| **M4 Ops ready** | M3 + (optional) sell price for POS | “You can sell / receive / adjust” |

Today: login completion ≈ M2. Proposed: celebrate M2, **guide** M3, never claim M4 without stock or explicit empty-start.

Do **not** invent DB fields in this proposal unless PO requires durable skip; prefer live checklist + existing movements.

---

## 2. Primary path (new single-location shop)

```mermaid
flowchart TD
  R[Register] --> V[Verify email]
  V --> W[Welcome: where stock lives]
  W --> L[Create location]
  L --> P{How will you add products?}
  P -->|One or few| FP[Name first product - show SKU]
  P -->|Spreadsheet catalogue| CI[Catalogue import - future/existing module]
  FP --> S{How will you set on-hand?}
  CI --> S
  S -->|Type qty| OS[Opening for first SKU on Main]
  S -->|Stock spreadsheet| IMP[Import opening stock]
  S -->|Start empty| SK[Explicit skip - checklist incomplete]
  OS --> RD[Ready summary]
  IMP --> RD
  SK --> RD
  RD --> INV[Land Inventory]
```

### Screen intents

1. **Welcome** — One sentence: stock is held in a location; Main stock area is created with the location.  
2. **Location** — Name only; confirm “Main” created. No warehouse admin tour.  
3. **Catalogue choice** — Manual first product **or** catalogue import (if available). Manual path shows **generated SKU** after create.  
4. **Stock choice** — Opening qty (preselect Main) · Import openings · Start without stock.  
5. **Ready** — Three lines: Location / Products / On-hand (Done | Skipped). CTA: Open inventory.  
6. **Inventory** — Checklist if M3 incomplete; import available.

---

## 3. Alternative scenarios

### A. Single warehouse + small catalogue
Primary path. Import optional.

### B. Spreadsheet catalogue + opening stock
1. M1 location.  
2. Catalogue import (products/SKUs/prices) — **not** stock import.  
3. Stock import with columns `warehouse,sku,quantity,mode=opening` (or single-WH default).  
4. Unknown SKUs never auto-created by stock import.

### C. Multi-warehouse go-live
1. Location + Main.  
2. Optionally add warehouses under Stock → Warehouses **before** opening import.  
3. Stock import **requires** warehouse column; no silent default.  
4. One opening row per warehouse×SKU; separate receipt batch later.

### D. Catalogue exists, zero balances
Skip product step (already M2). Enter via checklist “Set stock” → import openings or per-SKU opening. G1 enforced.

### E. Balances exist, add more
Import **receipt** mode only for WH×SKU with opening; or use Receive UI. Duplicate opening → explicit business failure (keep G1).

---

## 4. Import sub-journey (proposed UX on current G23 engine)

```mermaid
flowchart LR
  U[Upload CSV] --> C{Single active WH and no warehouse column?}
  C -->|Yes| D[Preselect Main - show banner]
  C -->|No| M[Map warehouse + sku + qty]
  D --> V[Validate refs in preview]
  M --> V
  V --> P[Preview posted intent: opening vs receive]
  P --> X[Commit with submissionKey]
  X --> R[Results: posted / failed / retry]
  R -->|PARTIAL| T[Retry eligible rows]
  R -->|Leave| L[Recent imports list to resume]
```

### Rules (unchanged engine)

- Commit only via opening/receipt commands.  
- No product create/update.  
- G23: warn identical content; PARTIAL retry; OPENING_ALREADY_SET terminal for row; 30-day payload.  
- Fix `defaultMode` so UI matches behavior.  
- Quantities: accept scale-valid numbers; enforce discrete/measured per SKU at resolve.

### Spreadsheet education

Offer downloadable **stock** template (warehouse, sku, quantity, notes, mode) and state clearly that catalogue columns are ignored. Link to catalogue import if that module is the path for name/price/reorder sheets.

---

## 5. Defaults and anti-repetition

| Already known | Proposed default |
|---|---|
| One active warehouse | Pre-fill warehouse for single-SKU opening form and import |
| First product SKU | Pre-select on stock step; show code for spreadsheet |
| Store cookie | Keep; never trust as auth |
| Import from onboarding | Open panel with `mode=opening` default and single-WH banner |

---

## 6. Validation & failure states (user language)

| Failure | User sees | Next |
|---|---|---|
| SKU not found | “No product with this code — add it in Products first” | Fix sheet or catalogue |
| Warehouse not found | “No stock area with this name” | Fix name/code or create WH |
| Opening already set | “Opening already recorded — use Receive for more stock” | Change mode or remove row |
| Receipt before opening | “Set opening stock before receiving” | Opening import/UI first |
| Duplicate rows in file | “Same product listed twice for one location” | Deduplicate |
| Network mid-commit | “Upload interrupted — retry safely” | Same submission key / resume batch |
| Partial batch | “Some lines saved; fix and retry the rest” | Results + retry |

---

## 7. Recovery & resumption

| Event | Behavior |
|---|---|
| Browser close mid-onboarding | Resume from `resolveOnboardingState` (stores/products) |
| Close mid-import after PARTIAL | **Resume from Inventory → Recent imports** (proposed UI on G23 APIs) |
| Skip stock | Checklist incomplete; Ready shows Skipped; no false “inventory ready” |
| Clear cookies | May re-show stock interstitial; checklist still truthful via movements |

---

## 8. Completion criteria

| Claim | Allowed when |
|---|---|
| “You’re ready to explore the workspace” | M2 |
| “On-hand stock is set” | ≥1 OPENING_STOCK for store |
| “You chose to start without stock” | Explicit skip + checklist stock open |
| “Ready to sell stocked items” | M3 + sell price (Till) — outside minimal onboarding unless PO expands |

Do not mark setup complete merely because screens were visited.

---

## 9. What this proposal deliberately does not do

- Light theme (deferred).  
- Stock import creating products.  
- Weakening G1 or bypassing `applyStockChange`.  
- Treating Services as stock.  
- New idempotency schemes beyond G23.  
- Forcing every tenant through multi-warehouse training.
