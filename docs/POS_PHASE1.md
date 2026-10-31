# POS Phase 1 — Hardening (Engineering Authorization)

**Status:** Phase 1 hardening implementation in progress / landing.  
**Baseline:** Technical discovery accepted (existing `SalesOrder` aggregate + shared inventory engine).  
**Date context:** 2026-10-30.

This document is the Phase 1 source of truth for scope, authority rules, open business decisions, and acceptance. It does **not** approve deferred retail capabilities (returns, UoM, serials, split tender, till sessions, STK Push).

---

## 1. Approved direction

| Do | Do not |
|----|--------|
| Extend existing till (`/workspace/till`, `server/pos/*`) | Introduce a separate POS application |
| Keep POS as `SalesOrder` with `channel = POS`, status `FULFILLED` | Duplicate inventory write paths |
| Reuse `reserveQuantity` / `consumeReservedStock` / `SALE` | Redesign counter-order DRAFT→CONFIRMED→FULFILLED |
| Preserve org → store → warehouse boundaries | Refactor unrelated modules |
| Add only justified schema (idempotency) | Remove existing functionality |
| Gate completion on automated acceptance tests | Claim “done” without tests passing |

**Expected outcome:** Reliable, auditable POS checkout with historical visibility, receipt lookup and reprint — ready for later client-specific retail depth without architectural rework.

---

## 2. Implementation priorities (ordered)

1. Durable checkout idempotency (minimal schema migration).
2. Discount validation and checkout financial integrity (including server price authority — §3.1).
3. Receipt component extraction.
4. Optional customer selection.
5. POS transaction visibility in Orders.
6. Sales history and receipt lookup.
7. Historical receipt reprinting.
8. Regression and integration testing (throughout; blocking for “complete”).

Zero-total UI alignment is part of **priority 2**, subject to authorization rules in §3.2 and open decision **BD-1**.

---

## 3. Pre-implementation investigations

### 3.1 Server-side authority over unit prices and price overrides

#### Current behaviour (verified)

| Layer | Behaviour |
|-------|-----------|
| Pricing SoT | `StoreSkuSellPrice` (store × SKU) — see `docs/PRICING_PHASE1.md` |
| Charged price | `SalesOrderLine.unitPrice` (immutable snapshot) |
| POS search | Returns store sell price; till refuses add when `unitPrice === null` |
| Till cart | Snapshots search price into cart; **no UI editor** for line price today |
| Checkout body | Always sends `unitPrice` from cart (`TillWorkspace` → API) |
| `completePosSale` | If `line.unitPrice` is **present**, server **accepts it as charged price** without comparing to `StoreSkuSellPrice`. Store price is used only when client **omits** `unitPrice`. |

Counter orders intentionally allow manual override under `orders.write` (draft workflow). POS currently inherits the same “client may supply unit price” contract without a dedicated override permission — **unsafe for a trusted till**.

#### Phase 1 engineering rule (mandatory)

**Do not treat client-provided financial values as authoritative.**

| Input | Trust | Server action |
|-------|-------|----------------|
| `lines[].skuId`, `quantity` | Identity / qty (still validate) | Enforce integer > 0, unique SKU, sellability, stock |
| `lines[].unitPrice` | **Untrusted** | Resolve charged price from `StoreSkuSellPrice` inside the checkout transaction. Ignore client unit price for charging unless an approved override path exists (BD-2). |
| `discountAmount` | Untrusted magnitude | Recompute subtotal from server prices; reject if discount < 0 or discount > subtotal; apply before tender |
| `amountTendered` / `paymentMethod` / `paymentReference` | Tender mechanics | Keep existing settlement rules; tender never invents line prices |
| Display totals on client | UX only | Receipt and persisted totals must match **server** response |

**Recommended default implementation (pending BD-2):**

1. Checkout resolves each line’s `unitPrice` exclusively from `StoreSkuSellPrice` for the active store.
2. Missing store price → fail with `PRICE_REQUIRED` (align till UX: cannot add without price).
3. If client sends `unitPrice`, either **omit from schema** or **accept only when equal** to resolved store price (tolerance: existing 4dp money rounding); mismatch → `PAYMENT_INVALID` / dedicated `PRICE_OVERRIDE_FORBIDDEN` if introduced.
4. Do **not** grant POS price override via `pricing.write` alone without an explicit product decision — `pricing.write` mutates the price list, not a one-off till exception.

