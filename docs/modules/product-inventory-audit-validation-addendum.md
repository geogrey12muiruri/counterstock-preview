# Product & Inventory Audit — Validation Addendum

**Date:** 2026-11-07  
**Parent audit:** `docs/audits/product-inventory-business-logic-gap-audit.md`  
**Reference:** `docs/modules/bkg-stock-inventory-module-overview.md`  
**Mode:** Read-only validation. No application, schema, migration, test, environment, or production changes.  
**Baseline:** `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` (dirty worktree preserved; Service Phase 1 / Setup Agent work not attributed to committed inventory behaviour).

This addendum validates and refines the parent audit. It does not replace it.

---

## 1. Validation summary

### Confirmed (parent conclusions hold)

| Area | Result |
|---|---|
| Central engine + balance locks for sales/PO/adjust | **CONFIRMED** |
| Quantity mode ≠ multi-UOM | **CONFIRMED** |
| Lot/serial `trackingPolicy` has no movement enforcement | **CONFIRMED** |
| No inventory valuation / COGS engine | **CONFIRMED** |
| No sales-return restock path | **CONFIRMED** |
| No supplier-return path | **CONFIRMED** |
| In-transit is document status, not a balance location | **CONFIRMED** |
| Low-stock uses on-hand vs reorderPoint (not full projected qty) | **CONFIRMED** |
| Opening uniqueness lacks a DB constraint | **CONFIRMED** |
| Concurrent opening race is real (check before balance lock) | **CONFIRMED** — see §2.A |

### Refined or corrected

| Parent claim | Refinement |
|---|---|
| **G1 CRITICAL** opening uniqueness | Defect **CONFIRMED**. Severity remains **CRITICAL** for overlapping concurrent txs. Sequential retry after success is already safe (`OPENING_ALREADY_SET`). Parent wording that “application-level check is unsafe” is accurate **because the check runs before `FOR UPDATE` on the balance**, not merely because it is application-level. |
| **G2** blanket idempotency across stock writes | **Over-broad.** Document-lifecycle ops (PO receive, transfer ship/receive/cancel, order confirm/fulfil/cancel) already have state-based replay protection under document locks. Explicit idempotency keys are **not** equally required everywhere. Highest replay risk: **ad-hoc receive, adjustments, and inventory import receipt rows**. |
| **G7 / PO cancel after partial** as inventory defect | **Corrected interpretation.** Cancelling a partially received PO and leaving received stock is **correct** commitment cancellation. The gap is missing **supplier returns**, not “stock wrongly retained.” |
| Parent appendix “add `unitCost`/`valueDelta` fields” | Treat as **insufficient** without a costing-policy decision (§2.E). Not a safe next schema step by itself. |

### Still unverified

- Whether any environment already has duplicate `OPENING_STOCK` rows (blocks unique-index migration until cleaned).
- Whether live balances diverge from `SUM(quantityDelta)` (no integrity job; no production DB access).
- Browser double-submit behaviour on inventory UI forms.
- Whether ops ever mutate/delete `StockMovement` outside the app.

### Important gaps the parent under-emphasized (new)

| ID | Finding |
|---|---|
| **G23** | Inventory import commits **row-by-row** outside a single batch transaction; **receipt-mode re-submit doubles stock**. |
| **G24** | Warehouse soft-deactivate does **not** check open reservations / confirmed orders; fulfil can then fail with inactive warehouse while reserved qty remains. |
| **G25** | No reservation expiry; confirmed orders can hold stock indefinitely. |
| **G26** | No supported read-only integrity check or controlled rebuild procedure for balance ↔ movements ↔ reservations. |

---

## 2. Disputed finding validation (A–F)

### A. Opening-stock concurrency and uniqueness

**Classification:** **CONFIRMED** defect (G1). Not overstated as a correctness issue; sequential-only tests do not disprove the race.

#### Transaction flow (`initializeOpeningStock`)

Evidence: `server/inventory/inventory-commands.ts` (~178–229), `assertStockInAllowed` (~162–176), `applyStockChange` / `lockInventoryBalance`.

