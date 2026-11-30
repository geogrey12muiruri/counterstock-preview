# G5 — Product Tracking Policy Honesty

| Field | Value |
|---|---|
| **Date** | 2026-11-08 |
| **Decision** | D-G5 (reject unsupported writes; UI Option B) |
| **Status** | Implemented (no schema migration) |

---

## Problem

`trackingPolicy` accepted `lot` / `serial` in catalogue writes and UI, but inventory never captured or enforced lot/serial identifiers. Labels such as “Lot tracked” implied a capability that did not exist.

## Behaviour

| Surface | Rule |
|---|---|
| Create / update / CSV import | Reject `lot` and `serial` with a clear validation error |
| Writable value | `none` only |
| Schema enum | Unchanged (`none` \| `lot` \| `serial`) for forward compatibility |
| Legacy rows | Not auto-rewritten; omit `trackingPolicy` on PATCH preserves them |
| Explicit clear | PATCH `{ trackingPolicy: "none" }` allowed |
| UI | Lot/serial options shown **disabled** (“not available yet”); helper copy |
| Display | “Lot/Serial (configured, not enforced)” for legacy values |

Lot/serial movement capture remains out of scope (future G19).

## Modules

| File | Role |
|---|---|
| `lib/catalogue/tracking-policy.ts` | Writable check + labels + error message |
| `lib/validations/catalogue.ts` | Create/update Zod `superRefine` |
| `server/catalogue/product-import-service.ts` | Import reject |
| `components/catalogue/ProductFormPanel.tsx` | Option B select |
| `components/catalogue/useProductTableState.ts` | Never PATCH lot/serial |
| `components/catalogue/product-types.ts` / hub / list | Honest labels |

## Tests

- `lib/catalogue/tracking-policy.test.ts`
- `server/catalogue/catalogue-domain.test.ts` (G5 create reject cases)
