# Client demo — configuration foundation  
## Organization → locations (shops) → warehouses (stock areas)

Use this **before** the products / till demos. Goal: the client can draw the map themselves and never confuse **shop** with **warehouse**.

**Product in UI:** Counterstock  
**Runtime:** 20–28 minutes  
**Next script:** [`DEMO_PRODUCTS_WALKTHROUGH.md`](./DEMO_PRODUCTS_WALKTHROUGH.md) (catalogue → enable → price → warehouse qty)  

---

## 0. Reset (before the client sits down)

```bash
cd bkg-stock-app
docker compose up -d          # if Postgres isn’t running (:5435)
npm run demo:reset:empty
# npm run dev   — if the app isn’t already up
```

Open a private/logged-out browser at `/login`.

| Use | Email | Password |
|-----|-------|----------|
| **This demo only** | `admin@bkg.local` | `12345678` |

Contoso Commerce · OWNER · **Business** (unlimited locations).

| Do not use | Why |
|------------|-----|
| `free-owner@bkg.local` | Free plan blocks a second shop mid-demo |
| `*@buildright.local` / `demo:reset:client` | Already configured for POS — skips this story |
| `demo:reset` (explore) | Contoso already has two shops — you can’t “create from zero” |

---

## 1. One picture to keep on a whiteboard / second screen

```
Organization = the business (company account)
│
├── Location / shop A          ← switch these in the header
│     ├── Main warehouse       ← created automatically with the shop
│     └── (optional) Back room ← “Add warehouse” — still inside shop A
│
└── Location / shop B
      └── Main warehouse       ← a different Main; not shared with A
```

**Teaching sentence (use twice — open and close):**  
“The business owns shops. Each shop owns stock areas. You always work inside one shop at a time.”

---

## 2. Vocabulary card (say vs UI)

| You say | UI label | Meaning |
|---------|----------|---------|
| Business / company | Organization (e.g. Contoso Commerce) | Billing, plan, who owns the account |
| Shop / branch / site | Location / store | Place you trade; active context in the header |
| Stock area / stock room | Warehouse | Where quantity is counted **inside** that shop |
| Main | Main warehouse | Default stock area created with every new shop |

**Never say:** “warehouse = shop” or “add warehouse to open a branch.”

---

## 3. Names to use live (keep exact)

| Step | Name | Code |
|------|------|------|
| Shop 1 | `Nairobi Main` | `NRB-MAIN` |
| Stock area 2 (shop 1 only) | `Back room` | `NRB-MAIN-BACK` |
| Shop 2 | `Westlands Branch` | `NRB-WEST` |
| Placeholder product (setup gate) | `Demo Widget` | — (leave stock blank) |

---

## 4. Live flow

### Act A — Frame the business (2 min)

**Login** → `admin@bkg.local` / `12345678`

**Expect:** Welcome / first-location onboarding (empty seed). Not a till. Not warehouses yet.

**Say:**  
“This login is the business owner. There is no shop yet — Counterstock doesn’t invent one. First we create locations under the business.”

Point (when visible later) at header: **organization name** + **active location**.

**Do not** dig into Billing yet unless asked; park: “Plan sits on the business; shops sit under the plan.”

---

### Act B — First location = first shop (4 min)

1. **Start with your first location**  
2. Name `Nairobi Main` · Code `NRB-MAIN`  
3. Continue  

**Say:**  
“This is shop one — Nairobi Main. Creating a shop also creates a default stock area called Main warehouse so you can hold inventory later. You did not create a second shop; you created the room where stock will live inside this shop.”

**Product step (required):** add `Demo Widget`, leave opening stock empty, continue into workspace.

**Say:**  
“We’re only unlocking the workspace with a placeholder. Products are the next demo — today is structure.”

**Land:** `/workspace` · header shows **Nairobi Main**.

**Show once:** Overview — “Everything here is for the shop in the header.”

---

### Act C — Open Warehouses and teach the default (4 min)

Go to **Stock → Warehouses** (`/workspace/warehouses`).

**Expect:** one row — **Main warehouse** (type main).

**Say (slowly):**  
1. “This list is only for **Nairobi Main** — the shop we’re in.”  
2. “Main was created for us when we created the shop.”  
3. “If I had another shop selected, I’d see that shop’s warehouses — not this list shared across branches.”

