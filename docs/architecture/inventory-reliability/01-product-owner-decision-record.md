# Inventory Reliability — Product-Owner Decision Record

| Field | Value |
|---|---|
| **Date** | 2026-11-07 |
| **Status** | `PROPOSED — AWAITING PRODUCT-OWNER APPROVAL` |
| **Scope** | Immediate inventory reliability decisions only (G1, G23, G24, G5) |
| **Baseline** | `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |

This document prepares explicit product-owner decisions so a subsequent reliability implementation phase can proceed without ambiguity. Recommendations are **not** approved. Implementation is **not** authorized by this document.

---

## Source documents

1. `docs/audits/product-inventory-business-logic-gap-audit.md` — parent gap audit  
2. `docs/modules/product-inventory-audit-validation-addendum.md` — **primary** refined findings (use corrections over the parent where they diverge)  
3. `docs/modules/bkg-stock-inventory-module-overview.md` — ERPNext-inspired reference (concepts only; not a feature mandate)

**Implementation anchors verified for this record:**  
`server/inventory/inventory-commands.ts` (`initializeOpeningStock`), `server/inventory/apply-stock-change.ts`, `server/inventory/reserve-stock.ts` (`lockInventoryBalance`), `server/inventory/inventory-import-service.ts` (`commitInventoryImport`, max 500 rows), `server/inventory/warehouse-service.ts` (`deleteWarehouse`), `server/catalogue/product-service.ts` / `lib/validations/catalogue.ts` / `components/catalogue/ProductFormPanel.tsx` (`trackingPolicy`), transfer and order lifecycle under document locks.

---

## D-G1 — Opening Stock Exclusivity

### 1. Decision ID and title

**D-G1 — Opening Stock Exclusivity**

### 2. Confirmed problem

Two overlapping `initializeOpeningStock` transactions can both pass the existing “no opening yet” check **before** the inventory balance row is locked, then each insert an `OPENING_STOCK` movement and add quantity. Sequential retries after a successful open already return `OPENING_ALREADY_SET`; the defect is concurrent overlap, not sequential reuse.

### 3. Evidence from current implementation

- Opening check runs inside the transaction **before** `applyStockChange` → `lockInventoryBalance` (`FOR UPDATE`).  
- SKU lock at entry is `FOR SHARE`, which does not serialize two openers against each other.  
- No partial unique index on `(warehouseId, skuId)` for `OPENING_STOCK`.  
- Manual opening and inventory import opening mode both call `initializeOpeningStock`.  
- Existing tests cover sequential rejection only, not concurrent opening races.  
- Whether any environment already has duplicate openings is **UNVERIFIED** (no DB scan in audit/validation).

### 4. Business impact

Incorrect on-hand quantities, broken opening lifecycle assumptions (downstream receive/adjust/sale expect a single opening), and polluted movement history that is hard to explain to operators.

### 5. Available options

| Option | Description |
|---|---|
| **A** | Application-only: after balance `FOR UPDATE`, re-check for an existing `OPENING_STOCK` before insert. |
| **B** | Database-only: partial unique index on `StockMovement (warehouseId, skuId) WHERE movementType = 'OPENING_STOCK'`; map unique violations to `OPENING_ALREADY_SET`. |
| **C** | **Both** A and B. |

### 6. Advantages and disadvantages

| | Advantages | Disadvantages |
|---|---|---|
| **A** | Fast to ship; clear domain error path; works for app writers | Does not stop non-application writers; race window still depends on correct lock ordering in every caller |
| **B** | Strongest concurrency and non-app protection; single source of truth in Postgres | Migration fails if duplicates already exist; needs careful violation → domain error mapping |
| **C** | Defense in depth; app UX remains intentional; DB enforces even if a path forgets the recheck | Slightly more work; still requires a pre-migration duplicate **detection** step |

### 7. Recommended option

**Option C** (application post-lock recheck **and** partial unique index).

### 8. Consequences and dependencies

**Must be established by approval of this decision:**

1. Before applying the unique index migration, run a **read-only** duplicate detection query for `(warehouseId, skuId)` with more than one `OPENING_STOCK`.  
2. Existing duplicate openings must **not** be automatically deleted, merged, or rewritten by the migration or application.  
3. Any remediation of duplicates requires investigation plus a separately approved reconciliation approach (for example compensating adjustments via the inventory engine — not silent history edits).  
4. Unique constraint violations must surface as the existing domain error `OPENING_ALREADY_SET` (or an equivalent clearly documented alias), not a raw database error.  
5. Import opening mode inherits the same guarantees through `initializeOpeningStock`.

**Dependencies:** None on costing, returns, or Service catalogue work. G23 benefits from G1 for opening-mode import rows.

### 9. Exact product-owner approval statement

> I approve **D-G1 Option C**: enforce opening-stock exclusivity with both a post-balance-lock application recheck and a PostgreSQL partial unique index on `(warehouseId, skuId)` for `OPENING_STOCK`. Duplicate openings must be detected before the index migration; duplicates must not be auto-deleted or auto-modified; remediation requires investigation and a separately approved reconciliation plan; unique violations must map to `OPENING_ALREADY_SET`.

### 10. Approval status

`PENDING PRODUCT-OWNER APPROVAL`

---

## D-G23 — Inventory Import Reliability

### 1. Decision ID and title

**D-G23 — Inventory Import Reliability**

### 2. Confirmed problem

`commitInventoryImport` processes rows sequentially, each calling `initializeOpeningStock` or `receiveStock` in its **own** transaction (up to 500 rows). In-file duplicate warehouse+SKU keys are rejected (422). Cross-submit replay is unprotected: **receipt-mode** re-upload can post stock again; opening-mode rows usually fail after a successful open (`OPENING_ALREADY_SET`) once G1 is solid. Partial failure leaves a batch only partly applied with a newly generated `batchId` each run.

### 3. Evidence from current implementation

- `inventory-import-service.ts`: per-row success/failure report; `referenceType=inventory_import`, `referenceId=batchId` where `batchId` is created at commit time (`invimp_…`) and is **not** client-stable.  
- No durable Import Batch document, row processing state, or idempotency key on the commit API.  
- Ad-hoc receive (same underlying command) shares receipt replay risk; this decision focuses on **import** behaviour as scoped.  
- Generic idempotency across all stock writes was judged **over-broad** by the Validation Addendum; document-lifecycle ops already have state-based protection.

### 4. Business impact

Double-counted stock from repeated receipt imports; support difficulty reconstructing “what part of this CSV actually posted”; unsafe “just upload again” recovery after timeouts.

### 5. Available options

| Option | Description |
|---|---|
| **A** | Atomic batch: one DB transaction for the entire CSV; all rows succeed or none post. |
| **B** | Batch identity + replay protection: durable batch record, stable client/server batch key, row-level outcomes, resumability; already-posted rows skipped on retry. |
| **C** | Hybrid: validate/normalize up front; process with durable batch/row state and replay rules; use bounded transactional chunks only where beneficial — **not** “all 500 rows or nothing” as the sole guarantee. |

### 6. Advantages and disadvantages

| | Advantages | Disadvantages |
|---|---|---|
| **A** | Simple mental model; no partial stock from one submit | Long locks / timeout risk at 500 rows × balance locks; one bad row rejects all work; timeout after commit ambiguity remains unless combined with identity |
| **B** | Safe retry; clear success/fail/pending per row; supportable audit trail | Requires new batch/row persistence and UI reporting; more design than A |
| **C** | Matches CounterStock’s existing engine (per-line mutations under locks); avoids giant all-or-nothing txs; still prevents replay | More moving parts than A; must define resume rules carefully |

### 7. Recommended option

**Option C (hybrid), centred on Option B’s batch identity and replay model** — not pure atomicity.

**Recommended design principles (for approval, not implementation detail lock-in):**

1. **Stable batch identity** supplied by the client or allocated once at preview/commit start and reused on retry (not a new random id each POST).  
2. **Durable batch + row outcome records** (posted / failed / skipped) visible to the operator.  
3. **Replay rule:** re-submitting the same batch identity must **not** create a second stock movement for an already-posted row.  
4. **Opening vs receipt:**  
   - Opening rows: rely on **D-G1** exclusivity plus batch row state (second open → skip/fail as already set).  
   - Receipt rows: require **row-level posted protection** (batch+row identity and/or unique receipt reference stamped on the movement) — G1 alone does not protect receipts.  
5. **Partial success:** allowed and visible; operator may resume remaining failed/pending rows under the same batch identity.  
6. **No generic stock-write idempotency framework** unless later evidence shows ad-hoc receive/adjust need the same machinery (out of scope for this decision’s mandatory surface; may share primitives later).

### 8. Consequences and dependencies

| Scenario | Intended behaviour under recommended design |
|---|---|
| Same batch submitted twice | Second submit reports already-posted rows as skipped/replayed; **no** duplicate movements |
| Batch partially succeeds | Posted rows remain; failed rows remain actionable; report shows each outcome |
| Safe resume after failure/timeout | Yes, via same batch identity and unposted rows only |
| Opening-mode vs receipt-mode | Shared batch machinery; receipt rows need stronger per-row replay protection than openings |

**Dependencies:** D-G1 should land first or in parallel so opening-mode import exclusivity is solid. Preserve `stock.write` and store isolation. Movements continue through `initializeOpeningStock` / `receiveStock` → inventory engine.

**UNVERIFIED:** Typical production import sizes and timeout frequency; UI double-submit patterns.

### 9. Exact product-owner approval statement

> I approve **D-G23 Option C**: inventory import reliability based on durable batch identity, row-level outcomes, and replay protection (especially for receipt-mode), with safe resume of unposted rows — not sole reliance on a single all-or-nothing 500-row transaction, and not a generic inventory-wide idempotency framework. Re-submitting the same batch must not double-post already-posted rows; partial success must remain visible and recoverable.

### 10. Approval status

`PENDING PRODUCT-OWNER APPROVAL`

---

## D-G24 — Warehouse Deactivation with Outstanding Commitments

### 1. Decision ID and title

**D-G24 — Warehouse Deactivation Safeguards**

### 2. Confirmed problem

`deleteWarehouse` soft-deactivates a warehouse after store access and “at least one active warehouse remains” checks. It does **not** inspect open sales commitments, reservations, or transfers. Physical gates then block mutations on inactive warehouses, so confirmed orders may be unable to fulfil or cancel cleanly while `quantityReserved` still reflects those commitments.

### 3. Evidence from current implementation

- `warehouse-service.ts` `deleteWarehouse`: no open-work queries.  
- Counter orders: confirm reserves; fulfil/cancel require active warehouse for stocked lines.  
- Transfers: ship/receive/cancel require active source/destination as applicable; `IN_TRANSIT` / `DRAFT` transfers reference warehouses.  
- Purchase orders bind a warehouse; receive/cancel paths assume warehouse usability for stocked receive.  
- Historical movements and completed documents are not deleted by deactivation today (status flip only).

### 4. Business impact

Stranded reserved quantity, blocked fulfilment/cancellation UX, and support incidents that look like “missing stock” or “stuck orders” after a warehouse was deactivated.

### 5. Available options

| Option | Description |
|---|---|
| **A** | **Block** deactivation whenever unresolved commitments depend on the warehouse. |
| **B** | Permit deactivation **only after** the user has cancelled/completed/resolved those commitments (same end state as A, framed as a guided resolve-then-deactivate workflow). |
| **C** | Allow deactivation with a controlled exception / override (elevated permission + reason). |

### 6. Advantages and disadvantages

| | Advantages | Disadvantages |
|---|---|---|
| **A** | Prevents new stranded states; simple rule | Operator must clear work before deactivate; needs a clear blocker list in the API/UI |
| **B** | Same safety as A with clearer operator journey | Slightly more UX design; still no “force deactivate” |
| **C** | Escape hatch for rare ops cases | Risk of recreating stranded reservations unless override also forces releases — complex and easy to misuse |

### 7. Recommended option

**Option A**, implemented so the API returns actionable blockers (and UI can guide resolution). Option B is acceptable as the **UX presentation** of A (show what to resolve, then retry). **Option C is not recommended** for the reliability phase.

**Blocking states to include (minimum):**

| Commitment | Block when |
|---|---|
| Sales orders | `CONFIRMED` (and any other status that still holds reservation) for this `warehouseId` |
| Inventory reservations | `InventoryBalance.quantityReserved > 0` for this warehouse (defense in depth even if document query misses a path) |
| Transfers | `DRAFT` or `IN_TRANSIT` where this warehouse is source or destination |
| Purchase orders | `ORDERED` or `PARTIALLY_RECEIVED` targeting this warehouse (prevents receive against an inactive WH) |

**DRAFT sales orders** do not reserve stock today; product-owner may choose to block them for operational clarity or allow deactivation (drafts would then fail later on confirm). **Recommendation:** block `DRAFT` sales orders on that warehouse as well, so operators are not surprised later — **this sub-point needs explicit PO confirmation**.

**Non-blocking:**

- Completed / cancelled / fulfilled historical documents  
- Existing `StockMovement` history (must remain intact)  
- Already `inactive` warehouse (current idempotent no-op remains fine)

**Override:** none in this phase. If a future override is needed, it must be a separate decision with release-of-reservations semantics — not a silent status flip.

### 8. Consequences and dependencies

- Users must resolve listed blockers, then deactivate again.  
- Permissions remain `stock.write` (or existing warehouse admin path); no privilege escalation.  
- Does not rewrite history.  
- Complements reservation integrity (G26 later can still detect anomalies from past deactivations).

**UNVERIFIED:** Whether production already has inactive warehouses with `quantityReserved > 0`.

### 9. Exact product-owner approval statement

> I approve **D-G24 Option A**: block warehouse soft-deactivation while unresolved commitments depend on that warehouse (confirmed sales / reservations, open transfers, open purchase orders targeting the warehouse, and — pending my confirmation — draft sales orders on that warehouse). No exceptional override in this reliability phase. Historical movements and completed documents remain unchanged. Operators must resolve blockers before deactivation succeeds.

### 10. Approval status

`PENDING PRODUCT-OWNER APPROVAL`

**Open sub-decision for PO:** Block `DRAFT` sales orders on the warehouse? (**Recommended: yes.**)

---

## D-G5 — Product Tracking Policy Honesty

### 1. Decision ID and title

**D-G5 — Product Tracking Policy Honesty**

### 2. Confirmed problem

Catalogue validation and UI expose `trackingPolicy` values `none`, `lot`, and `serial`. Non-stocked products force `none`. The inventory lifecycle (opening, receive, adjust, transfer, POS, counter) does **not** capture or validate lot/serial identifiers. UI copy such as “Lot tracked” implies enforcement that does not exist.

### 3. Evidence from current implementation

- Schema enum `TrackingPolicy` and Zod schemas accept `lot` / `serial`.  
- `ProductFormPanel` offers lot/serial options; list/hub display capitalizes or labels the policy.  
- Inventory commands and `applyStockChange` / reserve / consume have no lot/serial parameters.  
- Actual lot/serial enforcement remains a **future** capability (audit G19), outside this reliability phase.  
- Whether production already stores non-`none` values is **UNVERIFIED**.

### 4. Business impact

False operator confidence, incorrect SOPs (“scan the serial”), and support burden when stock moves without identifiers.

### 5. Available options

| Option | UI | New writes |
|---|---|---|
| **A** | Hide unsupported options | Only `none` (or omit field) |
| **B** | Show disabled with “not available yet” | Reject `lot` / `serial` |
| **C** | Keep selectable but label “unsupported” | Accept but warn (still dishonest if accepted) |

API variants: reject unsupported values vs silently coerce to `none` vs accept and store.

### 6. Advantages and disadvantages

| | Advantages | Disadvantages |
|---|---|---|
| **A** | Clearest current capability | Hides roadmap signal |
| **B** | Honest + educates that the feature is planned | Slight UI noise |
| **C** + accept | Least code change | Continues storing unenforced config — **not acceptable** for honesty goals |
| API reject | Prevents new false configurations | Clients sending `lot`/`serial` need a clear 400 |
| Silent coerce | Soft migration | Masks client bugs; weaker audit trail of intent |

### 7. Recommended option

**UI: Option A or B** (either is acceptable; **B** if product wants visible “coming later” messaging).  
**API / service writes: reject `lot` and `serial` on create and update** with a clear validation error — do not silently accept.  
**Schema:** keep the Postgres/Prisma enum for forward compatibility.  
**Legacy rows:** if any product already has `lot`/`serial`, do not auto-rewrite; display as **configured but not enforced** until a future enforcement project. Imports that map tracking policy must not introduce new `lot`/`serial` values (same reject/coerce-to-reject rule).

Do **not** implement lot/serial capture on movements in this phase.

### 8. Consequences and dependencies

- Catalogue write paths and product CSV import mapping for tracking policy must align with API rejection.  
- Independent of Service catalogue decisions; does not change `service` → `non_stocked` product import alias.  
- Future G19 remains a separate program of work.

### 9. Exact product-owner approval statement

> I approve **D-G5**: prevent new unsupported tracking configurations — write APIs and imports must reject `lot` and `serial` until real enforcement exists; UI must hide these choices or show them disabled as not yet available (not as active capabilities). Preserve the schema enum. Do not auto-modify legacy rows; if present, surface them as not enforced. Do not implement lot/serial inventory enforcement in this reliability phase.

### 10. Approval status

`PENDING PRODUCT-OWNER APPROVAL`

**Open sub-decision for PO:** UI Option **A** (hide) vs **B** (disabled + future note).

---

## Cross-cutting implementation safeguards

These apply to any future implementation of the four decisions above:

1. **Tenancy:** Organization and store isolation remain enforced server-side; warehouse and SKU relationships must continue to be validated.  
2. **Engine:** Physical stock changes continue only through the established inventory commands / `applyStockChange` / reserve / consume paths — no direct balance patches from import or warehouse admin flows.  
3. **Locks:** Do not bypass inventory balance `FOR UPDATE` or existing reservation invariants (`0 ≤ reserved ≤ onHand`).  
4. **History:** Preserve historical `StockMovement` and completed documents; no silent delete/edit of ledger rows to “fix” data.  
5. **Remediation:** Corrective quantity changes use explicit adjustments (or approved reconciliation procedures), with actor, timestamp, and reason.  
6. **Errors:** Map constraint and domain failures to actionable codes (e.g. `OPENING_ALREADY_SET`, import row outcomes, warehouse deactivation blockers).  
7. **Permissions:** Preserve `stock.write` / `catalog.write` (and related) boundaries; no privilege escalation for overrides not approved here.  
8. **Adjacent lifecycles:** Do not weaken POS idempotency, order confirm/fulfil/cancel, PO receive locks, or transfer status machines.  
9. **Product & Service architecture:** Do not reopen or merge Services into Products; preserve Product CSV `service` → `non_stocked` alias policy.

---

## Proposed reliability implementation sequence

Subject to product-owner approval of the decisions above:

1. **G1 / D-G1** — Opening-stock exclusivity (post-lock recheck + unique index after duplicate **detection**).  
2. **G23 / D-G23** — Import batch identity, row outcomes, receipt replay protection.  
3. **G24 / D-G24** — Warehouse deactivation blockers for outstanding commitments.  
4. **G5 / D-G5** — Tracking-policy honesty (UI + write rejection).  
5. **G26 / G3** — Read-only inventory integrity checker design and implementation planning (detection only; no auto-repair).

### Explicitly outside this decision record

- FIFO / moving-average valuation and COGS  
- Accounting / GL integration  
- Sales and supplier returns  
- Multi-UOM conversion  
- Lot/serial **enforcement**  
- Bins / advanced warehouse operations  
- Manufacturing  
- Cross-store transfers  
- Generic idempotency for every stock write  
- Service catalogue implementation changes  

---

## Non-authorization statement

This document is a **proposed** Product-Owner Decision Record only.

It does **not** authorize implementation, schema or migration changes, database application, production access, commits, deployments, or Service catalogue work.

**Await explicit product-owner review and written approval of D-G1, D-G23, D-G24, and D-G5 (including noted sub-decisions) before any reliability implementation begins.**
