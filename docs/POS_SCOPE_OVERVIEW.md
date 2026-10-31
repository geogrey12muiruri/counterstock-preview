# POS scope overview

**Audience:** Internal product / engineering.  
**Purpose:** Capability map for Counterstock POS (till), using a retail POS feature vocabulary (inspired by Odoo POS marketing) as a checklist — **not** a parity commitment or build backlog.  
**Hardening SoT:** [`POS_PHASE1.md`](./POS_PHASE1.md). New retail depth needs a new phase brief; do not silently expand Phase 1.

---

## 1. Positioning

| Principle | Reality |
|-----------|---------|
| Surface | Browser till at `/workspace/till` (`TillWorkspace`) — not a separate POS app |
| Sale model | `SalesOrder` with `channel = POS`, status `FULFILLED` on complete |
| Stock & price | Shared inventory engine + `StoreSkuSellPrice` (server-authoritative at checkout) |
| Tenancy | Active store lens; org → store → warehouse boundaries preserved |
| Reference product | Odoo (and similar ERPs) supply **vocabulary** only |

**Expected Phase 1 outcome:** Reliable, auditable counter checkout with receipt history/reprint and Orders visibility — ready for later client-specific retail depth without architectural rework.

---

## 2. Current surface (Phase 1 — largely landed)

What operators can do today:

- One clear web UI usable on PC and tablet browsers (Chrome / Firefox / Safari class)
- Product search by name / SKU code; cart with integer quantities
- Optional customer on the sale (walk-in default); no create-customer on till
- Order-level monetary discount; cash tender with change; `MOBILE_MONEY` / `CARD` as reference + optional payment reference (no gateway / STK)
- Idempotent checkout (retries / double-complete do not double-stock)
- On-screen receipt, print, recent POS history, lookup by receipt number, reprint
- POS rows visible in Orders (read-only lifecycle — no confirm/fulfill/cancel)
- Stock decrements through the same reserve/consume path as other sales
- Overview sales pulse includes till activity where wired

Tag legend used below:

| Tag | Meaning |
|-----|---------|
| **Now** | Shipped or Phase 1 complete |
| **Partial** | Exists elsewhere in the product, or thin till coverage — not full retail POS depth |
| **Near** | Sensible next phase candidate (needs brief + BDs where noted) |
| **Later / Out** | Not near-term; large bet, wrong shape, or explicitly non-claim |

---

## 3. Explicit non-claims (demos & sales)

Align with [`CLIENT_DEMO_WALKTHROUGH.md`](./CLIENT_DEMO_WALKTHROUGH.md):

- No automated M-Pesa STK Push or card terminal SDK
- No returns / refunds / voids / exchanges
- No barcode database (keyboard-wedge “scan” ≈ SKU code search)
- No fractional / metre / weigh-scale sell units
- No dedicated cashier-only role (OPERATOR is broad; BD-6 open)
- No multi-till register sessions / cash-up
- No offline POS mode
- No loyalty points, eWallet, gift-card product, self-service kiosk, or prep display

---

## 4. Capability map

### 4.1 Interface & devices

| Capability | Tag | Notes |
|------------|-----|--------|
| Intuitive single interface | **Now** | One till workspace |
| Browser / any OS with modern browser | **Now** | Web app; no native install |
| PC and tablet compatible | **Now** | Responsive browser; not industrial-terminal firmware |
| Quick search (products / customers) | **Now** / **Partial** | Products on till; customers via select list (not free-text CRM search) |
| Connect barcode scanners | **Partial** / **Near** | USB/HID scanners that type into search work as SKU code; no barcode entity / nomenclature |
| Connect payment terminals | **Later / Out** | Reference payment methods only |
| Connect cash registers / drawer drivers | **Later / Out** | No hardware integration layer |
| Offline mode (sell + close session offline) | **Later / Out** | Large architectural bet; online-first |

### 4.2 Payments

| Capability | Tag | Notes |
|------------|-----|--------|
| Cash | **Now** | Tender + change |
| Credit / debit (external terminal) | **Partial** | `CARD` + optional reference; no terminal protocol |
| Mobile money | **Partial** | `MOBILE_MONEY` + reference; STK = BD-5 / Near if chosen |
| Checks / arbitrary extra methods | **Later / Out** | Not in schema |
| Bill splitting / multi-tender | **Near** | Phase 1 non-goal; payment line table |
| Currency rounding to smallest denom | **Partial** | Money rounding in checkout; not a till “rounding method” product |
| Offline payment sync | **Later / Out** | Depends on offline |
| Customer tips | **Later / Out** | |
| Credit limits / partner warnings | **Later / Out** | |
| Prevent cash method reuse across POS | **Later / Out** | No multi-register cash journal model yet |

### 4.3 Invoicing, B2B, accounting

| Capability | Tag | Notes |
|------------|-----|--------|
| Attach customer to sale | **Now** | Optional; store-scoped |
| Generate / print tax invoices from till | **Partial** / **Near** | Receipt print **Now**; formal invoice path is counter/orders-adjacent — link if B2B requires |
| Register VAT on customer for invoices | **Partial** | Customer master may hold tax IDs where modelled; not a till-first flow |
| Direct accounting / GL posting | **Later / Out** | Ops money trail + exports elsewhere; not embedded GL |
| Franchise central accounting | **Later / Out** | Multi-store ops exist; not a franchise POS product |

### 4.4 Checkout