```
BEGIN
  1. lockSkusForShare(sku)                    -- FOR SHARE (does not exclude peer openers)
  2. commitment + physical gates
  3. findFirst StockMovement WHERE OPENING_STOCK   -- NO row lock on movements
  4. if none → applyStockChange:
       a. INSERT InventoryBalance … ON CONFLICT DO NOTHING
       b. SELECT … FOR UPDATE OF balance             -- serializes writers HERE
       c. INSERT StockMovement (OPENING_STOCK)
       d. UPDATE balance.onHand
COMMIT
```

#### Why two concurrent openings can both succeed

1. TxA and TxB both take **SKU FOR SHARE** (compatible with each other).
2. Both execute step 3 and see **no** opening.
3. Both enter `applyStockChange`; balance `FOR UPDATE` serializes only the write phase.
4. TxA inserts opening + increments on-hand, commits.
5. TxB, already past step 3, inserts a **second** `OPENING_STOCK` and adds its quantity again.

The balance lock **does** serialize mutations; it **does not** re-validate “opening already exists.”  
There is **no** partial unique index on `(warehouseId, skuId) WHERE movementType = 'OPENING_STOCK'` (schema + migrations inspected).

#### Other opening paths

| Path | Same code path? |
|---|---|
| Manual API opening | `initializeOpeningStock` |
| Inventory import `mode=opening` | Calls `initializeOpeningStock` per row (`inventory-import-service.ts` ~341–344) — **same race** |
| Product import | Does **not** create openings |

#### What tests actually prove

| Test | Proves | Does not prove |
|---|---|---|
| `inventory-commands.integration.test.ts` “opens stock once then rejects second opening” | Sequential second call after mocked prior opening → `OPENING_ALREADY_SET` | Concurrent overlapping transactions |
| Postgres invariant suite | Concurrent **reserve / fulfil / PO receive / adjust** safety | Concurrent **opening** |

#### Partial unique index

- **Schema-valid:** `StockMovement.warehouseId`, `skuId`, `movementType` exist.
- **Postgres:** `CREATE UNIQUE INDEX … ON "StockMovement" ("warehouseId","skuId") WHERE "movementType" = 'OPENING_STOCK'` is appropriate.
- **Migration feasibility:** **UNVERIFIED** without scanning for existing duplicates. Must detect/repair duplicates before applying the index.

#### Smallest safe guarantee (recommendation only — not implemented)

1. **Application (minimal):** After `lockInventoryBalance`, re-check for existing `OPENING_STOCK` before insert (or fold opening exclusivity into `applyStockChange` for that type).  
2. **Database (recommended companion):** Partial unique index above; map unique violation → `OPENING_ALREADY_SET`.  

Either alone reduces risk; **both** are the durable guarantee. A unique index alone is the strongest single safeguard against races and non-app writers.

---

### B. Idempotency and replay safety

**Parent G2 refined:** Do **not** install a generic idempotency framework for every stock write. Prioritize by failure mode.

#### Replay-safety matrix

| Operation | Timeout after commit; client retries | Duplicate movement? | Existing protection | Explicit idempotency key needed? |
|---|---|---|---|---|
| **Opening stock** | Second sequential call → `OPENING_ALREADY_SET` | Concurrent race: **yes** (G1); sequential: **no** | App findFirst (pre-lock) | Prefer **unique index / post-lock check** over idempotency key |
| **Ad-hoc receive** | Retry posts **another** `RECEIPT` | **Yes** | Opening required only; no doc state | **Yes** (or client-supplied receipt id uniqueness) — **HIGH** |
| **Adjustment** | Retry posts another `ADJUSTMENT` (or second setTo from new baseline) | **Yes** (delta especially) | Reason/notes only | **Yes** for delta; setTo is somewhat self-stabilizing if identical count — still **MEDIUM** |
| **PO receive** | Retry under PO `FOR UPDATE`; remaining qty checked | Concurrent over-receive refused (postgres test 13) | Document lock + remaining qty + receipt rows | **State-based sufficient** for same lines; optional key for UX |
| **Transfer ship** | Second ship → `TRANSFER_INVALID_STATUS` (not DRAFT) | **No** (after first commit) | `lockStockTransfer` + status | **State-based sufficient** |
| **Transfer receive** | Second → not `IN_TRANSIT` | **No** | Same | **State-based sufficient** |
| **Transfer cancel** | Second → not DRAFT/IN_TRANSIT | **No** | Same | **State-based sufficient** |
| **Inventory import** | Re-upload: openings fail per-row; **receipts succeed again** | Receipt rows: **Yes** | In-file duplicate keys blocked (422); **no cross-submit protection**; **per-row commits** (G23) | **Batch idempotency or receipt-row keys** — **HIGH** |
| **POS checkout** | Replay same key+payload | **No** | Unique idempotency + payload hash | Already implemented |
| **Order confirm/fulfil/cancel** | Status machine + order lock | **No** (after commit) | `lockSalesOrder` | State-based sufficient |

