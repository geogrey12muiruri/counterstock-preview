# BKG Stock — User Stories  
### Foundation epic: Roles · Permissions · Onboarding · Account setup · Configuration

| | |
|---|---|
| **Product vision** | Role-based inventory & warehouse platform (see `PROJECT_WALKTHROUGH.md`): admin / store operator / supplier / client — products, multi-location stock, orders, invoices, tickets, payments, shipping |
| **Current focus** | Establish **who can do what**, **how they get in**, **how they set up**, and **how the system is configured** — before deep catalog/order feature rebuild |
| **Architecture** | [`ARCHITECTURE_STORE_CENTRIC.md`](./ARCHITECTURE_STORE_CENTRIC.md) · [`ARCHITECTURE_AUTH_RBAC.md`](./ARCHITECTURE_AUTH_RBAC.md) |
| **Trace** | REQ-0234 |
| **Status key** | **Done** · **Partial** · **Todo** (relative to current codebase) |

---

## How to read these stories

Each story uses:

> **As a** [role]  
> **I want** [capability]  
> **So that** [business outcome]

**Acceptance criteria** are testable. Stories are grouped by epic. Later epics (catalog, stock, sell, invoice) are only **outlined** so we keep the walkthrough end-state in view without diluting the current focus.

---

# Epic F0 — Identity & access foundation

*Goal: A person can become a known user, stay signed in safely, and never self-grant admin.*

---

### US-F0-01 — Register as a store operator candidate

**As a** new business user  
**I want** to create an account with name, email, and password  
**So that** I can later be given access to a store without becoming a platform admin by default  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (register → `user`) |
| **Walkthrough link** | Auth register routes; Feature 0 |

**Acceptance criteria**

1. `/register` accepts name, email, password (validated).  
2. New account is created with role **`user`**, never `admin`.  
3. No role picker on the public form.  
4. User is **not** auto-logged in; they are directed to sign in.  
5. Duplicate email returns a clear error.

---

### US-F0-02 — Sign in with email and password

**As a** registered user (any role)  
**I want** to sign in with my email and password  
**So that** I can access my role-appropriate workspace  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** |

**Acceptance criteria**

1. Valid credentials set an httpOnly `session_id` cookie (JWT payload = `{ userId }` only).  
2. Role is loaded from the database on each request (not from the JWT).  
3. Invalid credentials show a safe error (no user enumeration beyond existing behavior).  
4. Session lasts 1 day (aligned cookie + JWT TTL).

---

### US-F0-03 — Sign in with Google

**As a** user with a Google account  
**I want** to sign in (or create an account) via Google  
**So that** I can access the product without managing a separate password  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (new Google → `user`) |

**Acceptance criteria**

1. New Google identities get role **`user`**.  
2. Existing users keep their current role (including `admin` if already admin).  
3. Empty/missing role on link is healed to `user`, not `admin`.  
4. OAuth CSRF state is validated; cancel/deny does not raise as a system error.

---

### US-F0-04 — Sign out

**As a** signed-in user  
**I want** to sign out  
**So that** my session ends on this device  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** |

**Acceptance criteria**

1. Logout clears the session cookie.  
2. Client cache for auth/data is cleared.  
3. User is returned to `/login`.

---

### US-F0-05 — Protected routes require authentication

**As a** guest  
**I want** to be sent to login when I open a protected page  
**So that** unauthenticated people cannot use the app  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (`proxy.ts` + `getSession`) |

**Acceptance criteria**

1. Missing session cookie redirects to `/login`.  
2. Pages/APIs still validate the JWT and load the user (cookie presence alone is not enough).  
3. APIs return 401 when unauthenticated.

---

# Epic F1 — Roles & permissions

*Goal: Each walkthrough role has a clear job; server enforces it; UI mirrors it.*

Roles (product language ↔ code):

| Product language | Code role | Job |
|---|---|---|
| Administrator | `admin` | Manage stores, users, system config; oversee all stores |
| Store operator | `user` | Run day-to-day store operations |
| Client / buyer | `client` | Browse, order, pay |
| Supplier | `supplier` | See own catalog slice and related orders/invoices |

---

### US-F1-01 — Administrator has platform permissions

**As an** administrator  
**I want** permissions to manage users, system configuration, audit, and the admin panel  
**So that** I can run the business side of the platform  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Partial** (`lib/rbac` + wired users/system-config/audit; domain APIs still migrating) |

**Acceptance criteria**

1. `can(admin, "users.manage" | "system-config.manage" | "audit.read" | "admin.portal")` is true.  
2. Admin APIs reject non-admins with 403.  
3. Navbar shows Admin Panel only for admin.  
4. Admin can also perform store operational permissions (catalog/orders/invoices/stock) per policy.

---

### US-F1-02 — Store operator has operations permissions only

**As a** store operator  
**I want** to work with catalog, stock, orders, and invoices  
**So that** I can run the store without accessing platform administration  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Partial** (policy done; store scope still Todo — see Epic F2) |

**Acceptance criteria**

