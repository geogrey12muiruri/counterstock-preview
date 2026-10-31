# BKG Stock — User Journeys: Auth & Onboarding

| | |
|---|---|
| **Product** | BKG Stock |
| **Scope** | Registration · Sign-in · Role-based onboarding |
| **Brand** | white-smoke `#f5f6f4` · cinnamon-wood `#c46a4a` · dust-grey `#d6ccc2` |
| **Trace** | REQ-0232 |
| **Depends on** | REQ-0231 (RBAC: admin / user / client / supplier) |
| **Audience** | Product + engineering |

---

## 0. Critical fact (as-is today)

**Public registration does not create an admin.**

| Path | Role created |
|---|---|
| `/register` (email/password) | `user` (store operator) |
| Google OAuth — **new** account | `user` |
| Demo seed `test@admin.com` | `admin` |
| Admin → User Management → Create / set role `admin` | `admin` |

There is **no guided “account setup” wizard** today. After login, an admin lands on the store dashboard (`/`) with live data (often empty on a fresh account). Setup = using the app (catalog, warehouses, etc.), not a separate onboarding flow.

---

## 1. Admin journey (as-is) — start here

### 1.1 How an admin account comes into existence

```
A) Demo / seed
   npm run script:reset-demo-db (or existing DB)
   → test@admin.com / 12345678 / role=admin

B) Another admin provisions you
   Existing admin → Admin Panel → User Management → Create User
   → role = admin (or create as user then change role to admin)

C) Legacy
   Accounts created before Feature 0 that still have role=admin
```

There is **no** self-serve “register as admin” path.

**Target evolution (REQ-0233):** Admin’s first job after login is **create / manage Store(s)**; operators work inside an assigned store. See [`ARCHITECTURE_STORE_CENTRIC.md`](./ARCHITECTURE_STORE_CENTRIC.md). As-is, store is still implicit via `userId` ownership.

### 1.2 Authenticate (sign in)

```
1. Open /login
2. Enter email + password  (or Google, if that Google identity already has role=admin)
3. POST /api/auth/login
   → bcrypt verify
   → JWT { userId } in httpOnly cookie session_id (1 day)
4. Client session via AuthProvider / useSession
5. Redirect → getHomePathForRole("admin") → /
```

Google OAuth for an **existing** admin user: same cookie + redirect to `/` (role unchanged in DB).

### 1.3 What happens on `/` (admin dashboard)

```
app/page.tsx (SSR)
  getSession()
  if !user → /login
  if client → /client
  if supplier → /supplier
  else (admin or user) stay on /

  Parallel prefetch:
    products / categories / suppliers for this userId
    getDashboardForAdmin(userId)  ← KPI stats

  → HomePage
       Navbar (includes Admin Panel — admin.portal only)
       StatisticsSection (dashboard KPIs)
       Product / Category / Supplier list sections
       FloatingActionButtons (create shortcuts)
```

**Account “setup” today = optional operational work on that dashboard**, not a forced checklist:

- Add categories, suppliers, warehouses, products  
- Allocate stock  
- Create orders / invoices  
- Open **Admin Panel** for users, portals, settings  

Nothing blocks the dashboard until those steps are done. Empty lists are normal for a brand-new admin.

### 1.4 End-to-end admin path (happy path)

| Step | What the admin does | What the system does |
|---|---|---|
| 1 | Exists as `admin` (seed or provisioned) | User row in MongoDB with `role: "admin"` |
| 2 | Signs in at `/login` | Cookie session; role loaded from DB |
| 3 | Lands on `/` | SSR dashboard + catalog slices |
| 4 | (Optional) Uses Admin Panel | User management, system config, portals |
| 5 | (Optional) Builds catalog / stock / orders | Normal CRUD; no setup gate |

### 1.5 What is **not** in the admin journey today

- No email verification  
- No forced profile completion  
- No multi-step onboarding wizard  
- No “complete setup to unlock dashboard”  
- No public register → admin  

---

## 2. Design principles

1. Operational, not marketing.  
2. Role determines home.  
Public signup → Free workspace owner (`admin`); invited operators are `user`.  
Admin may still be seeded for demos.  
4. UI is not security — APIs use `lib/rbac`.  

---

## 3. Actors (quick reference)

| Role | First home | How they usually arrive |
|---|---|---|
| **admin** | `/stores/new` or `/workspace` | Public Free signup · seed · provision |
| **user** | `/waiting` then `/workspace` | Invited / seeded operator |
| **client** | `/client` | Admin assigns `client` |
| **supplier** | `/supplier` | Admin assigns + links `Supplier.userId` |

---

## 4. Public registration (Free workspace owner)

```
/register → POST /api/auth/register → role=admin, plan=free
  → /login (no auto-login)
  → sign in → /stores/new → create store → /workspace
```

Invited operators are `user` and land on `/waiting` until added to a store.

---

## 5. Planned (not built): admin getting-started checklist

Non-blocking checklist when we add it:

1. Confirm `/` dashboard loads  
2. Create team users (`/admin/user-management`)  
3. Link supplier users  
4. Review system config  
5. Smoke catalog → stock → order  

---

**BKG Stock · REQ-0232 · As-is admin journey first**
