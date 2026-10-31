# Greenfield architecture notes

## Separate backend?

**No for Day 1.** This app is a Next.js modular monolith:

```
Browser → app/api (thin) → server/* (domain) → Prisma → PostgreSQL
```

Extract a standalone API later only if native mobile / multi-client requires it. Keep domain code in `server/` so extraction stays possible.

## Identity

| Piece | Location |
|-------|----------|
| Register / login / logout | `server/identity/auth-service.ts` + `app/api/auth/*` |
| Session cookie | `lib/auth/session-token.ts` (`jose` HS256) |
| RSC session | `lib/auth/get-session.ts` |
| Policy matrix | `lib/rbac/*` — see [`RBAC.md`](./RBAC.md) |
| Store membership | `server/tenancy/store-access.ts` (`canInStore`) |

## Tenancy (next)

Schema already includes `Store` + `StoreMember`. Wire create/assign/active-store cookie next — see `ARCHITECTURE_STORE_CENTRIC.md` and enforce `canInStore` on writes.