#### Prioritized corrective recommendations (not implementation)

1. **G1** opening exclusivity (index + post-lock check).  
2. **G23 / ad-hoc receive / import receipt** replay protection.  
3. Adjustment idempotency if UI retries are common.  
4. Do **not** block transfer/PO work on a generic idempotency platform.

---

### C. Purchase-order cancellation after partial receipt

**Example:** PO 100; received 60; cancel remaining 40.

#### Current behaviour — **CONFIRMED**

Evidence: `cancelPurchaseOrder` (`purchase-order-commands.ts` ~581–617); test `cancels after partial without reversing stock`.

| Concern | Behaviour |
|---|---|
| Received stock (60) | **Remains** in inventory (`RECEIPT` movements / receipts untouched) |
| Outstanding commitment (40) | Cancelled — no further receive allowed (`CANCELLED` status) |
| PO status | `CANCELLED` |
| Purchase receipt history | Preserved |
| Stock reversal | **None** (by design of this command) |

#### Correct business interpretation

| Operation | Meaning | CounterStock today |
|---|---|---|
| 1. Cancel unfulfilled PO remainder | Stop expecting the other 40; keep the 60 | **IMPLEMENTED** — appropriate |
| 2. Return goods already received | Supplier return / reverse receipt for some of the 60 | **MISSING** — operational capability, not a cancel bug |

**Severity refinement:** Parent framing of “partial cancel leaves stock” as an inventory **correctness** defect is **NOT CONFIRMED**. Keep **G7** as **missing supplier return workflow** (HIGH operational), not “cancel wrongly retains stock.”

---

### D. Product tracking-policy honesty

**Classification:** **CONFIRMED** — lot/serial are metadata only.

| Lifecycle step | Effect of `lot` / `serial` |
|---|---|
| Create / update product | Stored; non_stocked forced to `none` (`product-service.ts`, `catalogue-domain.test.ts`) |
| Validations / UI | Accepted (`lib/validations/catalogue.ts`; `ProductFormPanel` options; hub/list labels “Lot tracked”) |
| PSC / pricing | None |
| Opening / receive / adjust / transfer / POS / counter | **No** lot/serial capture or validation in inventory engine |
| Returns | N/A (no returns) |
| Reporting | Displays policy string only (`inventory-balance-queries`, hub) |

**Interim recommendation (product decision — not implemented):**

| Layer | Consistent approach |
|---|---|
| **UI** | Hide lot/serial choices (or show disabled “Not available yet”) |
| **Write APIs** | Reject `lot`/`serial` with clear 400 until engine exists (**preferred** over silent accept) |
| **DB enum** | May remain for forward compatibility |
| **Reads** | If legacy rows exist, show “recorded but not enforced” — **UNVERIFIED** whether any prod rows are non-`none` |

Do **not** only document in prose while UI still says “Lot tracked.”

Maps to **G5** (honesty) and future **G19** (real enforcement).

---

### E. Inventory valuation and costing boundaries

**Classification:** Absence of valuation/COGS engine — **CONFIRMED**. Parent severity HIGH before financial claims — **CONFIRMED**. Superficial `unitCost` columns without a policy — **insufficient**.

#### Where cost exists today

| Concept | Present? | Location |
|---|---|---|
| Purchase cost | Yes (commercial) | `PurchaseOrderLine.unitCost` |
| Last received cost (display) | Yes | `product-hub-query.ts` — latest received PO line cost |
| Inventory valuation rate | **No** | Not on Product, Warehouse, Balance, or Movement |
| COGS at sale | **No** | `SalesOrderLine` has sell `unitPrice` + name/code/unit snapshots only |
| Historical gross margin | **Not reproducible** from inventory | Sell side only |

