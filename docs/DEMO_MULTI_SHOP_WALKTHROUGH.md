# Client demo — create & manage multiple shops

Use this script when the goal is **locations (shops)**, not till/catalogue depth.

**Product name in UI:** Counterstock  
**Reset (required before the client sits down):**

```bash
cd bkg-stock-app
npm run demo:reset:empty
# app already running, or: npm run dev
```

**Account (only this one for the live path):**

| Email | Password | Role | Why |
|-------|----------|------|-----|
| `admin@bkg.local` | `12345678` | OWNER · Contoso Commerce · **Business** | Unlimited shops — safe for “create a second location” |

**Do not use in this demo:** `free-owner@bkg.local` (Free plan → second shop is blocked), BuildRight accounts (`*@buildright.local`), or `demo:reset:client` (already has one shop + stock).

Suggested runtime: **12–18 minutes**.

---

## Vocabulary — say this, UI shows that

| You say to the client | What they see in the product | What it is **not** |
|-----------------------|------------------------------|--------------------|
| **Shop** / **branch** / **location** | “Location” / “store” | Not a warehouse |
| **Stock area** (back room, main floor) | Warehouse (often auto-created as **Main**) | Not a second shop |
| **Business / company** | Organization (Contoso Commerce) | Invisible to day-to-day till work |

**Line to use once, early:**  
“Each shop is its own location. Inside a shop you can have stock areas. Creating a shop is not the same as adding a warehouse.”

---

## What to claim / not claim

**Claim**

- One login can run several shops under the same business.
- You always work in **one active shop** at a time (header switcher).
- Stock, till, customers, and sales for that shop stay separate.
- Creating a shop sets up a default stock area automatically.

**Do not claim in this pass**

- Till / payments / M-Pesa (use the BuildRight script later if needed).
- Full catalogue import, purchasing, transfers.
- That “warehouse = shop.”

---

## Prep checklist (before the client)

1. [ ] `npm run demo:reset:empty` finished without errors  
2. [ ] App open at `/login`  
3. [ ] Browser logged out (or private window)  
4. [ ] This script open on a second screen  
5. [ ] Names ready (use exactly these to stay crisp):

| Step | Location name | Code (optional) |
|------|---------------|-----------------|
| Shop 1 | `Nairobi Main` | `NRB-MAIN` |
| Shop 2 | `Westlands Branch` | `NRB-WEST` |
| First product (forced step) | `Demo Widget` | (accept defaults) |

---

## Live flow

### 0. Frame (30 sec)

**Say:** “I’ll start from a clean business with no shops yet — same as a new customer after signup. Then we’ll add two shops and switch between them.”

---

### 1. Sign in (1 min)

1. Go to `/login`
2. Email: `admin@bkg.local` · Password: `12345678`
3. Submit

**Expect:** Guided setup (**Welcome**), not the till and not a full empty dashboard.

**If you land on `/waiting`:** wrong account — log out and use `admin@bkg.local`.

**Say:** “The system won’t invent a shop. You create the first location yourself.”

---

### 2. First shop (3–4 min)

1. Welcome → **Start with your first location**
2. Location name: `Nairobi Main`
3. Code: `NRB-MAIN`
4. Create / continue

**Say:** “This is shop one. Behind the scenes we also create a default stock area so you can hold inventory later — you don’t manage that as a separate shop.”

**Do not open Warehouses yet** unless asked — it invites the warehouse≠shop confusion.

---

### 3. One product (2 min) — required to finish setup

Onboarding asks for a first product before the workspace is “complete.”

1. Name: `Demo Widget`
2. Finish / continue (opening stock optional — **skip** if offered)

**Say:** “We’re only adding a placeholder so the shop is usable. The point of this demo is locations, not the catalogue.”

**Expect:** Land in `/workspace` with **Nairobi Main** as the active shop (header).

---

### 4. Prove shop context (2 min)

On Overview (or header):

1. Point at organization + **Nairobi Main**
2. Optional: open **Warehouses** once — show **Main** — then leave

**Say:** “Everything in the sidebar is for this shop only. The stock area list is inside the shop.”

---

### 5. Second shop (3–4 min) — the multi-shop moment

1. Header store switcher → **New store**  
   (or `/stores/new`)
2. Location name: `Westlands Branch`
3. Code: `NRB-WEST`
4. Create

**Expect:** Active shop becomes Westlands (or you are prompted to select).

**Say:** “Same business, second shop. Staff, stock, and till for Westlands stay separate from Nairobi Main.”

**If create fails with a plan/limit message:** you are not on Contoso Business — stop, re-run `demo:reset:empty`, use `admin@bkg.local` only.

---

### 6. Switch shops (2 min)

1. Header switcher → **Nairobi Main**
2. Note context changes (overview / empty-ish data vs Westlands)
3. Switch back to **Westlands Branch**

**Say:** “Owners and managers pick the shop they’re working in. There is no combined till across shops — you switch, then sell or count stock.”

Optional logout → login again:

- With **two** shops you may see **Select your store**
- Pick one → proves “must be in a shop context to work”

---

### 7. Close (1 min)

**Recap for the client**

1. Business (organization) owns many shops  
2. You create and name each shop  
3. You always operate in one active shop  
4. Stock areas live **inside** a shop  

**Next demo (separate reset):** till + stock → `npm run demo:reset:client` + `docs/CLIENT_DEMO_WALKTHROUGH.md`

---

## Failure cheatsheet

| What you see | Likely cause | Fix |
|--------------|--------------|-----|
| Already in a full shop with products/stock | Wrong reset (`client` / `explore`) | `npm run demo:reset:empty` |
| Second shop blocked / entitlement error | Free-plan account | Use `admin@bkg.local` only |
| `/waiting` after login | Operator / no create rights | Use `admin@bkg.local` |
| Client asks “is warehouse a shop?” | Vocabulary slip | Re-state the table in § Vocabulary |
| Wanted POS in same sitting | Scope creep | Park it; run BuildRight script after |

---

## After the meeting

```bash
# POS / till demo (single prepared shop)
npm run demo:reset:client

# Multi-shop create story again
npm run demo:reset:empty
```
