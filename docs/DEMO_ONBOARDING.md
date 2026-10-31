# Demo reset & multi-tenant walkthrough

## Reset scripts

| Command | Seed | Use |
|---------|------|-----|
| `npm run demo:reset` | **explore** | Wipe DB + migrate + multi-tenant demo |
| `npm run demo:reset:explore` | **explore** | Same as above |
| `npm run demo:reset:empty` | **empty** | Orgs + accounts only (no stores) |
| `npm run demo:reset:client` | **client** | Wipe DB + BuildRight Hardware single-shop POS demo |
| `npm run db:seed` | `SEED_MODE` or **explore** | Seed without wipe |
| `npm run db:seed:client` | **client** | Seed BuildRight without wipe (idempotent upserts) |

Password for all local accounts: `12345678`.

## Client POS demo (BuildRight Hardware)

Single organization, one shop, catalogue for construction hardware / electrical / plumbing, sell prices + opening stock ready for **Till**.

| Account | Org role | Use |
|---------|----------|-----|
| `owner@buildright.local` | OWNER | Full workspace |
| `manager@buildright.local` | ADMIN | Ops / inventory |
| `cashier@buildright.local` | OPERATOR | Counter till |

Store: **BuildRight Main Shop** (`BR-MAIN`). Try Till search with SKU `EL-SW-1G` or `PL-TAP-BIB`.

## Self-serve signup (Slice 7)

Public organization signup is gated by env:

```bash
SELF_SERVE_ENABLED=true
```

When enabled, `/register` creates User + Organization + OWNER + Free Subscription atomically, signs the user in, and routes to first-store creation.

When unset/`false` (default), `/register` shows signup unavailable and the API returns 403.

Demo seed accounts remain separate from self-serve-created tenants.

## Demo tenants (explore)

### Contoso Commerce — Business / active

| Account | Org role |
|---------|----------|
| `admin@bkg.local` | OWNER |
| `operator@bkg.local` | OPERATOR |

- Stores: **Contoso HQ** (`CONTOSO-01`), **Contoso East** (`CONTOSO-02`)
- Catalogue: Electronics · Contoso Headphones (`PRD-DEMO-HEADPHONES`)
- Opening stock 100 on Main warehouse
- Billing: unlimited stores/seats

### Acme Free Co — Free / active (entitlement demo)

| Account | Notes |
|---------|-------|
| `free-owner@bkg.local` | OWNER · **no store yet** |
| `free-op@bkg.local` | Registered · not an org member |
| `free-extra@bkg.local` | Registered · not an org member |

Free limits: **1 store**, **2 organization seats** (OWNER counts).

### Past Due Labs — Business / past_due

| Account | Notes |
|---------|-------|
| `past-due@bkg.local` | OWNER |

Subscribed plan is Business, status `past_due` → **effective Free** entitlements.
Store: **Past Due Shop** (`PASTDUE-01`).

---

## Suggested live demo script

### 1. Organization context & Contoso tour

1. Login `admin@bkg.local`
2. Sidebar shows **Organization: Contoso Commerce · OWNER** and active store
3. Switch store Contoso HQ ↔ Contoso East
4. Tour Products, Inventory, Customers, Suppliers, Orders, Purchasing
5. **Administration → Billing**: plan Business, unlimited usage, seat roster

### 2. Isolation (Contoso vs Acme)

1. Stay on Contoso — note Contoso Headphones SKU / Contoso customer
2. Logout → login `free-owner@bkg.local`
3. Create first store → succeeds (Free maxStores=1)
4. Attempt **New store** again → entitlement rejection (not a role denial)
5. Contoso catalogue/customers never appear for Acme

### 3. Role vs entitlement

1. As `free-owner`, store create fails only when at store cap (**entitlement**)
2. Login `operator@bkg.local` (Contoso) — no Billing / New store (role)
3. Contoso has unused capacity but OPERATOR still cannot create stores (**authorization**)

### 4. Seats

1. As `free-owner` in workspace → **Team** → add `free-op@bkg.local` → succeeds (2/2)
2. Add `free-extra@bkg.local` → entitlement rejection
3. **Billing** → Disable `free-op` → seat count drops
4. Team → add `free-extra@bkg.local` → succeeds

### 5. past_due effective plan

1. Login `past-due@bkg.local`
2. Billing shows Business + status `past_due` + **effective entitlements: free**
3. Store limit behaves as Free (already has 1 store → cannot add another)

---

## Overview checklist

`/workspace/overview` shows **Get this store ready** (live DB counts) for Contoso / Past Due shops.

Dismiss is per-browser (`localStorage`); “Show setup checklist” restores it.