#### Illustrative scenario (why purchase cost ≠ COGS)

- Opening: 10 @ KES 100 (value **not stored** today).  
- Receipt: 10 @ KES 150 (on PO line only; movement has **no** cost).  
- Sale: 5 units.

Which 5 units? Without a policy:

| Policy | COGS for 5 |
|---|---|
| FIFO | 5 × 100 = 500 |
| Moving average after receipt | 5 × 125 = 625 |
| Explicit “sell at last purchase” | 5 × 150 = 750 |
| Quantity-only | Undefined |

Purchase cost alone cannot answer this.

#### Architecture options (implications)

| Approach | Opening | Receipts | Adjustments | Transfers | Sales | Returns | Reporting | Accounting path |
|---|---|---|---|---|---|---|---|---|
| **Quantity-only** (current) | Qty | Qty | Qty | Qty | Qty + sell price | Needs qty rules only | Stock qty reliable; margin not | Honest if marketed as qty inventory |
| **Explicit cost capture** (no FIFO/MA claim) | Require opening unit value; stamp on movement | Stamp receipt cost; **do not** auto-average | Policy needed (qty-only vs require value) | Copy cost or keep source cost — **PO decision** | Snapshot **chosen** unit cost onto sale line as COGS estimate | Restore stamped cost | Margins only as good as stamp policy | Stepping stone; still not perpetual valuation |
| **Moving average** | Seed rate | Recalc WH×SKU rate | Value variance account rules | Usually move at current rate | Issue at rate; rate unchanged | Restore carefully to avoid distorting average | Reproducible if SLE value fields exist | Natural fit to later GL |
| **FIFO** | Cost layers | Push layers | Layer/qty repair complexity | Layer move or revalue | Consume oldest layers | Return to layers | Strong audit; higher complexity | ERP-grade |

**Do not authorize schema for cost fields until PO chooses a lane** (quantity-only vs explicit stamp vs MA vs FIFO). That decision is a **dependency** before G10/G12 work.

---

### F. In-transit stock representation

**Classification:** Parent description **CONFIRMED**.

#### Current lifecycle

| Event | Balance effect | Evidence |
|---|---|---|
| Ship | `TRANSFER_OUT` at source (−qty); status `IN_TRANSIT`; line `quantityShipped` set | `shipTransfer` |
| While in transit | Qty **not** on destination; **not** in a transit WH balance; only on transfer document | No transit balance writes |
| Receive | `TRANSFER_IN` at dest (+qty); `COMPLETED` | `receiveTransfer` (opening at dest required) |
| Cancel in transit | `TRANSFER_IN` back to **source**; `CANCELLED` | `cancelTransfer` |

Org/store **on-hand totals drop** between ship and receive by design.

Transfer document fields (`status`, `quantityShipped`, warehouses, timestamps) are **sufficient** to compute in-transit qty via queries: sum shipped lines where `status = IN_TRANSIT`.

#### Options

| | Option 1 — Document-based transit visibility | Option 2 — Transit warehouse balances |
|---|---|---|
| Model | Keep lifecycle; report `inTransit = f(open transfers)` | Ship into virtual transit WH; receive out of it |
| Complexity | Low — query/reporting work | High — WH provisioning, movement pairs, cancel paths, opening rules |
| Integrity | Relies on transfer status machine (already locked) | Extra balance rows; risk of orphan transit stock |
| Migration | None for balances | Backfill in-transit rows for open transfers |
| When justified | Default for same-store, same-day / short transit retail | Multi-day transit, carrier handoff, or statutory need to show goods continuously “on books” by location |

**Recommendation:** Prefer **Option 1** unless product-owner evidence requires continuous location balances. Do **not** add transit warehouses merely to make totals look continuous.

---

## 3. Additional business-logic investigations (G–J)

### G. Inventory data integrity and recovery

**Classification:** Architecture can support checks; **no supported tooling** — **G26**.

