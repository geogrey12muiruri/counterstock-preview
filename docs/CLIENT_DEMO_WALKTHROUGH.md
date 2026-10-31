# BuildRight client demo — core workflow guide

Use this when presenting BKG Stock to a hardware / electrical / plumbing retail client.

**Demo tenant:** BuildRight Hardware · **BuildRight Main Shop**  
**Reset (optional):** `npm run demo:reset:client`  
**Password (all local accounts):** `12345678`

| Account | Role | Use in demo |
|---------|------|-------------|
| `owner@buildright.local` | OWNER | Full tour, pricing, stock, purchasing |
| `manager@buildright.local` | ADMIN | Ops without “owner” framing |
| `cashier@buildright.local` | OPERATOR | Till / sales floor |

**Ready SKUs:** `EL-SW-1G`, `PL-TAP-BIB`, `HW-ANG-50`, `HW-BOLT-M10`, `EL-SOCK-13A`

Suggested runtime: **25–35 minutes** (+ Q&A).

---

## What to claim (and what not to)

**Say:** inventory control by store/warehouse, catalogue + store sell prices, counter till sales with receipts, stock that drops when you sell, orders visibility, purchasing inbound.

**Do not claim yet:** automated M-Pesa STK, returns/refunds, barcode database (scan works as SKU code), fractional/metre sales engine, dedicated cashier-only role, multi-till cash-up, offline POS. Capability map: `docs/POS_SCOPE_OVERVIEW.md`.

---

## Demo flow (recommended order)

### 0. Setup (2 min, before the client sits down)

1. App running; DB migrated; BuildRight seed loaded.
2. Browser ready at `/login`.
3. Optional: open Till in one tab, Products hub in another.

---

### 1. Shop context (3 min) — Owner

**Login:** `owner@buildright.local`

**Show**

- Organization / store in the header: BuildRight · Main Shop.
- Sidebar groups: Catalogue, Stock, Sales, Purchasing.

**Say:** “Everything you do is scoped to the shop you’re working in. Stock and prices are store-aware.”

---

### 2. Catalogue → price for the till (5 min) — Owner

**Path:** Products → open any product (e.g. search or click through to a bolt / switch).

**Show**

- Hub opens with **Sell price** and **Stock at a glance** first.
- Change or confirm price → **Save**.
- Status: enabled in store / sellable.

**Say:** “The product record is the catalogue. The sell price is what the till charges for *this* shop. Past receipts stay as they were.”

**Optional:** briefly open Inventory to show warehouse on-hand vs available.

---

### 3. Point of sale — cash sale (7 min) — Cashier

**Logout → login:** `cashier@buildright.local`  
**Path:** Sales → **Till**

**Show**

1. Search / “scan” `EL-SW-1G` (or type name).
2. Cart line with store price.
3. Optional customer (or leave Walk-in).
4. Cash → leave tender blank for exact, or enter more to show change.
5. **Complete sale** → receipt number `POS-…`.
6. **Print receipt** (or show on screen) → **New sale**.

**Say:** “One action sells, takes payment, prints a receipt, and reduces stock. No separate ‘fulfill order’ step on the till.”

**Proof of stock:** open the same product hub or Inventory — available quantity down by 1.

---

### 4. Other tenders (3 min) — Cashier

Still on Till:

1. Sell `PL-TAP-BIB` with **Mobile money** + a fake reference (e.g. `QH123456`).
2. Sell `HW-ANG-50` with **Card** + optional auth code.

**Say:** “Mobile money and card are recorded with a reference for your books. This is not live STK Push yet — that can be a later phase.”

---

### 5. History & reprint (3 min) — Cashier

On Till, right column **Sales history**:

1. Click a recent receipt (or enter receipt # → Open).
2. Show same totals / payment / lines.
3. **Print receipt** again.

**Say:** “Cashiers can look up today’s ticket without calling a manager for a reprint.”

---

### 6. Back office sees the same sale (4 min) — Owner or Cashier

**Path:** Sales → **Orders**

**Show**

- Row with **POS** channel + receipt number, status **Fulfilled**.
- Open detail: payment, tender/change, no Confirm / Fulfill / Cancel (till sales are already done).
- Contrast (optional): **New order** for a slow counter/document sale (draft → confirm → fulfill) if you want to show the other path.

**Say:** “Till sales land in the same sales ledger as documents, but the till path is built for speed.”

---

### 7. Purchasing inbound (optional, 5 min) — Owner/Manager

**Path:** Purchasing → create/open a PO → receive stock (if comfortable with the seeded flow).

**Say:** “Buying and receiving increases on-hand; selling decreases it. One inventory engine.”

Skip if time is short — POS + stock + price already closes the retail story.

---

### 8. Close (2 min)

Recap board (verbal):

| Need | What you just saw |
|------|-------------------|
| Know what we sell | Products + categories |
| Price for the shop | Sell price on product hub |
| Know what’s on the shelf | Stock / warehouses |
| Serve the customer fast | Till + receipt |
| Find the sale later | History + Orders |
| Keep stock honest | Sale deducts inventory |

**Ask:** “Which matters most for go-live — returns, M-Pesa automation, or multi-branch next?”

---

## Short “5-minute” path (if interrupted)

1. Cashier → Till → sell `EL-SW-1G` cash → receipt.  
2. History → reopen receipt.  
3. Orders → same POS row.  
4. Owner → product hub → show sell price + stock drop.

---

## Talking points for objections

| Question | Answer |
|----------|--------|
| Where do I set price? | Product → hub → **Sell price** (not the list Edit form). |
| Does edit product change price? | No — Edit is catalogue; price is commercial per store. |
| Can we do returns? | Not in this build; stock adjust is ops-only. Planned as a dedicated returns flow. |
| M-Pesa? | Reference on the ticket today; gateway later. |
| Multiple shops? | Architecture is multi-store; this demo is one shop. Contoso seed shows store switch if needed. |

---

## Pre-demo checklist

- [ ] `demo:reset:client` or `db:seed:client` recently  
- [ ] Login works for owner + cashier  
- [ ] Till finds `EL-SW-1G` with a price  
- [ ] At least one warehouse has stock  
- [ ] After a test sale, history shows a `POS-…` receipt  
- [ ] Restart app after any migration (`prisma migrate` / generate)

---

## Related docs

- `docs/DEMO_ONBOARDING.md` — reset scripts & multi-tenant explore seed  
- `docs/POS_PHASE1.md` — POS hardening scope & open business decisions (BD-1…BD-6)  
- `docs/PRODUCT_HUB.md` / `docs/PRICING_PHASE1.md` — price vs catalogue  