1. Operator has catalog/orders/invoices/stock read+write permissions in policy.  
2. Operator does **not** have `users.manage`, `system-config.manage`, `audit.read`, or `admin.portal`.  
3. Navbar does **not** show Admin Panel.  
4. Attempts to call admin APIs return 403.

---

### US-F1-03 — Client has buyer permissions only

**As a** client  
**I want** to browse products, create orders, view my invoices, and pay  
**So that** I can buy without managing the store  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Partial** (policy + existing portals; progressive API alignment) |

**Acceptance criteria**

1. Client can `catalog.read`, `orders.read/write`, `invoices.read`, `invoices.pay`.  
2. Client cannot `invoices.write`, `catalog.write`, `stock.write`, or admin permissions.  
3. Home after login is `/client`.  
4. Invoice create API returns 403 for client.

---

### US-F1-04 — Supplier has supplier-scoped read permissions

**As a** supplier  
**I want** to see my products and related orders/invoices  
**So that** I can track demand without editing the catalog  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Partial** (policy + existing supplier gates; link to Supplier entity required) |

**Acceptance criteria**

1. Supplier can read catalog/orders/invoices/stock per policy; cannot write catalog or invoices.  
2. Home after login is `/supplier`.  
3. Product create/update/delete is forbidden for supplier.  
4. Access depends on linked `Supplier.userId` (empty state if not linked).

---

### US-F1-05 — Central policy is the source of truth

**As a** developer / auditor  
**I want** authorization decisions to go through `lib/rbac`  
**So that** we do not rely on scattered `role ===` checks or UI-only gates  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Partial** (module exists; progressive migration) |

**Acceptance criteria**

1. `can(user, permission)` and `requirePermission` exist and are tested.  
2. Critical admin routes use `requirePermission`.  
3. New features must not introduce public self-admin.  
4. UI may hide actions but must not be the only control.

---

### US-F1-06 — Administrator provisions roles

**As an** administrator  
**I want** to create users and assign roles (`admin`, `user`, `client`, `supplier`)  
**So that** the right people get the right access  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (User Management; `retailer` not assignable) |

**Acceptance criteria**

1. Only admin can create/update/delete users.  
2. Assignable roles exclude deprecated `retailer`.  
3. Existing `retailer` rows remain readable until migrated.  
4. Promoting someone to `admin` is an explicit admin action.

---

# Epic F2 — Account setup & store onboarding

*Goal: After auth, the admin sets up the business (store/s); operators enter a store; configuration is intentional. This is the **current build focus** after RBAC.*

*Walkthrough end-state assumed: multi-warehouse stock, orders, invoices under a coherent business. Store-centric architecture makes that explicit.*

---

### US-F2-01 — Administrator creates the first store

**As an** administrator signing in for the first time (no stores yet)  
**I want** to create my first store (name and basic details)  
**So that** all later catalog and stock work belongs to a real business unit  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (REQ-0235 Feature 1) |

**Acceptance criteria**

1. After login, if admin has zero stores, show a clear **Create store** path (not a blank unrelated dashboard only).  
2. Creating a store records the admin as owner/member.  
3. Admin lands in that store’s workspace.  
4. Public register creates a Free workspace owner who then creates their first store.

---

### US-F2-02 — Administrator creates additional stores

**As an** administrator  
**I want** to add more stores under my business  
**So that** I can run several shops from one account  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (REQ-0235) |

**Acceptance criteria**

1. Admin can create multiple stores.  
2. Admin can switch active store context (or view all stores).  
3. Operators only see stores they are assigned to.

---

### US-F2-03 — Administrator assigns a store operator to a store

**As an** administrator  
**I want** to assign a store operator (`user`) to one or more stores  
**So that** staff can work without receiving platform admin rights  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (REQ-0235; resource isolation deferred to Feature 2) |

**Acceptance criteria**

1. Admin can attach an existing `user` to a store (membership).  
2. Operator without membership sees a clear empty state (“Ask your administrator…”).  
3. Operator with one store enters it automatically; with several, can choose.  
4. Operator cannot access another store’s data.

---

### US-F2-04 — Store operator completes first operational setup

**As a** store operator inside a store  
**I want** guided first steps (category → supplier → warehouse/location → product → stock)  
**So that** I can make the store usable without training docs  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Todo** (checklist not built; CRUD exists without guided setup) |

**Acceptance criteria**

1. Optional, dismissible getting-started checklist in the store workspace.  
2. Steps deep-link to existing modules from the walkthrough (categories, suppliers, warehouses, products, allocate).  
3. Checklist does not block the dashboard.  
4. Completion can be tracked per user/store (when implemented).

---

### US-F2-05 — Administrator onboarding includes team and config

**As an** administrator  
**I want** first-run guidance to create users, assign stores, and open system settings  
**So that** the business is configured before daily trading  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Todo** |

**Acceptance criteria**

1. Checklist items: create store, create operator, assign membership, review system config, smoke catalog.  
2. Links to User Management and System Config (admin only).  
3. Aligns with walkthrough admin capabilities (users, config, portals).

---

### US-F2-06 — Client first session lands in buyer portal