| Question | Finding |
|---|---|
| Reconstruct balance from movements? | Theoretically `SUM(quantityDelta)` from chronologically ordered movements **if** all writes used the engine and opening started the chain. **Authority today is `InventoryBalance`**, not a rebuild job. |
| Validate before/after chain? | Possible read-only: for movements ordered by `createdAt` per WH×SKU, check `quantityAfter = quantityBefore + quantityDelta` and adjacency. **No job exists.** |
| Reconcile reserved vs open sales? | `quantityReserved` should equal sum of CONFIRMED stocked line qtys for that WH×SKU (POS consumes immediately). **No reconciler.** |
| Orphan risk | App txns are atomic for happy paths. Warehouse deactivate with open confirms (G24) strands **capability** to fulfil, not necessarily orphan rows. Import partial success leaves mixed state (G23). |
| Recovery procedures | **None** documented/implemented beyond manual SQL (out of band). |

**Recommended read-only integrity approach (future work):**

1. Per WH×SKU: `onHand` vs `SUM(delta)`; flag diffs.  
2. Per WH×SKU: `reserved` vs sum(CONFIRMED order lines for stocked SKUs).  
3. Opening count ∈ {0,1}; flag >1 (G1 fallout).  
4. In-transit: shipped qty vs absence of dest receipts.

**Controlled recovery (conceptual only):** repair only under maintenance window; prefer **adjusting via `applyStockChange` with `DATA_FIX`** over editing movements; never delete ledger rows without a compensating movement. Full rebuild from movements requires proving movement completeness first.

---

### H. Reservation lifecycle completeness

| Scenario | Behaviour | Risk |
|---|---|---|
| Confirm | `reserveQuantity` under balance lock; status CONFIRMED | OK |
| Fulfil | `consumeReservedStock` (on-hand + reserved together) | OK; raced with cancel — one wins (postgres test 17) |
| Cancel confirmed | `releaseReservedQuantity` | OK |
| Edit after confirm | **Blocked** — only DRAFT editable (`updateDraftOrder`) | Prevents silent reserve drift |
| Duplicate release | `INSUFFICIENT_RESERVED` | OK |
| Adjust below reserved | `INSUFFICIENT_AVAILABLE` | OK |
| Transfer vs reserved | Ships against **available** only | Reserved stock protected |
| Stale confirmed / no expiry | Reservations persist until fulfil/cancel | **G25** — operational (MEDIUM), not silent corruption |
| Warehouse deactivate with confirms | `deleteWarehouse` does **not** inspect reservations (`warehouse-service.ts` ~188–254); later fulfil hits inactive warehouse physical gate | **G24** — **HIGH** ops / stranded reserved qty |
| Product type/lifecycle with open confirms | Type change / archive blockers include reserved & confirmed work (`product-open-work.ts`) | OK for catalogue side |

**Stranded reservation definition:** `quantityReserved > 0` with no matching CONFIRMED lines, or reserved qty that cannot be fulfilled/cancelled through normal UX (e.g. inactive warehouse). Second form is **PARTIALLY CONFIRMED** via code path; first form **UNVERIFIED** in production data.

---

### I. Product lifecycle after historical transactions

| Change | Safeguard | Historical effect |
|---|---|---|
| stocked → non_stocked | Blocked if on-hand/reserved/open committed docs | If cleared then flipped: old movements remain; product now non-stocked — history can confuse reports filtered by current type |
| non_stocked → stocked | Blocked if open PO/sales committed | Then needs opening before stock ops |
| Archive | Full open-work blockers including on-hand | Soft status; rows retained |
| Rename product | Allowed when metadata editable | Sales: `nameSnapshot` OK. **Movements / hub movement lists use current name** — historical label drift |
| Change SKU code | Locked once used in stock/docs (`changeSkuCode` + `isSkuUsed`) | Prevents code rewrite after history — **good** |
| Change unitLabel | Allowed | Sales snapshot preserves label; movements do not |
| Quantity mode measured→discrete | Blocked if fractional balances/open lines | Does not rewrite history |

**Conclusion:** Sales commercial snapshots are necessary but **not sufficient** for full historical integrity of inventory views. Movement-centric reports can reflect **current** product attributes. This is a **reporting / integrity limitation** (MEDIUM), not an engine corruption bug.

---

