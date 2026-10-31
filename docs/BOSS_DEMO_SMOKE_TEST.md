# BKG Stock — Boss demo & smoke-test guide  
### Live walkthrough + WhatsApp / Meta messaging cost note

| | |
|---|---|
| **Prepared by** | Gregory — **BKG Consulting Africa** |
| **Product** | BKG Stock (Next.js + Neon Postgres) |
| **Audience** | Internal leadership / client demo prep |
| **Live demo** | https://bkg-stock-app.vercel.app/login |
| **Health** | https://bkg-stock-app.vercel.app/api/health → expect `database: ok` |
| **Related** | [`CLIENT_PROPOSAL_MULTI_SHOP.md`](./CLIENT_PROPOSAL_MULTI_SHOP.md) · [`DEPLOY.md`](./DEPLOY.md) |

---

## 1. Before you start (2 minutes)

1. Open **https://bkg-stock-app.vercel.app/login** (or local `http://localhost:3000/login` if demoing offline).  
2. Confirm health: `/api/health` shows `"database":"ok"`.  
3. Sign in:

| Account | Password | Role |
|---------|----------|------|
| `admin@bkg.local` | `12345678` | Admin — full store control |
| `operator@bkg.local` | `12345678` | Operator — store ops (optional second pass) |

4. Select **Demo Store** (explore seed) if prompted.  
5. You should land in the **workspace** (dark sidebar): Overview, Products, Inventory, Transfers, Orders, Customers, Warehouses, Team, Settings.

**Talk track:** “One cloud system for catalogue, multi-location stock, and inter-warehouse transfers — phone and desktop.”

---

## 2. Mental model (say this once)

| Concept | What it is in BKG Stock |
|---------|-------------------------|
| **Store** | The business unit (Demo Store) |
| **Warehouse** | A physical location / shop under that store (e.g. Main, Satellite) |
| **SKU** | Stable product identity; quantities live at **warehouse × SKU**, not on the product alone |
| **Ledger** | Every Opening / Receive / Adjust / Transfer writes an append-only **movement**; History is read-only audit |

There is **no** separate “warehouse center” page yet. Location master data = **Warehouses**; stock work = **Inventory** (filter by warehouse); moves = **Transfers**.

---

## 3. Smoke-test script (≈ 20–25 minutes)

Follow in order. Tick each box as you go.

### A. Overview & setup (≈ 2 min)

- [ ] Sidebar → **Overview** — counts for products, warehouses, inventory, team.  
- [ ] Note **Get this store ready** checklist if shown (warehouse → catalogue → stock → team).  

**Say:** “After login, operators work inside one active store. Admin can switch stores when multi-tenant.”

---

### B. Warehouses — locations (≈ 3 min)  
URL: `/workspace/warehouses`

- [ ] Confirm **two** locations (typically **Main** and **Satellite**).  
- [ ] **Edit** one (name / code / address) → save → list updates.  
- [ ] Optional: create a third warehouse (e.g. Overflow), then **deactivate** it.  
- [ ] Confirm you **cannot** remove the last active warehouse carelessly.

**Say:** “For an 8-shop client, each shop maps to a warehouse under one store — unless they need fully separate legal entities (cross-store transfers later).”

**Honest gap:** No dedicated `/warehouses/[id]` “warehouse HQ” page; stock for a location is Inventory filtered by that warehouse.

---

### C. Catalogue — products (≈ 3 min)  
URL: `/workspace/products`

- [ ] Open **Products** — seeded and/or imported SKUs visible.  
- [ ] Confirm items are **enabled for this store** (needed for stock actions).  
- [ ] Optional: show **Import** / export if you prepared a small spreadsheet.

**Say:** “Shared catalogue; each store enables what it sells or stocks.”

---

### D. Inventory — opening, receive, adjust (≈ 8 min)  
URL: `/workspace/inventory`

**Controls (keep the demo here, not in long copy):**

- Warehouse filter · Search · **Zero stock** · **Low only** · **Import stock**

#### D1 — Opening (first time for a warehouse × SKU)

- [ ] Filter warehouse → **Main**.  
- [ ] Enable **Zero stock** if the list looks empty.  
- [ ] Pick one product with no opening yet → **Opening** → enter e.g. `50` → Confirm.  
- [ ] **On hand** / **Available** update.

#### D2 — Receive (goods in)

- [ ] Same row → **Receive** → e.g. `+10` → Confirm.  
- [ ] On hand increases (e.g. 50 → 60).