**Snapshot rule unchanged:** Once written, `SalesOrderLine.unitPrice` remains the historical charge; later `StoreSkuSellPrice` edits never rewrite POS lines.

---

### 3.2 Authorization requirements for zero-total sales

#### Current behaviour (verified)

- Server: `grandTotal = subtotal − discountAmount`; discount may equal subtotal → total `0`. Cash path requires `amountTendered` defined and `≥ grandTotal` (so `0` is valid if sent).
- UI: cash path rejects `tendered <= 0`, blocking legitimate zero-total completions.
- No permission distinct from `pos.checkout` gates discounts or comps.

#### Phase 1 engineering rule

| Case | Rule |
|------|------|
| Technical integrity | Server remains source of truth; UI must allow tender `0` when server total is `0`. |
| Authorization | **Not assumed.** Unrestricted 100% discount / zero-total for every `pos.checkout` holder is **BD-1** (pending). |
| Until BD-1 resolved | Implement **financial correctness** (UI/server alignment) and structure a clear policy hook. |

**Policy hook options (choose after BD-1 — do not invent silently):**

| Option | Behaviour |
|--------|-----------|
| A — Open | Any `pos.checkout` may post discount up to 100%. |
| B — Cap | `pos.checkout` may discount up to N% or fixed max; above requires manager permission (new or mapped). |
| C — Manager-only zero | `grandTotal === 0` requires elevated permission (e.g. OWNER/ADMIN only, or future `pos.discount`). |

**Implementation guidance before BD-1:** Prefer implementing Option A **behind an explicit named constant / helper** (e.g. `assertPosDiscountAllowed`) so BD-1 can tighten without rewriting checkout. Document in code comments that production policy is pending. Do not ship marketing copy that claims “manager approval for comps” until BD-1 chooses B/C and RBAC exists.

---

### 3.3 Cashier versus manager permissions

#### Current behaviour (verified)

| Role | `pos.checkout` | `pricing.write` | `stock.write` | `orders.write` | Notes |
|------|:--------------:|:---------------:|:-------------:|:--------------:|-------|
| OWNER / ADMIN | ✓ | ✓ | ✓ | ✓ | Org-wide stores |
| OPERATOR | ✓ | ✓ | ✓ | ✓ | Assigned stores only |

There is **no** CASHIER or MANAGER role. OPERATOR is already a broad store operator (pricing, purchasing, stock adjust, orders, till). Client proposals describe cashier ≠ manager; that split is **not** in the live matrix (`docs/RBAC.md`, `organization-permissions.ts`).

POS checkout does **not** require `stock.write` (intentional asymmetry vs counter fulfill).

#### Phase 1 engineering rule

| Concern | Rule |
|---------|------|
| Assume OPERATOR ≡ cashier? | **No** — **BD-6** pending. |
| Phase 1 permissions | Continue enforcing `pos.checkout` + `canInStore` for checkout; `orders.read` (+ store scope) for history/Orders visibility; `customers.read`/existing customer APIs for optional customer. |
| New permissions | Do **not** add `pos.refund`, `pos.void`, cashier role, or dual-approval in Phase 1 unless BD-6 explicitly expands scope. |
| Nav | Till may remain visible; checkout still API-enforced. Optional: hide Complete when `!canCheckout` (already partially done). |
| Orders lifecycle on POS rows | UI/API must not offer confirm/fulfill/cancel for `channel === POS` (immutability). |

**If BD-6 later narrows cashiers:** likely revoke `pricing.write` / `stock.write` / `purchasing.write` from a new role while keeping `pos.checkout`, `orders.read`, `catalog.read`, `stock.read`, `pricing.read`. That is a **separate** change set — not required to complete Phase 1 hardening unless business insists.

---

### 3.4 Concurrent idempotency requests

#### Current behaviour (verified)

- No idempotency key, header, or dedupe table.
- Receipt allocation serializes on `SELECT … FROM "Store" … FOR UPDATE` inside the checkout transaction.
- UI `pending` flag only — does not survive refresh or double-tab.

#### Phase 1 design (authorized minimal migration)

**Schema (justified):**

```prisma
// on SalesOrder
idempotencyKey String?  // client-generated; null for pre-Phase-1 rows / non-POS

@@unique([storeId, idempotencyKey])
```

- Apply uniqueness only when key is non-null (PostgreSQL UNIQUE allows multiple NULLs).
- POS checkout **requires** non-empty key (Zod + domain).
- Counter orders leave key null.

**Concurrency protocol:**

