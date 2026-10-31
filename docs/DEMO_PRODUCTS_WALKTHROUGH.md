# Client demo — products (after configuration)

Continues from [`DEMO_CONFIG_FOUNDATION_WALKTHROUGH.md`](./DEMO_CONFIG_FOUNDATION_WALKTHROUGH.md).  
Assumes the client already understands: **organization → locations (shops) → warehouses (stock areas)**.

**Product in UI:** Counterstock  
**Runtime:** 18–25 minutes  
**Stop before:** full till walkthrough (hand off to [`CLIENT_DEMO_WALKTHROUGH.md`](./CLIENT_DEMO_WALKTHROUGH.md) or a short till teaser at the end)

---

## 0. Where you should be

**Ideal (seamless):** same session/browser as the config demo — still logged in as `admin@bkg.local`, with:

| Layer | From config demo |
|-------|------------------|
| Business | Contoso Commerce |
| Shops | `Nairobi Main` + `Westlands Branch` |
| Warehouses | Nairobi: Main (+ optional Back room); Westlands: Main |
| Placeholder | `Demo Widget` (ok to ignore or reuse) |

**If the DB was wiped or you’re starting cold:**

```bash
docker compose up -d
npm run demo:reset:empty
# Log in admin@bkg.local / 12345678
# Run Acts B–E of DEMO_CONFIG_FOUNDATION (two shops) — skip teaching warehouse theory again
```

Do **not** use `demo:reset:client` for this teaching pass — BuildRight already has a full catalogue and hides “create + enable per shop.”

Password: `12345678` · Account: `admin@bkg.local` only.

---

## 1. Picture to leave on the whiteboard

```
Business catalogue          Product / SKU / Category   (shared)
        │
        ├─ Shop A (Nairobi Main)
        │     ├─ Enabled? yes/no
        │     ├─ Sell price (KES) for this shop
        │     └─ Qty on Main / Back room     ← warehouses
        │
        └─ Shop B (Westlands)
              ├─ Enabled? (separate)
              ├─ Sell price (separate)
              └─ Qty on Westlands Main       ← starts empty
```

**Teaching sentence:**  
“The product is defined once for the business. Each shop decides whether it sells it, at what price, and how many it has in each stock area.”

---

## 2. Vocabulary (products layer)

| You say | Lives on | UI |
|---------|----------|-----|
| Catalogue item / product | Business | Products list / Product Hub |
| SKU / code | Business (on the product) | Hub header / list |
| Selling here / not selling here | **Shop** | Enabled in store / Disabled |
| Price on the till | **Shop** | Sell price (hub) |
| How many we have | **Warehouse** inside the shop | Stock at a glance / Inventory |

**Never say:** “Creating a product creates stock in every shop.”

---

## 3. Names for the live pass

| Item | Value |
|------|--------|
| Stay on shop first | **Nairobi Main** (header) |
| New product | `Copper pipe 15mm` |
| Category (optional) | Create `Plumbing` if none — or skip |
| Sell price (Nairobi) | `450` |
| Opening stock (Nairobi Main) | `20` |
| Optional: Back room qty | `5` (only if Back room exists from config) |
| Westlands price | `475` |
| Westlands opening | `8` on Westlands Main |

---

## 4. Live flow

### Act A — Bridge from configuration (1 min)

Header: confirm **Nairobi Main**.

**Say:**  
“We have the business and the shops. Warehouses are ready to hold quantity. Now we add what you sell — without forgetting that price and stock are per shop.”

Open **Catalogue → Products**.

---

### Act B — How the list is scoped (2 min)

On Products:

1. Note whether you’re viewing products **for this store** vs **all catalogue** (toggle / filter if present — “enabled at Nairobi” vs whole catalogue).  
2. Point at `Demo Widget` if it appears — “leftover from setup; not our teaching product.”

**Say:**  
“The list can show what this shop sells, or the full business catalogue. Enabling is how a catalogue item becomes sellable here.”

---

### Act C — Create a real product (4 min)

1. **Add product** (or equivalent create).  
2. Name: `Copper pipe 15mm`  
3. Keep **enabled / sales enabled** for this store checked.  
4. Category: optional `Plumbing`.  
5. Save / create.

**Say:**  
“This writes the catalogue record for the business and turns it on for Nairobi Main. We still have no quantity until we put stock in a warehouse — enablement is not stock.”

Open the product → **Product Hub**.

---

### Act D — Product Hub: price then stock (6 min)

On the hub for `Copper pipe 15mm`:

