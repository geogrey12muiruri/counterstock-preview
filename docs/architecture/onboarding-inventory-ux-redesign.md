# Onboarding & Inventory UX Redesign Draft

| Field | Value |
|---|---|
| **Date** | 2026-11-08 (reconciled 2026-11-09) |
| **Status** | **P0/P1 VERIFIED** — dark theme retained; P2 light theme and P3 integrity UI deferred |
| **Inputs** | Current onboarding code; inventory reliability spine; test-user feedback; reconciliation against implementation |
| **Reconciliation** | See `docs/architecture/onboarding-inventory-journey/07-p0-p1-implementation-reconciliation-report.md` |

---

## 1. Problem statement (historical)

Original first-run path landed on Warehouses after a product-only “ready” gate. Opening stock was optional and not taught. Redesign introduced Inventory landing, Stock the books, and Milestone A vs B honesty.

---

## 2. Design principles (non-negotiable)

| Principle | Meaning in practice |
|---|---|
| **One job per screen** | Each view answers one operator question. |
| **Density with hierarchy** | Tables, clear columns, quiet filters. |
| **Efficiency first** | Primary actions obvious; secondary deferred. |
| **Honesty** | Don’t claim lot/serial, valuation, or “inventory ready” / “ready to sell” until prerequisites are met. |
| **Theme** | Workspace remains **forced dark** until P2. Light professional default is deferred design intent only. |

---

## 3. Milestones (verified implementation)

| Milestone | Persisted meaning | Login / eligibility |
|---|---|---|
| **A — Workspace access** | Store exists + ≥1 active Product enabled for a store in the org | `resolveOnboardingState` → `complete`; not a stock gate |
| **B — Inventory ready** | Milestone A + ≥1 `OPENING_STOCK` for **any** enabled SKU in the store (checklist / Ready signal). Stock interstitial also requires an active Main warehouse to load context. Opening need not be on Main or the first product specifically. | **Not** required for login; checklist `stock` step tracks openings, not the skip cookie |

**Explicit skip is not Milestone B.** Skip is a journey cookie (`bkg_onboarding_stock_skipped` = organizationId) so Ready/stock interstitial can complete without claiming on-hand stock. Checklist still shows stock incomplete until real `OPENING_STOCK` exists.

Choosing “import spreadsheet” from Stock the books also sets the skip cookie so the interstitial does not loop; **inventory readiness still depends on posted openings**, not the cookie.

---

## 4. Onboarding flow (verified)

```text
Register / verify
    → Location (store + Main warehouse)
    → First product (name only → stocked Product + SKU + enable)
    → Stock the books
         • Opening qty → initializeOpeningStock (G1)
         • Import → /workspace/inventory?import=1 (sets skip cookie for journey)
         • Skip → cookie; checklist stock remains incomplete
    → Ready summary (Done / Skipped honesty)
    → /workspace/inventory
```

Existing tenants with products are **not** login-trapped into Stock the books (`complete` at product enablement).

---

## 5. Workspace IA (verified)

| Surface | Behaviour |
|---|---|
| `/workspace` | Redirects to `/workspace/inventory` |
| `WORKSPACE_BRAND_HOME` | `/workspace/inventory` |
| Stock nav order | Inventory → Transfers → Warehouses |
| Checklist | Live counts in shell header; stock = opening movements, not skip cookie |

---

## 6. Visual system

**P2 deferred.** Do not treat light-theme tokens in §6 historical notes as shipped. AppShell remains `.dark`.

---

## 7. Inventory reliability mapping (verified classification)

| Capability | Classification | Notes |
|---|---|---|
| **G1** opening exclusivity | **IMPLEMENTED AND VERIFIED** (local DB has partial unique index; code + unit/PG tests) | Migrations may still need authorize-apply on shared envs |
| **G23** durable import | **IMPLEMENTED WITH LIMITATIONS** | Code + local table present; resume UI after leave incomplete; migrate not assumed on Neon |
| **G24** warehouse deactivation | **IMPLEMENTED WITH LIMITATIONS** | Code/tests present; not day-1 onboarding |
| **G5** tracking policy honesty | **IMPLEMENTED WITH LIMITATIONS** | Policy module + form constraints; not lot/serial enforcement |
| **G26** integrity checker | **IMPLEMENTED WITH LIMITATIONS** | Read-only service/API/tests; no operator dashboard (P3) |

Do **not** claim G1–G26 as universal production guarantees without per-environment migrate verification.

---

## 8. Phased delivery (reconciled)

| Phase | Scope | Status |
|---|---|---|
| **P0** | Inventory landing; Stock nav hierarchy; brand home; Ready honesty | **Verified complete** (2026-11-09) |
| **P1** | Stock the books; Milestone A/B; skip ≠ ready; checklist live stock | **Verified complete with documented skip-cookie limits** |
| **P2** | Light workspace theme + density pass | **Deferred** |
| **P3** | Integrity entry / G26 UX polish | **Deferred** |

---

## 9. Skip persistence (actual)

| Mechanism | Detail |
|---|---|
| Cookie | `bkg_onboarding_stock_skipped` = organizationId, httpOnly, ~1 year |
| Purpose | Allow Ready after skip/import choice; avoid stock interstitial loop |
| Not used for | Checklist stock completion; Milestone B; login eligibility |
| Limits | Cleared cookies re-show stock interstitial on Ready/Stock URLs; not cross-device durable preference |

---

## 10. Success criteria (P0/P1)

- New tenant lands on Inventory, not Warehouses.  
- Opening or import is natural after first product.  
- Skip allows workspace access without false inventory-ready claims.  
- Checklist reflects persisted openings.  
- Dark theme unchanged.  
- Reliability claims match verified classifications above.

---

## 11. Non-goals (unchanged)

- Valuation / COGS UI  
- Lot/serial enforcement  
- Multi-UOM / bins  
- Crowding Overview with analytics widgets  
- P2 theme / P3 integrity dashboard in this pass  