**Say:** “Receive is normal inbound after opening exists. It is not a free-typed overwrite of stock.”

#### D3 — Adjust (corrections)

Open **Adjust** and explain the two modes:

| Mode (UI label) | Meaning | Example |
|-----------------|---------|---------|
| **Change by (+/−)** | Enter the **difference** | On hand 60; enter `-2` (damage) → 58 |
| **Set to count** | Enter **physical count**; system applies the delta | On hand 58; count `55` → becomes 55 |

- [ ] Run one **Set to count** with reason **Count**.  
- [ ] Run one **Change by (−)** with reason **Damage**.

**Say:** “Adjustments always require a reason — audit trail for the accountant and for loss control.”

#### D4 — History (ledger, read-only)

- [ ] On a stocked row, click **History** → `/workspace/inventory/<id>`.  
- [ ] Point to types: `OPENING_STOCK`, `RECEIPT`, `ADJUSTMENT` with **before → after**, actor, notes.

**Say:** “History is the ledger — display and proof. No edit/delete of past lines. To fix stock, post another Adjust.”

**History is not linked until a balance exists** (after Opening). Rows without opening only show **Opening**.

---

### E. Second location — prepare for transfer (≈ 2 min)

- [ ] Inventory → filter **Satellite**.  
- [ ] Same SKU → **Opening** with a small qty (e.g. `5` or even `1`).  

**Why:** Receive on transfer into a destination requires that SKU already have an **opening** at that warehouse (honest lifecycle).

---

### F. Transfers — Main → Satellite (≈ 5 min)  
URL: `/workspace/transfers`

- [ ] **New transfer** → From **Main** → To **Satellite**.  
- [ ] Add line: the SKU you stocked · qty e.g. `5` (≤ available on Main).  
- [ ] Create → status **Draft**.  
- [ ] **Ship** → **In transit** (Main on-hand drops; ledger `TRANSFER_OUT`).  
- [ ] **Receive** → **Completed** (Satellite rises; `TRANSFER_IN`).  
- [ ] Spot-check **Inventory** on both warehouses.

Optional second pass: create a draft → **Cancel**; or ship then cancel to show restock to source.

**Say:** “Same-store inter-shop moves: draft → ship → receive. This is live today for multi-location ops.”

**Deferred (do not oversell):** cross-store transfers, partial receive, invoices/Stripe, returns, formal P&L.

---

### F2. Customers + sales order (≈ 5 min)  
URL: `/workspace/customers`, `/workspace/orders`

- [ ] **Customers** → Add customer (or use seeded Retail Partner Co).  
- [ ] **Products** → open a product hub → set **Current selling price** for the active store (optional).  
- [ ] **Orders** → New order from **Main**, pick SKU (price prefills when set; can override) · walk-in OK.  
- [ ] **Confirm** → Inventory **Available** drops (Reserved rises on balance detail).  
- [ ] **Fulfill** → On hand drops; History shows `SALE`.  
- [ ] Optional: second draft → Confirm → **Cancel** → reserved released.

**Say:** “Sales consume stock honestly: reserve on confirm, issue on fulfill. Store price is a default — the order line keeps what you charged.”

---

### F3. Suppliers + purchase order (≈ 5 min)  
URL: `/workspace/suppliers`, `/workspace/purchasing`

- [ ] **Suppliers** → confirm seeded Acme Supplies (or add one).  
- [ ] **Purchasing** → New PO to **Main**, 1 line + unit cost → draft.  
- [ ] **Mark ordered** → stock unchanged.  
- [ ] **Receive** partial qty → Inventory on hand rises; History shows `RECEIPT`.  
- [ ] Optional: receive remainder → status **Received**.

**Say:** “Buying stock is document-first: order the PO, then receive into the warehouse. Partial receipts are supported.”

---

### G. Close the loop (≈ 1 min)

- [ ] Overview or Inventory — numbers still coherent.  
- [ ] Logout / login as **operator** (optional) to show role boundaries.  
- [ ] `/api/health` still `ok`.

---

## 4. Suggested click path (one pass)

```
Login → Demo Store
  → Warehouses (2 locations)
  → Products (enabled SKUs)
  → Inventory / Main → Opening → Receive → Adjust → History
  → Inventory / Satellite → Opening (small)
  → Transfers → Ship → Receive
  → Customers → Orders → Confirm → Fulfill
  → Inventory spot-check both sides
```