1. Status: **Enabled in store** (Nairobi).  
2. **Sell price** → enter `450` → **Save**.  

**Say:**  
“This is what the till will charge **in Nairobi**. Past sales won’t change if we edit it later. Westlands can be different.”

3. **Stock at a glance** — show Main (and Back room if present) at 0 / empty.  

**Say:**  
“Quantity lives on the warehouse under this shop — same idea we taught on the Warehouses page.”

4. Put stock on **Main**:
   - From hub stock actions, or **Inventory** → find the row → **Opening stock** / set opening  
   - Warehouse: **Main warehouse** · Qty `20`  

**Say:**  
“Opening stock is the first count for this area. After that, receives and adjustments keep the ledger honest.”

5. Optional: opening or receive `5` on **Back room** — only if that warehouse exists.  

**Say:**  
“Two areas in one shop; two balances. Transfers can move between them later — still inside Nairobi.”

---

### Act E — Same product, other shop (6 min) — the multi-shop proof

1. Header → **Westlands Branch**.  
2. Products → open `Copper pipe 15mm` (via all catalogue if not on the Westlands-enabled list).  

**Expect:** not configured / disabled / no Westlands price / no Westlands qty (or empty Main).

**Say:**  
“Same pipe in the business catalogue. Westlands has not adopted it yet — and has no stock.”

3. Enable for Westlands (hub or edit enablement).  
4. Sell price `475` → Save.  
5. Opening stock `8` on Westlands **Main warehouse**.

**Say:**  
“Now Westlands sells it at 475 with eight on hand. Nairobi is still 450 and twenty on Main — switch the header to prove it.”

6. Switch → **Nairobi Main** → hub: price 450, stock 20 (+ Back room if set).  
7. Switch → **Westlands** → 475 / 8.

**Client check question:**  
“If Nairobi runs out, does Westlands’ quantity drop?”  
**Answer you want:** No — separate warehouses under separate shops.

---

### Act F — Categories in one breath (optional, 2 min)

**Categories** → show/create `Plumbing`.

**Say:**  
“Categories organize the business catalogue. They don’t create stock or prices.”

Skip import/export unless asked — “file import exists; today we care about the model.”

---

### Act G — Close products; tease till (2 min)

Whiteboard recap:

| Decision | Where |
|----------|--------|
| What exists to sell | Business catalogue |
| Do we sell it here? | Shop enablement |
| At what price? | Shop sell price |
| How many / where in the building? | Warehouse under that shop |

**Say:**  
“Next time we ring a sale on the till: it uses this shop’s price and takes quantity from the warehouse you sell from — usually Main.”

Optional 60-second teaser (don’t derail): Till → search `Copper` → show price 450 or 475 matching the header shop → **do not complete** unless you want a stock drop demo.

Full POS script: `CLIENT_DEMO_WALKTHROUGH.md` (prefer `demo:reset:client` when the meeting is till-first).

---

## 5. Objection cheatsheet

| Client says | You answer |
|-------------|------------|
| “I added the product — why is Westlands empty?” | “Catalogue is shared; stock and price are per shop. Enable + open stock on Westlands.” |
| “One price for all branches?” | “You can set the same number twice; the system keeps them per shop on purpose.” |
| “Where do I type quantity on the product form?” | “You don’t — quantity is warehouse stock, not a field on the catalogue card.” |
| “Is SKU per shop?” | “SKU identifies the catalogue item for the business; shops enable it.” |
| “Back room vs Main — which does the till use?” | “Till picks a warehouse for the sale — typically Main; Back room is for storage splits.” |

---

## 6. Claim / don’t claim

**Claim**

- One catalogue for the business  
- Enablement + sell price per shop  
- Quantity per warehouse inside the shop  
- Hub is the place to see price + stock together for the active shop  

**Don’t claim**

- Automatic sync of stock across shops  
- Live M-Pesa / card rails  
- That Demo Widget is meaningful  
- Full purchasing / GRN in this pass  

---

## 7. Handoffs

| Next meeting | Reset / doc |
|--------------|-------------|
| Rehearse products again | Stay on empty+config state, or `demo:reset:empty` + short config + this script |
| Till / receipts / POS ledger | `npm run demo:reset:client` → [`CLIENT_DEMO_WALKTHROUGH.md`](./CLIENT_DEMO_WALKTHROUGH.md) |
| Config again | [`DEMO_CONFIG_FOUNDATION_WALKTHROUGH.md`](./DEMO_CONFIG_FOUNDATION_WALKTHROUGH.md) |