Optional: **Settings** (Administration) — rename/code of the **shop**, not the warehouse.  
**Say:** “Settings edit the location. Warehouses edit stock areas inside it.”

---

### Act D — Add a warehouse = second stock area in this shop (4 min)

1. **Add warehouse**  
2. Name `Back room` · Code `NRB-MAIN-BACK` · type satellite (or leave default)  
3. Create  

**Expect:** two rows under Nairobi Main: Main + Back room.

**Say:**  
“Add warehouse means: this shop also keeps stock in another physical place — counter vs back room, shop floor vs yard. It does **not** open Westlands. Westlands is another location.”

**Client check question (ask them):**  
“If I want a second branch across town, do I add a warehouse or a location?”  
**Answer you want:** location / new store.

---

### Act E — Second location = second shop (5 min)

1. Header **store switcher** → **New store**  
2. Name `Westlands Branch` · Code `NRB-WEST`  
3. Create  

**Expect:** active context becomes Westlands (or select it).

Go to **Warehouses**.

**Expect:** only **Main warehouse** again — Westlands’ own Main. **Back room is gone from the list** (it belongs to Nairobi).

**Say:**  
“Two shops, each with its own Main. Same label, different places. Nairobi’s Back room never appears here — stock areas don’t cross shops.”

Switch header → **Nairobi Main** → Warehouses → Main + Back room return.

**Say:**  
“Switch shop, switch the world: stock areas, and later products enabled, prices, till, and customers for that shop.”

---

### Act F — How work is always scoped (3 min)

With two shops available:

1. Switcher: show both names under the organization  
2. Optional: log out → log in → **Select your store** if prompted  

**Say:**  
“You cannot run the till or count stock ‘in the air.’ You pick a shop first. Owners see every shop; staff can be limited to assigned shops later.”

**Light Team glance (optional, 1 min):** Administration → Team — “People belong to the business; access to shops is assigned. We won’t invite anyone in this pass.”

---

### Act G — Close the configuration story (2 min)

Recap on the whiteboard:

| Layer | Example from demo | Client decision |
|-------|-------------------|-----------------|
| Organization | Contoso / their company | One business account |
| Locations | Nairobi Main, Westlands | How many shops? |
| Warehouses | Main; Back room on Nairobi only | How many stock areas per shop? |

**Bridge to products (next session):**  
“Next we add what you sell. The catalogue lives with the business; each shop chooses what it sells and at what price; quantities live on a warehouse inside that shop.”

→ Continue with [`DEMO_PRODUCTS_WALKTHROUGH.md`](./DEMO_PRODUCTS_WALKTHROUGH.md) (same login / same shops).

**Do not start Products mid–config act** unless they insist — finish the org → shop → warehouse picture first.

---

## 5. Objection / confusion cheatsheet

| Client says | You answer |
|-------------|------------|
| “So Main is my shop?” | “No — Main is the default stock area **inside** the shop named in the header.” |
| “Why only one Main if I have two shops?” | “You’re viewing one shop. Switch location — each has its own Main.” |
| “I’ll add a warehouse for the other branch.” | “That keeps stock under **this** shop. For a branch, use **New store**.” |
| “Can stock move between Nairobi and Westlands?” | “Transfers today are between warehouses **of the same shop**. Cross-shop is a different conversation — not this demo.” |
| “Who creates shops?” | “Owner or admin of the business. Floor staff work inside shops they’re given.” |

---

## 6. Claim / don’t claim

**Claim**

- Business → many locations → each location has stock areas  
- Every new location gets Main automatically  
- Add warehouse = more areas in the **current** location  
- Header switcher changes which location you’re configuring  

**Don’t claim**

- Full multi-branch stock transfer story  
- Products, prices, till, M-Pesa  
- That warehouse names must be unique across the whole business (they’re per shop)

---

## 7. After the meeting

```bash
# Rehearse this foundation again
npm run demo:reset:empty

# Later: products + till (prepared single shop)
npm run demo:reset:client
# → docs/CLIENT_DEMO_WALKTHROUGH.md
```

Related shorter script (shops only): [`DEMO_MULTI_SHOP_WALKTHROUGH.md`](./DEMO_MULTI_SHOP_WALKTHROUGH.md)  
This document is the **full configuration phase** — prefer it when teaching org + warehouse together.
