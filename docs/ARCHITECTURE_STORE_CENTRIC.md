# BKG Stock — Store-Centric Architecture & Client Workflows

| | |
|---|---|
| **Product** | BKG Stock |
| **Intent** | North-star architecture: admin manages store(s); operators run day-to-day; features = real client workflows |
| **Trace** | REQ-0233 |
| **Depends on** | REQ-0231 (RBAC) · REQ-0228 (multi-shop commercial) · REQ-0232 (journeys) |
| **Status** | Target architecture (as-is gap noted) |

---

## 1. Do we understand the permission logic?

Yes. In the product you want:

| Actor | Job | Authority |
|---|---|---|
| **Admin** | Owns / manages the **business** and its **store(s)** | Create stores, assign operators, see all stores, platform settings, users |
| **Store operator (`user`)** | Runs **one (or assigned) store** day-to-day | Catalog, stock, orders, invoices **inside their store scope** — not user admin, not system config, not other stores they are not assigned to |
| **Client** | Buys from a store | Browse, order, pay — no store setup |
| **Supplier** | Supplies product to the catalog | Read scoped products/orders/invoices — no store setup |

**Rules that must always hold:**

1. Authentication ≠ authorization (session proves identity; policy + **store membership** prove access).  
2. Admin is **never** self-served via public register.  
3. Operators cannot escalate to admin.  
4. Data is scoped by **store** (not only by “whoever created the row”).  
5. UI hides actions; **API/SSR enforce** them.

That matches Feature 0 RBAC (`admin` / `user` / `client` / `supplier`) — but today **“store” is implicit** (mostly `userId` = owner). The architecture below makes **Store** a first-class concept so multi-store clients match reality.

---

## 2. The scenario we are designing for

> An admin signs in, **sets up a store** (or several), invites or assigns store operators, then each operator works inside their store while the admin oversees all stores.

Example (8 retail locations):

```
Admin (business owner)
  ├── Store: Nairobi CBD
  │     ├── Operator A
  │     ├── Warehouse / till locations…
  │     └── Catalog · stock · orders · invoices (store-scoped)
  ├── Store: Westlands
  │     ├── Operator B
  │     └── …
  └── Store: Mombasa
        └── …
```

Clients buy; suppliers feed the catalog; admin sees cross-store picture.

---

## 3. As-is vs target

| Concept | **As-is today** | **Target architecture** |
|---|---|---|
| Store | Implicit: catalog/orders owned by `userId` (seller) | Explicit **`Store`** entity |
| Multi-shop | **Warehouses** ≈ locations under one owner | Store → one or more locations (warehouses) |
| Admin | Platform + “owns everything they created” | Manages **organization’s stores** + users |
| Operator (`user`) | Same nav as admin minus Admin Panel; owns own `userId` rows | Member of store(s); works in **active store context** |
| Onboarding | Login → empty dashboard | Login → **create / select store** → store workspace |
| Permissions | Role + ownership `userId` | Role + **store membership** + ownership |

Warehouses remain the **stock location** model (allocate, transfer, pick). Stores are the **business unit** operators work in.

```
Organization (optional later)
  └── Store (business unit)          ← NEW first-class
        └── Warehouse / location(s)  ← existing
              └── Stock allocations
        └── Catalog / orders / invoices scoped to store
```

---

## 4. Target domain model (lean)

```
User
  id, role (admin|user|client|supplier), …

Store
  id, name, code?, status, createdByAdminId, …

StoreMember
  storeId, userId, memberRole (owner|operator|…)
  // admin may be owner of many stores
  // user (operator) assigned to one or more stores

Warehouse
  … existing fields + storeId   // location belongs to a store

Product / Order / Invoice
  … + storeId                   // scope for lists and RBAC
```

**Active store context (session or UI preference):**  
Operator (and admin when drilling in) selects `currentStoreId`. Lists and mutations default to that store. Admin can switch “All stores” vs one store.

JWT stays `{ userId }` only. Store context is **not** baked into the JWT (same reason as role — avoid stale claims). Resolve membership from DB each request (or short-lived server session cache later).

---

## 5. Permission logic (store-aware)

Build on `lib/rbac` — add **scope**:

```
can(user, permission, { storeId?, resource? })
```

| Permission | Admin | Store operator | Client | Supplier |
|---|---|---|---|---|
| `stores.manage` (create/update stores, assign members) | ✓ | — | — | — |
| `stores.switch` / work in assigned store | ✓ all | ✓ assigned only | — | — |
| `users.manage` | ✓ | — | — | — |
| `system-config.manage` | ✓ | — | — | — |
| `catalog.*` / `stock.*` / `orders.*` / `invoices.*` | ✓ (any store) | ✓ (**member store only**) | per existing buyer rules | per supplier scope |
| `admin.portal` | ✓ | — | — | — |

**Ownership rule:**  
Operator actions must satisfy: `isStoreMember(user, storeId)` **and** role permission.  
Admin: `can(stores.manage)` or membership as owner → all stores in their org.

---

## 6. Admin client workflow (primary)

This is the workflow features must support — not “screens for their own sake.”