1. Client generates UUID (or ULID) once per Complete attempt; retries and double-clicks reuse the **same** key.
2. Server, inside the **same** DB transaction as the sale:
   - Attempt create with `(storeId, idempotencyKey)`.
   - On unique violation: load existing POS order for that store+key; return prior success payload (**replay**).
3. **Payload binding (required for integrity):** Persist a canonical request hash (recommended column `idempotencyPayloadHash String?`) or compare stored lines/totals on replay.
   - Same key + same payload → return original `orderId` / `receiptNumber` / totals.
   - Same key + different payload → `409` conflict (`IDEMPOTENCY_KEY_REUSE` or existing error vocabulary); **no** second stock movement.
4. Do **not** allocate a new receipt number on replay.
5. Race: two concurrent first-inserts with the same key — one wins insert; loser catches unique violation and replays. Both must observe a single `SALE` movement set.

**Out of scope for Phase 1:** Cross-store key reuse (keys are store-scoped by unique index); TTL cleanup jobs; Redis-only idempotency.

**Tests (blocking):** concurrent double-post with same key (integration/postgres if available); sequential retry; conflict on payload mismatch; inventory movement count = 1.

---

### 3.5 Store-scoped transaction and receipt access

#### Current behaviour (verified)

| Mechanism | Role |
|-----------|------|
| Active store cookie / hint | Workspace lens for API routes |
| `resolveStoreAccess` / `canInStore` | Authorization (org membership + OPERATOR assignment) |
| `completePosSale(actor, storeId, …)` | All writes use passed `storeId`, not client body store id |
| `receiptNumber` | `@@unique([storeId, receiptNumber])` |
| Customer | `assertCustomerForStore` |
| Warehouse | Must belong to active store |

Orders list/detail already filter `storeId` but omit POS fields.

#### Phase 1 engineering rule

| Surface | Rule |
|---------|------|
| Checkout | Continue: store id from workspace session only; never from untrusted body field. |
| History / lookup / reprint | Query **only** `SalesOrder` where `storeId = activeStore` **and** `channel = POS` (unless Orders surface shows both channels under same store). |
| Receipt by number | `findFirst({ storeId, receiptNumber, channel: "POS" })`; absence → 404 (do not leak other stores). |
| Orders detail | Load by `id + storeId`; if `channel === POS`, read-only presentation + reprint; no lifecycle mutations. |
| Cross-store OWNER | OWNER may switch stores via normal store switch; never aggregate receipts across stores in one till session without an explicit product decision. |
| Permissions | History read: require `canInStore(..., "orders.read" | "pos.checkout", storeId)` — pick one policy and use consistently; recommended **`orders.read` OR `pos.checkout`** so cashiers with checkout can reprint even if a future role loses broad order write. Document the chosen check in API handlers. |

---

## 4. Feature specifications (Phase 1)

### 4.1 Durable checkout idempotency

See §3.4. Migration is the only expected Phase 1 schema change (plus optional payload hash column).

### 4.2 Discount validation and financial integrity

- Server recomputes subtotal from authoritative line prices (§3.1).
- Reject `discountAmount > subtotal` or negative.
- Align till UI validation with server; surface server errors verbatim when present.
- Zero-total tender UX fixed; policy via §3.2 / BD-1.
- Settlement unchanged: cash tender ≥ total; non-cash defaults tender = total.

### 4.3 Receipt component extraction

- Extract presentational receipt from `TillWorkspace` (e.g. `components/pos/PosReceipt.tsx`).
- Props = server-shaped DTO (receipt number, lines, totals, payment, customer name, store name).
- Used by live completion, history reprint, and optionally Orders detail print.
- No domain imports inside the presentational component.

### 4.4 Optional customer selection

- Till UI: walk-in default; select active store customer (reuse list pattern from Orders / `listCustomers`).
- Send `customerId` only when selected; server already validates store + active.
- No customer create flow required on till in Phase 1.

### 4.5 POS visibility in Orders

- Extend `OrderListItem` / `OrderDetail` with: `channel`, `receiptNumber`, `paymentMethod`, `amountTendered`, `changeDue`, `discountAmount`, `paymentReference` (as needed for UI).
- List: channel badge; show receipt # for POS.
- Detail: payment/receipt block; **suppress** confirm / fulfill / cancel for POS.
- Optional filter by `channel` — nice-to-have, not blocking.

### 4.6 Sales history and receipt lookup

- Till-adjacent history: recent POS sales for active store (paged).
- Lookup by exact `receiptNumber`.
- Read APIs store-scoped per §3.5.