| Capability | Tag | Notes |
|------------|-----|--------|
| Prices from store price list | **Now** | Server authority; client unit price ignored |
| Order-level discount (amount) | **Now** | Policy / caps = BD-1 |
| % discount / line discount / promos | **Near** | No promo engine in Phase 1 |
| Cashier price override | **Near** | Forbidden by default until BD-2 |
| Parallel / held orders | **Near** | Single cart today |
| Customized receipt marketing footer | **Near** | Functional receipt **Now** |
| Weighing at counter (scale) | **Later / Out** | Hardware + fractional qty |
| Multi-step checkout (order here, pay there) | **Later / Out** | |
| Sell on the move (tablet) | **Now** | Same web till on tablet browser |
| Dynamic barcodes (price/weight/loyalty embed) | **Later / Out** | |

### 4.5 Store management

| Capability | Tag | Notes |
|------------|-----|--------|
| Order / receipt history | **Now** | Till history + Orders; receipt lookup |
| Search history (customer, product, cashier, date) | **Partial** | Receipt # / light query; not full cashier/product facet search |
| Daily sales by payment type | **Partial** / **Near** | Overview sales pulse **Partial**; dedicated daily tender report **Near** |
| Cashier accounts / badge / PIN | **Partial** / **Near** | Org users + RBAC **Partial**; badge/PIN till lock **Near** (BD-6) |
| Cash flows / end-of-day cash-up | **Near** | Till sessions = Phase 1 non-goal → next retail phase |
| Stock & inventory integration | **Now** | Shared engine; real-time on-hand/available in search |
| Multi-location / multi-shop | **Now** | Store switch; no cross-store single till session |
| Franchise pre-config / central stock | **Partial** | Multi-store org **Partial**; not franchise pack |
| Self-service kiosk | **Later / Out** | |
| Preparation display | **Later / Out** | F&B-oriented |

### 4.6 Customer loyalty & pricing programs

| Capability | Tag | Notes |
|------------|-----|--------|
| Frontend customer registration on till | **Near** | Select existing **Now**; create on till not required in Phase 1 |
| Identify customer (search / loyalty barcode) | **Partial** | Select list **Now**; loyalty card barcode **Later** |
| Customer / seasonal discount programs | **Near** | Manual order discount **Now** |
| Loyalty points / rewards | **Later / Out** | |
| eWallet top-up / refund credit | **Later / Out** | |
| Pricelists (eat-in, qty breaks, POS-specific rules) | **Partial** / **Near** | Per-store sell price **Now**; rule engine **Near**/Later |
| Gift cards | **Later / Out** | |

### 4.7 Products

| Capability | Tag | Notes |
|------------|-----|--------|
| Product categories | **Partial** | Catalogue hierarchy; till search not category browser-first |
| Product search (name / code / description) | **Now** | Name / code; description depth depends on search API |
| Units of measure / pack sell | **Near** | Integer qty only (BD-4); UoM = Phase 1 non-goal |
| Multiple barcodes / nomenclatures | **Near** | SKU code as scan key **Partial** |
| Product variants | **Partial** / **Near** | Catalogue may grow; till sells SKUs as configured |
| Availability / OOS at POS | **Now** / **Partial** | Available qty in search; sellability gates; no fancy OOS merchandising UI |
| Must-weigh products | **Later / Out** | |
| Ship later from till | **Later / Out** | Counter/orders path for delayed fulfillment |
| Gift card product | **Later / Out** | |

---

## 5. Theme summary

| Theme | Now | Near (candidate) | Later / Out |
|-------|-----|------------------|---------------|
| Interface / devices | Web till, search, browser PC/tablet | Touch density; barcode-as-SKU polish | Native drivers; industrial firmware; offline |
| Payments | Cash + MM/CARD reference | Split tender; stronger M-Pesa (BD-5) | Terminal SDK; checks; tips; eWallet |
| Checkout | Single cart; order discount; server prices | Held orders; % / line discount; roles (BD-1/6) | Multi-station pay; scales; dynamic barcodes |
| Offline | — | — | Full offline session |
| Invoicing / accounting / B2B | Customer on sale; receipt | POS→formal invoice if needed | Embedded GL |
| Store ops | History, reprint, overview hooks | Daily by tender; cash-up / sessions | Franchise POS product; kiosk; prep display |
| Stock | Real-time shared inventory | — | Separate POS stock system |
| Loyalty / pricelists / gifts | Store prices; optional customer | Simple discount rules; create customer on till | Points; eWallet; eat-in pricelist engine; gift cards |
| Products | Search; catalogue categories; availability | Barcode entity; UoM (BD-4); variants | Weigh hardware; ship-later from till |

---

## 6. Open business decisions

Do not implement behaviour that assumes these are settled. Details live in [`POS_PHASE1.md`](./POS_PHASE1.md) §5:

| ID | Topic |
|----|--------|
| **BD-1** | Zero-total / 100% discount policy |
| **BD-2** | Cashier price overrides |
| **BD-3** | Returns / refunds at go-live |
| **BD-4** | Integer-only quantities vs measurable products |
| **BD-5** | M-Pesa reference-only vs STK |
| **BD-6** | OPERATOR vs dedicated cashier / manager |

---

## 7. How to use this document

1. **Scope conversations** — Point stakeholders at **Now** vs **Near** vs **Later / Out**; refuse “Odoo has X so we must” without a phase brief.
2. **Demos** — Claim only **Now** / honest **Partial**; keep §3 non-claims.
3. **Engineering** — Phase 1 hardening remains authoritative for integrity, idempotency, and non-goals. Promote a **Near** item only via a dated phase doc (acceptance + schema + RBAC), not drive-by till features.
4. **Related** — [`POS_PHASE1.md`](./POS_PHASE1.md), [`PRICING_PHASE1.md`](./PRICING_PHASE1.md), [`RBAC.md`](./RBAC.md), [`CLIENT_DEMO_WALKTHROUGH.md`](./CLIENT_DEMO_WALKTHROUGH.md).