### Workflow A — First admin login → first store

```
1. Admin authenticates (/login)
2. No stores yet → “Create your first store”
     name, optional code, address/timezone later
3. Store created → admin = StoreMember owner
4. Land in that store’s workspace (dashboard for Store X)
5. Optional: invite/create store operator (User Management + StoreMember)
6. Optional: add warehouses under this store
7. Catalog → stock allocate → first order → invoice
```

### Workflow B — Add another store

```
1. Admin → Stores → Add store
2. Assign operator(s)
3. Configure locations (warehouses)
4. Opening stock / transfer from another store
5. Switch store context in header → operate or oversee
```

### Workflow C — Day-to-day admin oversight

```
1. All-stores dashboard (KPIs by store)
2. Drill into one store
3. User / operator assignment
4. Cross-store stock transfers
5. Exceptions: low stock, overdue invoices, support tickets
```

### Workflow D — Operator day

```
1. Login → if one store, enter it; if several, pick store
2. Products / stock / orders / invoices for **this store only**
3. No access to other stores’ data or Admin Panel
```

---

## 7. Feature map = client workflows

Every feature we build should map to a row below. If it doesn’t, question it.

| Client workflow | Feature module | Store scope |
|---|---|---|
| Open / manage shops | **Stores** (CRUD, members, switcher) | Admin |
| Put stock in a place | Warehouses + allocations | Per store |
| Move stock between shops | Transfers | From store A → B (or locations) |
| Sell | Orders (line pick location) | Per store |
| Bill / collect | Invoices + payments | Per store |
| Know what you sell | Catalog (products/categories/suppliers) | Per store (or shared catalog policy — decide) |
| Know what to reorder | Insights / forecast / low stock | Per store + all-stores for admin |
| Help a customer / partner | Support tickets | Scoped |
| Control who can do what | Users + StoreMember + RBAC | Admin |
| Sign in safely | Auth (Feature 0) | Global |

**Catalog policy decision (open):**

- **Option 1 — Per-store catalog** (strict isolation; good for franchises).  
- **Option 2 — Shared catalog, per-store stock** (good for one brand, many shops).  

Commercial multi-shop proposal (REQ-0228) assumed **shared catalog + locations**. Default recommendation: **Option 2** unless the client needs isolation.

---

## 8. Admin vs operator journey (target)

```
                    Admin                         Operator
                      │                               │
                   /login                          /login
                      │                               │
              has any store?                    has membership?
                 │        │                      │         │
                no       yes                   none       yes
                 │        │                      │         │
         Create store   Store               Wait for    Pick store
                 │      switcher            admin       (or auto)
                 └────┬───┘                      │         │
                      ▼                          │         ▼
              Store workspace ◄──────────────────┘   Store workspace
              (+ Admin Panel)                        (no Admin Panel)
```

Public `/register` still creates **operator candidates** (`user`) who cannot see stores until an admin assigns `StoreMember` — or we later allow “create store on first login” only for the first user in a greenfield deploy (product choice).

**Recommended greenfield rule:**

- First user in empty system **or** seeded admin: can create stores.  
- Later public registrants: `user` with **no store** until invited — empty state: “Ask your administrator to add you to a store.”

---

## 9. Alignment with Feature 0 RBAC

| Feature 0 | Store-centric reading |
|---|---|
| `admin` | Store manager / business admin — `stores.manage`, `users.manage`, all-store access |
| `user` | Store operator — store-scoped ops only |
| `client` / `supplier` | Unchanged portals; eventually `storeId` on orders they touch |
| `can()` / `requirePermission` | Extend with store scope helpers |
| JWT `{ userId }` | Unchanged |

---

## 10. Implementation phases (so we don’t boil the ocean)

| Phase | Deliverable | Outcome |
|---|---|---|
| **0** | Auth + RBAC (done) | Roles + signup defaults |
| **1** | `Store` + `StoreMember` + store switcher + admin create-store onboarding | Real multi-store spine |
| **2** | Attach `storeId` to warehouse / product / order / invoice; scope APIs | Data isolation |
| **3** | Operator empty states + admin assign members | Client-ready workflows |
| **4** | All-stores admin dashboard | Oversight workflow C |

Do **not** rewrite auth. Extend RBAC and data model.

---

## 11. Open decisions (need your call)

1. **Catalog:** shared across stores (recommended) vs per-store catalog?  
2. **First public registrant:** blocked until invited, or allowed to create the first store (bootstrap)?  
3. **Organization** entity now, or Store-only until a client needs multi-business?  
4. **Warehouse without store:** migrate existing warehouses by creating a default store per current owner `userId`?

---

## 12. Bottom line

We are building **client workflows**, not a generic CRUD app:

> Admin sets up and oversees **stores** → Operators run each store → Stock lives in **locations** → Sales/invoices happen in store context → Clients and suppliers use portals.

Permission logic: **role + store membership + resource scope**, enforced server-side, mirrored in nav.

---

**Next step after you confirm §11:** implement Phase 1 (`Store` / membership / admin “create first store” journey) as Feature 1.