---

## 5. What works today vs next build (for Q&A)

| Capability | Status in this demo |
|------------|---------------------|
| Multi-location stock | **Yes** (warehouses) |
| Opening / receive / adjust / import | **Yes** |
| Movement history (audit) | **Yes** (read-only) |
| Inter-warehouse transfers | **Yes** (same store) |
| Customers + sales orders | **Yes** (reserve → fulfill / SALE) |
| Phone / browser access | **Yes** (responsive web; PWA later optional) |
| Orders / POS / sale alerts | **Not yet** (next product slice) |
| Formal BS / P&L / cash flow | **Not in-app** (export / Phase B finance) |
| WhatsApp / Meta alerts | **Not built** — costed below for roadmap |

---

## 6. Meta / WhatsApp messaging — cost analysis

For owner alerts (low stock, sale made, daily digest), the fit is **WhatsApp Business Cloud API**, not Facebook Pages ads.

### 6.1 How Meta charges

| Category | Use in BKG Stock | Approx. list rate — **Kenya / Rest of Africa** (USD)* |
|----------|------------------|--------------------------------------------------------|
| **Utility** | Stock low, transfer done, order/sale notice, daily ledger digest | **~$0.004** / delivered message |
| **Authentication** | OTP / login codes | **~$0.004** band |
| **Marketing** | Promos, blasts | **~$0.0225** / delivered message |
| **Service** | Free-form chat in 24h user window | Free now; **paid from ~1 Oct 2026** (+ **1,000 free** service msgs / number / month) |

\*Rates move quarterly. Source of truth: [Meta WhatsApp Business Platform pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). Charge is on **delivery**.

### 6.2 Monthly Meta cost sketches (utility only)

| Profile | Volume | ≈ Meta cost / month |
|---------|--------|---------------------|
| Light — owner digests + few alerts | ~500 | **~$2** |
| Medium — owner + 8 managers | ~3,000 | **~$12** |
| Heavy — frequent sale pings | ~15,000 | **~$60** |
| Marketing blast 5,000 customers | 5,000 × $0.0225 | **~$112** that month |

Ops alerts for an 8-shop client are usually **tens of USD/month** at Meta’s meter — not thousands — if you avoid marketing blasts and “every sale to everyone.”

### 6.3 Full commercial stack

| Layer | Cost shape |
|-------|------------|
| Meta WhatsApp | Per-message pass-through (+ small margin) |
| Sender number | Business WhatsApp-capable number |
| BSP (Twilio, 360dialog, etc.) | Optional SaaS or markup — easier ops than raw Cloud API |
| BKG build | One-time: templates, webhooks, alert rules in product |
| Ongoing | Template QA, Meta Business verification, support |

### 6.4 Design rules that keep cost low

1. Use **utility** templates for ops — not marketing.  
2. Prefer **digests** (e.g. evening summary) over per-sale spam.  
3. Cap recipients (owner ± shop managers).  
4. Keep **in-app + email** free; WhatsApp as paid Package B add-on.  
5. Quote marketing separately if the client wants promos.

### 6.5 Proposal language (short)

> “WhatsApp alerts are optional. Meta charges roughly **$0.004 per utility message** into Kenya-class markets. For typical owner/manager stock and sales digests, expect on the order of **$5–60/month** in Meta fees, plus a small BKG alerts retainer. Marketing campaigns are priced higher and scoped separately.”

---

## 7. Demo credentials & links (tear sheet)

| Item | Value |
|------|--------|
| App | https://bkg-stock-app.vercel.app/login |
| Health | https://bkg-stock-app.vercel.app/api/health |
| Admin | `admin@bkg.local` / `12345678` |
| Operator | `operator@bkg.local` / `12345678` |
| Store | Demo Store (explore seed) |

**Security note:** Rotate Neon DB credentials if they were shared in chat; keep the repo private; do not demo with real client PII on the shared explore seed without a wipe/reseed.

---

## 8. One-minute close for the boss

> “We showed live multi-location stock: open stock, receive, adjust with audit history, and move stock between shops with ship/receive. That is the warehouse spine. Sales ledgers and WhatsApp alerts are the next build; WhatsApp ops messaging is cheap at Meta’s utility rates if we digest instead of spam. Formal accounting statements stay with the accountant via export until a finance bridge is scoped.”

---

*BKG Consulting Africa · Gregory · Smoke-test + Meta messaging cost · for internal / client demo use.*