### 4.7 Historical receipt reprinting

- Load sale → `PosReceipt` → `window.print()` (or equivalent).
- Must not create orders, payments, or stock movements.
- Content matches original financial snapshot.

### 4.8 Testing

Minimum automated coverage before calling Phase 1 complete:

| Area | Cases |
|------|--------|
| Idempotency | Replay; conflict; single stock deduction; concurrent same key |
| Pricing authority | Client lying about unit price cannot undercharge if BD-2 = lock-to-list |
| Discount | Over-subtotal rejected; equal-subtotal path per BD-1 |
| Zero-total | Completes when policy allows; tender 0 |
| Customer | Valid / wrong store / inactive |
| Lookup | In-store hit; cross-store miss |
| Orders | POS fields present; lifecycle actions absent for POS |
| Regression | Counter draft→confirm→fulfill still passes |

---

## 5. Pending business decisions (explicit — not approved)

Do **not** implement product behaviour that assumes these are decided. Engineering may add hooks only.

| ID | Topic | Must not assume |
|----|--------|-----------------|
| **BD-1** | Zero-total / 100% discounts | Unrestricted comps for all cashiers |
| **BD-2** | Cashier price overrides | Till may charge arbitrary client `unitPrice` |
| **BD-3** | Returns / refunds at go-live | That absence is accepted by the client (still build immutability; do not promise RMA) |
| **BD-4** | Integer-only quantities | Sufficient for all plumbing (measurable) products |
| **BD-5** | M-Pesa | Reference-only `MOBILE_MONEY` + `paymentReference` is enough (no STK) |
| **BD-6** | OPERATOR vs cashier | Current OPERATOR matrix is appropriate for till staff |

When a decision lands, update this section and adjust §3 hooks in the same change set as behaviour.

---

## 6. Change-management constraints

- Preserve multi-store architecture and store cookie lens + `canInStore`.
- Preserve shared inventory engine and opening-stock / commitment gates.
- Preserve ordinary counter-order workflows and permissions.
- Introduce only the idempotency-related schema change (and optional hash column).
- No drive-by refactors; no deletion of working till/checkout paths.
- Maintain automated tests; Phase 1 items are incomplete until their acceptance tests pass.

---

## 7. Non-goals (Phase 1)

- Returns, exchanges, refunds, voids  
- Split payments / payment line table  
- Till register sessions / cash-up  
- Barcode entity / UoM / packs / fractional sell units  
- Serial numbers / warranties  
- M-Pesa STK Push or card gateway  
- New CASHIER/MANAGER roles (unless BD-6 expands Phase 1)  
- Tax engine / promotional discount engine  

---

## 8. Implementation checklist (dependency-aware)

- [x] Migration: `idempotencyKey` (+ optional `idempotencyPayloadHash`) on `SalesOrder`; unique `(storeId, idempotencyKey)`
- [x] Checkout: require key; replay / conflict protocol; tests
- [x] Checkout: server-authoritative unit prices (§3.1); client `unitPrice` removed from checkout schema
- [x] Checkout: discount assert helper (§3.2); UI discount + zero-total tender alignment
- [x] Extract `PosReceipt`
- [x] Till: optional customer select
- [x] Orders queries + UI: POS fields; block lifecycle on POS
- [x] POS history + receipt lookup APIs/UI
- [x] Reprint via `PosReceipt`
- [x] Integration/regression suite green (unit + postgres idempotency)

---

## 9. Related documents

- `docs/POS_SCOPE_OVERVIEW.md` — capability map (Now / Near / Later); Odoo-style vocabulary, not parity  
- `docs/PRICING_PHASE1.md` — store price vs transaction snapshot  
- `docs/ORDERS_PHASE1.md` — counter lifecycle (POS remains separate capture mode)  
- `docs/RBAC.md` — permission matrix  
- `docs/ARCHITECTURE_STORE_CENTRIC.md` — store boundaries  
- Discovery baseline: engineering direction discussion (2026-10-30)

---

## 10. Approval to implement

Pre-implementation investigations in §3 are **complete and documented**.

**Safe to start coding** against priorities in §2, subject to:

1. Treating §3.1 price authority as mandatory.  
2. Keeping §5 decisions open (hooks only).  
3. Landing idempotency migration as the sole intentional schema change.  

Unresolved BD-1/BD-2/BD-6 must not block hardening of integrity, history, reprint, customer select, or Orders visibility — they only constrain how permissive discount/override/role behaviour is at the edges.
