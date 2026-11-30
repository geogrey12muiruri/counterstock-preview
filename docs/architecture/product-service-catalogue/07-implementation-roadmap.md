# Implementation Roadmap

**Status:** Historical roadmap. **Superseded for phases and MVP scope** by `04-consolidated-…` §16–§18. Product decisions for initial release are settled in `09-…`; **implementation still requires a separate explicit instruction.**

Related docs: prefer `04-…`, `08-…`, `09-…` over this sketch.

---

## 1. Prerequisites and approval gates

| Gate | Required before… |
|------|------------------|
| **G0** Stakeholder approval of domain separation (this pack) | Any schema work |
| **G1** Confirm Service fields MVP (code, name, description, category?, status, duration?) | Schema migration |
| **G2** Confirm permission model (`services.*` vs extend `catalog.*`) | API routes |
| **G3** Confirm warehouse-null rule for service-only sales | SalesOrder migration |
| **G4** Confirm fate of `non_stocked` + import alias `service` | Import/UX copy |
| **G5** Test matrix sign-off (`06-…`) | Release |

---

## 2. Dependencies

```text
G0–G4 approvals
    → Phase 1 schema (additive)
        → Phase 2 service catalogue API/UI
            → Phase 3 POS discovery + typed checkout
                → Phase 4 reporting filters
                    → Phase 5 hardening / dual-payload deprecation
```

External/codebase dependencies:

- Existing POS idempotency and price-authority patterns (`server/pos/*`).
- Existing commitment vs physical inventory gates (do not merge them).
- Setup-agent catalogue stages (uncommitted at audit time) — align after Service APIs exist to avoid creating fake products for services.
- Do not block on valuation/COGS/GL (explicitly out of scope).

---

## 3. Phases

### Phase 1 — Schema foundation

- Additive Prisma models: Service, pricing/config, lineKind/serviceId, nullable warehouse.
- Backfill PRODUCT lines; CHECK constraints; partial uniques.
- **No** user-facing behaviour change (feature flag off).
- Tests: migration smoke + constraint tests.

**Exit:** migrate deployable; app still green on product-only paths.

### Phase 2 — Service catalogue

- CRUD + lifecycle + store enablement + store price.
- UI separate from Product Hub (list/form; no inventory panels).
- Permissions per G2.
- Tests: isolation, tenancy, cannot create inventory for service.

**Exit:** services maintainable without Product rows.

### Phase 3 — POS mixed sale

- Service search / sellables.
- Typed cart + checkout validation.
- Service-only (null warehouse) + mixed paths.
- Receipt/history show service lines.
- Preserve idempotency.
- Tests: matrix §2.2–2.3 in `06-…`.

**Exit:** pilot store can sell facial + cleanser on one ticket with correct stock behaviour.

### Phase 4 — Reporting

- Overview / sales queries: product vs service breakdown; combined total unchanged.
- Optional export columns.
- Tests: historical PRODUCT-only orders unaffected.

**Exit:** operators can answer “service revenue today” without a separate payments system.

### Phase 5 — Hardening

- Tighten API to prefer typed lines.
- Revisit import alias `service` → non_stocked.
- Docs refresh (retire stale §11.2 claims; POS barcode notes already outdated).
- Decide policy for existing non_stocked “fees” (keep vs migrate tool).
- Remove feature flag.

---

## 4. Recommended order (summary)

1. Approvals G0–G4.  
2. Phase 1 migration (additive).  
3. Phase 2 catalogue.  
4. Phase 3 POS (highest client demo value after catalogue).  
5. Phase 4 reporting.  
6. Phase 5 cleanup.

Do **not** start with UI-only “Services” tab backed by `non_stocked` products — that would cement the rejected Option A.

---

## 5. Risks

| Risk | Phase | Mitigation |
|------|-------|------------|
| Scope creep into appointments/commissions | All | Enforce exclusions in PR checklist |
| Inventory leak on service lines | 3 | Central skip by lineKind; postgres tests |
| Breaking warehouse NOT NULL assumptions | 1–3 | Grep/fix all warehouseId readers |
| Dual catalogue confusion | 2–5 | Clear nav labels; training copy |
| Setup-agent / imports creating wrong entity | 2–5 | Update agent + import mapping after G4 |
| Underestimating counter-order readers | 3 | Shared line DTO for POS + orders UI |

---

## 6. Effort sketch (non-binding)

| Phase | Relative effort | Notes |
|-------|-----------------|-------|
| 1 Schema | M | Careful constraints |
| 2 Catalogue API/UI | M–L | Parallel to product patterns |
| 3 POS | L | Highest regression surface |
| 4 Reporting | S–M | Query extensions |
| 5 Hardening | S | Flags, docs, aliases |

---

## 7. Stop condition

This roadmap is complete when documentation is accepted. **Implementation starts only on explicit instruction after G0.**
