# Product scope — warehouse operations first

## Users who can log in (now)

| Role | Who | Job |
|------|-----|-----|
| `admin` | Business / ops admin | Create stores, assign operators, oversee warehouses |
| `user` | Store / warehouse operator | Work inside an assigned store (stock, locations) |

**Not login roles yet:** `client` and `supplier` remain on the Prisma `Role` enum for future portals, but we do **not** build client/supplier user journeys now.

## Records (not users)

| Record | Purpose |
|--------|---------|
| **Supplier** | Vendor master data for catalog / purchasing |
| **Customer** | Buyer / client company or person on sales orders |
| **Warehouse** | Physical location under a **Store** |
| **Store** | Business unit operators work in |

## Post-login workflow

```
Login
  ├─ admin, no stores     → Create first store
  ├─ admin, has stores    → Select store (or last used) → workspace
  ├─ user, no membership  → Waiting / marketing landing
  ├─ user, one store      → Enter store → workspace
  └─ user, many stores    → Select store → workspace
```

## Workspace (store ops app)

`/workspace` is the **shared dark sidebar shell** for admin and operator after a store is selected — not a separate platform-admin console. Same chrome; RBAC hides Team manage / stock write where needed.

| Route | Role |
|-------|------|
| `/workspace` | Redirects to Warehouses |
| `/workspace/overview` | Thin counts + links (no cards) |
| `/workspace/products` | Shared catalogue · SKU · lifecycle · store enablement |
| `/workspace/products/[id]` | Product Hub — identity, store enablement, active-store stock + history |
| `/workspace/categories` | Hierarchy-ready categories (archive, not delete) |
| `/workspace/settings` | Edit store name / code / status (admin) |
| `/workspace/team` | Members table — Edit role, Remove; last owner protected |
| `/workspace/warehouses` | Warehouse table — Edit / Activate / Delete; last warehouse protected |
| `/workspace/transfers` | Same-store transfers (draft → ship → receive) |
| `/workspace/orders` | Sales orders (draft → confirm reserve → fulfill) |
| `/workspace/customers` | Buyer records (optional on orders; walk-in allowed) |
| `/workspace/purchasing` | Purchase orders (draft → order → receive) |
| `/workspace/suppliers` | Vendor records for purchase orders |

Catalogue Phase 1: see [`CATALOGUE_PHASE1.md`](./CATALOGUE_PHASE1.md).  
Product Hub: [`PRODUCT_HUB.md`](./PRODUCT_HUB.md).  
Inventory: [`INVENTORY_PHASE1.md`](./INVENTORY_PHASE1.md).  
Orders + customers: [`ORDERS_PHASE1.md`](./ORDERS_PHASE1.md).  
Pricing (store sell price): [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).  
Commercial packaging (SaaS + managed): [`COMMERCIAL_PRICING_MODEL.md`](./COMMERCIAL_PRICING_MODEL.md).  
Self-serve billing (Stripe + entitlements): [`BILLING_PHASE1.md`](./BILLING_PHASE1.md).  
Purchasing: [`PURCHASING_PHASE1.md`](./PURCHASING_PHASE1.md).


UI rules: dark theme, sidebar nav, **tables** for lists, explicit row actions, no card / rounded panel wrappers.

**Correction path:** create mistakes are fixed via Edit / Settings — not by deleting and re-creating when avoidable. Duplicate store codes and last-owner / last-warehouse guards return clear 400/409 messages.

Focus: **warehouse & stock logistics** under the active store.

## Auth rules

- JWT = `{ userId }` only
- **Public register** → workspace owner (`admin`) on **Free** plan — then create first store
- Invited operators stay `user` (seed / team assign) and use `/waiting` until added
- Store mutations: `can` + `canInStore`
- Free limits: 1 store · 2 seats — see [`BILLING_PHASE1.md`](./BILLING_PHASE1.md) · [`lib/onboarding/self-serve.ts`](../lib/onboarding/self-serve.ts)