### J. Inventory imports vs manual operations

Evidence: `server/inventory/inventory-import-service.ts`.

| Rule | Manual | Import |
|---|---|---|
| Uses `initializeOpeningStock` / `receiveStock` | Yes | Yes (per row) |
| Quantity mode | Enforced in commands | Same |
| Non-stocked | Physical gate `SKU_NOT_STOCKABLE` | Same (type loaded in resolve but rejection via command) |
| Store/org isolation | WH in store; SKU in store org | `resolveRowRefs` enforces |
| Opening already set | `OPENING_ALREADY_SET` | Same per row |
| Duplicate WH+SKU **in file** | N/A | **422** reject entire commit start |
| Transaction boundary | One command = one txn | **Each row = separate command/txn** — partial success |
| Re-submit batch | — | Openings mostly fail safe; **receipts double** (**G23**) |
| Product CSV import | Creates products, not stock | Separate path; `service`→`non_stocked` preserved |

**Verdict:** Import **reuses** manual mutation commands (good rule parity) but **weaker batch atomicity and replay safety** than single manual calls. Treat as **operational correctness** gap (HIGH for receipt mode), not a separate inventory engine.

---

## 4. Corrected gap register

Retain parent IDs G1–G22. Severity/type refined where validation changed meaning.

| ID | Business problem | Current behaviour | Evidence | Severity | Type | Dependencies | Next action |
|---|---|---|---|---|---|---|---|
| **G1** | Concurrent openings can double on-hand | Check before balance lock; no unique index | `initializeOpeningStock`; no migration unique; sequential tests only | **CRITICAL** | Correctness defect | None | Post-lock recheck + partial unique index (after duplicate scan) |
| **G2** | Replay of some writes duplicates stock | POS/orders/transfers/PO largely state-safe; ad-hoc receive/adjust/import receipt not | Matrix §2.B | **HIGH** (narrowed) | Correctness / ops | G1 for opening; G23 for import | Idempotency or unique refs for receive/adjust/import — **not** generic framework |
| **G3** | Balance vs ledger drift undetected | No checker | Absence of tooling | MEDIUM | Correctness detection | — | Read-only integrity job (G26) |
| **G4** | Nullable org on balance/movement | Expand incomplete | schema comments M5/M7 | MEDIUM | Foundation integrity | Release 2 contract | Complete when scheduled |
| **G5** | Lot/serial appear supported | Stored + UI labels; no enforcement | validations, ProductFormPanel, engine silence | HIGH honesty | Product honesty | PO interim UX choice | Hide + API reject until G19 |
| **G6** | Cannot reverse fulfilled sale into stock | Cancel blocked after FULFILLED | `cancelOrder` | HIGH | Missing operational workflow | Returns policy decisions | Design returns MVP after reliability |
| **G7** | Cannot return received supplier goods | Cancel PO keeps received stock (**correct**); no return cmd | `cancelPurchaseOrder` + test | HIGH | Missing operational workflow (**not** cancel defect) | Returns policy | Supplier return / reverse receipt |
| **G8** | Low stock ignores reserved / inbound | `onHand ≤ reorderPoint` | `stockStatus` helpers | MEDIUM | Reporting / planning limitation | Define projected formula | Available-aware alerts |
| **G9** | No formal period movement report | Movement list only | APIs | MEDIUM | Reporting limitation | — | Period summary query |
| **G10** | No trustworthy inventory value / margin | PO cost + last-cost display only | schema; hub | HIGH if claiming margins | Architectural limitation | **PO costing lane** (§2.E) | Do not add cost columns until policy chosen |
| **G11** | No partial fulfilment | All-or-nothing fulfil | `fulfillOrder` | MEDIUM | Missing workflow | Wholesale demand | PO decision |
| **G12** | No MA/FIFO COGS | Absent | — | HIGH before ERP | Future enterprise / accounting | G10 policy; G13 | After PO chooses method |
| **G13**–**G16** | GL / recon freeze / invoice match / LCV | Absent | — | — | Future / deferred | Accounting scope | Defer |
| **G17**–**G22** | Multi-UOM, bins, lot engine, mfg, cross-store, auto-reorder | Absent / inert | — | — | Future / N/A | Customer evidence | Defer |
| **G23** *(new)* | Import receipt replay / partial batch doubles or splits stock | Per-row txn; receipt re-import applies again | `commitInventoryImport` | HIGH | Correctness defect | G2 | Batch txn and/or batch idempotency; block duplicate receipt refs |
| **G24** *(new)* | Deactivate warehouse strands reserved stock | Soft deactivate without open-commitment check | `deleteWarehouse` | HIGH | Correctness / ops defect | Reservation model | Block deactivate when reserved/open transfers/orders; or force cancel path |
| **G25** *(new)* | Stale reservations indefinitely | No expiry | order/reserve code | MEDIUM | Operational capability | Ops policy | PO: expiry vs manual discipline |
| **G26** *(new)* | No integrity/rebuild tooling | Manual only | — | MEDIUM | Foundation | G3 | Read-only checker first |