**As a** client  
**I want** to land on the client portal after login with a clear next action (browse / order)  
**So that** I understand how to buy  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Partial** (portal exists; guided checklist Todo) |

**Acceptance criteria**

1. Login → `/client`.  
2. Can navigate to browse products and orders.  
3. Cannot reach admin or store setup flows.

---

### US-F2-07 — Supplier first session requires linked supplier profile

**As a** supplier  
**I want** to see my portal only when my account is linked to a supplier record  
**So that** I don’t see an empty broken experience without explanation  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Partial** (portal exists; empty-state copy Todo) |

**Acceptance criteria**

1. Login → `/supplier`.  
2. If `Supplier.userId` missing, show explicit message to contact admin.  
3. If linked, show products/orders/invoices in scope.

---

# Epic F3 — Configuration concerns

*Goal: Business and technical configuration is admin-owned, safe, and optional integrations don’t break core setup.*

---

### US-F3-01 — Administrator manages system configuration

**As an** administrator  
**I want** to view and update system configuration  
**So that** branding, thresholds, and operational defaults match the business  

| | |
|---|---|
| **Priority** | P0 |
| **Status** | **Done** (API + UI; gated by `system-config.manage`) |

**Acceptance criteria**

1. Only admin can GET/PUT system config.  
2. Validation rejects invalid payloads.  
3. Non-admin receives 403.

---

### US-F3-02 — User manages email notification preferences

**As a** signed-in user  
**I want** to set which email notifications I receive  
**So that** I am not spammed and still get critical alerts  

| | |
|---|---|
| **Priority** | P2 |
| **Status** | **Done** (email preferences settings exist in walkthrough/auth profile) |

**Acceptance criteria**

1. Authenticated user can update own preferences.  
2. Preferences persist on the user record.  
3. Cannot change another user’s preferences without admin tooling.

---

### US-F3-03 — Optional integrations are configurable without blocking setup

**As an** administrator  
**I want** core account and store setup to work without Stripe/Shippo/Brevo/Redis/Sentry  
**So that** we can go live with inventory first and add integrations later  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Done** (walkthrough: integrations optional) |

**Acceptance criteria**

1. Auth, roles, catalog, warehouses, orders work with core env only.  
2. Missing optional keys degrade gracefully (feature hidden or clear “not configured”).  
3. Setup journeys do not require payment/shipping keys.

---

### US-F3-04 — Brand and appearance follow BKG tokens

**As a** business stakeholder  
**I want** the product to use BKG brand colors (white-smoke, cinnamon-wood, dust-grey)  
**So that** the software looks like our product, not a generic template  

| | |
|---|---|
| **Priority** | P1 |
| **Status** | **Done** (REQ-0232 tokens) |

**Acceptance criteria**

1. CSS/theme primary/background/border map to brand trio.  
2. Auth and shell use restrained professional UI.  
3. No dependency on decorative marketing layouts for setup flows.

---

# Epic map — eventual product (from walkthrough)

*Not the current build focus — listed so stories stay aligned with the full product.*

| Epic | Outcome | Example stories (later) |
|---|---|---|
| **C — Catalog** | Manage products, categories, suppliers | Create product with SKU; import CSV; soft-delete rules |
| **W — Warehouses & stock** | Multi-location stock | Create warehouse; allocate; transfer; reserve on order |
| **O — Orders** | Sell and fulfil | Create order; pick warehouse; status pipeline |
| **I — Invoices & payments** | Bill and collect | Create invoice; Stripe pay; partial pay |
| **S — Shipping** | Labels & tracking | Shippo rates/labels when configured |
| **T — Support & reviews** | Collaboration | Tickets; purchase-linked reviews |
| **A — Analytics** | Decide | Dashboard KPIs; forecast; AI insights |

Foundation epics **F0–F3** unlock these. Do not start C/W/O rebuild until F2 store onboarding spine exists (or explicitly defer Store and keep `userId` ownership for one more cycle — product call).

---

# Suggested delivery order (current focus)

```
F0 Identity          ████████░░  mostly Done
F1 Roles/permissions ██████░░░░  Partial → finish API migration
F2 Store onboarding  ████████░░  Done spine (US-F2-01…03); checklist UI later
F3 Configuration     ████████░░  mostly Done
Then Feature 2 store-scoped C → W → O → I …
```

---

# Story → code anchors (foundation)

| Story | Primary code |
|---|---|
| US-F0-* | `app/api/auth/*`, `utils/auth.ts`, `proxy.ts`, `lib/rbac` |
| US-F1-* | `lib/rbac/*`, `app/api/users/*`, `role-nav-config.ts` |
| US-F2-01…03 | `lib/stores/**`, `app/api/stores/**`, `app/stores/**`, `StoreSwitcher` |
| US-F2-04…05 | Guided checklist — still Todo |
| US-F3-01 | `app/api/system-config`, admin settings UI |
| US-F3-04 | `app/globals.css`, `lib/brand.ts` |

---

**BKG Stock · REQ-0234 · User stories for foundation focus**
