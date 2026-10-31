# BKG Stock — Authentication, RBAC & permission matrix

Ground-up access control for the greenfield app. **UI is never the security boundary.**

## Principles

1. **JWT cookie `session_id` = `{ userId }` only** — never embed `role` or permissions in the token.
2. **Load role from Postgres `User.role` on every request** via `getSessionUser()`.
3. **Authorize with `can()` / `requirePermission()` / `canInStore()`** in API routes and RSC.
4. **Public register → workspace owner (`admin`) on Free** (`DEFAULT_PUBLIC_SIGNUP_ROLE`). Invited operators are `user` (seeded or assigned).

```
Browser
  → httpOnly session_id (JWT userId)
  → getSessionUser() → User.role from DB
  → can(user, permission)           // role matrix
  → canInStore(user, permission, storeId)  // + StoreMember
```

## Roles

| Role | In product now? | Meaning |
|------|-----------------|---------|
| `admin` | **Yes** | Create stores, assign operators, warehouse oversight |
| `user` | **Yes** | Operator inside assigned store(s) |
| `client` | Deferred | Future buyer portal — **not** assignable now |
| `supplier` | Deferred | Future vendor portal — **not** assignable now |

**Records (not users):** `Supplier` and `Customer` models hold master data under a store. See [`PRODUCT_SCOPE.md`](./PRODUCT_SCOPE.md).

## Permission matrix

| Permission | admin | user | client | supplier |
|------------|:-----:|:----:|:------:|:--------:|
| `users.manage` | ✓ | | | |
| `system-config.manage` | ✓ | | | |
| `audit.read` | ✓ | | | |
| `admin.portal` | ✓ | | | |
| `stores.manage` | ✓ | | | |
| `stores.switch` | ✓ | ✓ | | |
| `catalog.read` | ✓ | ✓ | ✓ | ✓ |
| `catalog.write` | ✓ | ✓ | | |
| `stock.read` | ✓ | ✓ | | ✓ |
| `stock.write` | ✓ | ✓ | | |
| `orders.read` | ✓ | ✓ | ✓ | ✓ |
| `orders.write` | ✓ | ✓ | ✓ | |
| `pos.checkout` | ✓ | ✓ | | |
| `pricing.read` | ✓ | ✓ | | |
| `pricing.write` | ✓ | ✓ | | |
| `purchasing.read` | ✓ | ✓ | | |
| `purchasing.write` | ✓ | ✓ | | |
| `invoices.read` | ✓ | ✓ | ✓ | ✓ |
| `invoices.write` | ✓ | ✓ | | |
| `invoices.pay` | ✓ | ✓ | ✓ | |

**Catalogue Phase 1:** Product/SKU/Category are **global** (shared catalogue). `catalog.write` may mutate master data. **Store enablement** (`ProductStoreConfiguration`) still requires `canInStore`. See [`CATALOGUE_PHASE1.md`](./CATALOGUE_PHASE1.md).

## Code map

| Piece | Path |
|-------|------|
| Roles | [`lib/rbac/roles.ts`](../lib/rbac/roles.ts) |
| Permissions | [`lib/rbac/permissions.ts`](../lib/rbac/permissions.ts) |
| Matrix + ownership | [`lib/rbac/policy.ts`](../lib/rbac/policy.ts) |
| API guards | [`lib/rbac/guards.ts`](../lib/rbac/guards.ts) |
| Store membership | [`server/tenancy/store-access.ts`](../server/tenancy/store-access.ts) |
| Session | [`lib/auth/get-session.ts`](../lib/auth/get-session.ts) |
| Register / login | [`server/identity/auth-service.ts`](../server/identity/auth-service.ts) |

## How to protect an API route

```ts
import { getSessionUser } from "@/lib/auth/get-session";
import { requirePermission } from "@/lib/rbac";
import { canInStore } from "@/server/tenancy/store-access";

export async function POST(request: Request) {
  const session = await getSessionUser();
  const gate = requirePermission(session, "catalog.write");
  if (!gate.ok) return gate.response;

  const { storeId } = await request.json();
  if (!(await canInStore(gate.user, "catalog.write", storeId))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  // …mutation…
}
```

## Probe endpoints

| Endpoint | Who | Purpose |
|----------|-----|---------|
| `GET /api/auth/session` | any authed | User fields |
| `GET /api/auth/me` | any authed | User + permissions + accessible store ids |
| `GET /api/rbac/matrix` | `admin.portal` | Full role × permission JSON |

## Tests

```bash
npm run test
# focuses: lib/rbac/rbac.test.ts
```

## Next (after assign-operator concern)

- Warehouse CRUD under active store
- Stock allocations & transfers
- Supplier / Customer record CRUD (not login accounts)