---

## 5. Business-rule clarification register (product-owner)

### Required before immediate reliability work

1. Authorize **G1** fix approach (app post-lock check vs unique index vs both).  
2. Authorize handling of any **existing duplicate openings** if found during pre-migration scan.  
3. Interim **trackingPolicy** UX: hide vs API-reject vs “unsupported” badge (**G5**).  
4. Warehouse deactivate policy when commitments exist (**G24**).

### Required before returns implementation

5. Sales return MVP: always restock vs restock/write-off; authorization role.  
6. Supplier return: required now vs adjustment workaround.  
7. Linkage rules to original sale/receipt (mandatory vs optional).

### Required before valuation work

8. Costing lane: quantity-only vs explicit stamps vs moving average vs FIFO (**blocks G10/G12 schema**).  
9. Whether opening stock must capture value when costing is enabled.  
10. How transfers should carry cost under the chosen lane.

### Can remain deferred

11. Multi-UOM conversion tables.  
12. Transit warehouse balances vs document-based in-transit reporting.  
13. Partial fulfilment.  
14. Cross-store transfers.  
15. Lot/serial enforcement engine.  
16. GL / landed cost / manufacturing.  
17. Reservation expiry automation vs operational cancellation discipline.

**Do not reopen:** independent Service catalogue; Product CSV `service` → `non_stocked` preserve.

---

## 6. Revised implementation dependencies

```
[PO: G1 approach] ──► G1 opening exclusivity
                              │
                              ▼
                    G23 import batch/replay hardening  ←── can start after G1 design known
                              │
                    G2 narrowed: ad-hoc receive (+ adjust) replay
                              │
                    G24 warehouse deactivate vs commitments
                              │
                    G5 trackingPolicy honesty (no engine)
                              │
                    G26/G3 read-only integrity checks
                              │
          ┌───────────────────┴───────────────────┐
          ▼                                       ▼
[PO: returns policy]                    [PO: costing lane]
          ▼                                       ▼
   G6 sales returns                      G10 explicit cost OR skip
   G7 supplier returns                   G12 MA/FIFO only if chosen
          │                                       │
          └──────────► G8/G9 reporting ◄──────────┘
                              │
                    [PO: transit reporting Option 1]
                              │
                    Deferred: G11, G17–G22, G13–G16, G25 automation
```

**Independent now (no schema costing):** G1 design spike, G5 UI/API honesty, G24 policy spike, G26 checker design, Option-1 in-transit query spike.  
**Blocked on PO decisions:** G10/G12 (costing), returns field design (G6/G7), transit WH (Option 2).

---

## 7. Explicit non-scope

This validation **does not authorize**:

- Product or inventory implementation  
- Service catalogue implementation or modification  
- Schema or migration changes (including the opening unique index)  
- Applying migrations or mutating databases  
- Production access or changes  
- Adding ERPNext features solely because they appear in the reference  

Await product-owner review of this addendum and the parent audit before any implementation.

---

## Appendix — Repository state (validation run)

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Dirty tree | Preserved (Setup Agent, Service Phase 1, nav/RBAC, related test edits, untracked docs/agents) |
| File written | `docs/modules/product-inventory-audit-validation-addendum.md` only |
| Tests executed | None (analysis from source + existing test **names/assertions** as evidence of coverage gaps) |
| DB mutations | None |
