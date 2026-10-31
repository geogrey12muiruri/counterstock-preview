# Architecture — Auth, RBAC & Auth UI (Feature 0)

| | |
|---|---|
| **Product** | BKG Stock |
| **Scope** | Authentication · RBAC · Auth UI foundation |
| **Status** | **Implemented (REQ-0231)** — progressive domain migration continues |
| **Trace** | REQ-0230 (discovery) · REQ-0231 (build) |
| **Date** | 2026-09-08 |

---

## Flow (preserved)

```
JWT cookie session_id → { userId }
       ↓
MongoDB User (role)
       ↓
lib/rbac can() / requirePermission()
       ↓
API / SSR / UI (UI is not the security boundary)
```

JWT still contains **only** `userId`. Role is never embedded in the token.

---

## Implemented

| Item | Detail |
|---|---|
| `lib/rbac/` | `roles.ts`, `permissions.ts`, `policy.ts`, `guards.ts`, `index.ts` |
| Active roles | `admin`, `user`, `client`, `supplier` |
| Deprecated | `retailer` — not assignable on create; policy ≈ `user` |
| Public signup | Register + new Google OAuth → `user` |
| Admin only via | User Management (`users.manage`) |
| Wired APIs | users, system-config, audit-logs, invoices POST |
| Nav | Admin Panel only when `can(..., "admin.portal")` |
| Auth UI | Minimal professional shell + neutral form surfaces |
| Tests | `lib/rbac/policy.test.ts` (16) |

### Permissions

`users.manage` · `system-config.manage` · `audit.read` · `admin.portal` · `catalog.read/write` · `orders.read/write` · `invoices.read/write/pay` · `stock.read/write`

---

## Remaining

Migrate remaining `session.role ===` checks in products/orders/shipping/stock APIs to `can` / `requirePermission` incrementally. Keep domain helpers until folded in.
