# BKG Stock — UI/UX Roadmap (Feature 5)

**Status:** Phase 5A Overview dashboard **implemented** — remaining Phase 5 patterns + Phase 6+ not started.  
**Canonical spec:** [`BKG_STOCK_DESIGN_SYSTEM.md`](./BKG_STOCK_DESIGN_SYSTEM.md)  
**Inputs:** [`UI_UX_BASELINE.md`](./UI_UX_BASELINE.md), [`BKG_STOCK_BRAND_DIRECTION.md`](./BKG_STOCK_BRAND_DIRECTION.md), [`PRODUCT_SCOPE.md`](./PRODUCT_SCOPE.md)

---

## Phase overview

| Phase | Name | Type | Gate |
|-------|------|------|------|
| **1** | Baseline audit & brand direction | Docs | Complete |
| **2** | Design system specification & UI architecture | Docs | Complete |
| **3** | Design system foundation implementation | Code | **Complete** |
| **4** | Shell / navigation | Code | **Complete** |
| **5** | Operational UX patterns | Code | **5A Overview done** — 5.1–5.8 remaining |
| **6** | High-value page redesign | Code | Requires Phases 4–5 (no bypass) |
| **7** | Responsive / accessibility refinement | Code | Requires Phase 5–6 surfaces |
| **8** | Brand assets / polish | Code + assets | Parallel after Phase 3 ✓ |

**Hard dependency rule:** Phase 6 must not introduce page-local color, radius, or status languages. Foundation first.

---

## Phase 5A — Overview dashboard (2026-09-15)

### What was implemented

- `/workspace/overview` rebuilt as an attention-first operational surface (not record-count-first).
- `server/overview/overview-dashboard-query.ts` aggregates permission-gated signals via `canInStore` (`stock.read` / `orders.read` / `purchasing.read`).
- Sections (border-led tables, no charts / KPI cards): Needs attention → Setup checklist (if incomplete) → Inventory situation → Recent activity → Store snapshot.
- Reuses `StatusBadge`, `formatQty` / `formatTimestamp`, `PageScaffold`, existing stock-status rules (zero / low vs reorder point), and document statuses.

### Intentionally deferred

- Full Phase 5.1–5.8 StatusBadge adoption on domain list pages
- ConfirmDialog wiring / consequence helpers
- Broader Phase 6 page redesigns

---

## Phase 4 — Implementation notes (2026-09-15)

### What was implemented

- Grouped workspace navigation (Overview → Catalogue → Stock → Sales → Purchasing → Administration) in `lib/navigation/workspace-nav.ts`.
- Brand mark home → `/workspace/overview` (`WORKSPACE_BRAND_HOME`).
- Desktop sidebar (`md+`): compact BrandMark, grouped nav, Active store + Switch store / New store / sign-out in footer.
- Mobile top chrome: store context always visible; labeled menu toggle opens the same grouped destinations (Settings remains for authorized users).
- Active-route resolution for nested detail paths + `aria-current="page"`; nav links use canonical cinnamon `FOCUS_RING`.
- Shared `WorkspaceNav` + `StoreContextBlock` primitives; existing `AppShell` / `PageScaffold` / `PageHeader` retained.

### Architecture reused

- `requireWorkspaceContext`, `bkg_current_store` cookie hint, `/stores/select` switch flow, `canManageStore` visibility — **unchanged**.
- Phase 3 tokens / `lib/ui/app-shell-styles.ts` evolved (not replaced).
- No new UI libraries.

### Responsive

- Desktop: persistent `w-56` sidebar.
- Tablet/mobile: sidebar hidden; header + expandable grouped panel; main content full width.

### Accessibility

- Keyboard: links, menu toggle, Escape closes mobile nav and restores focus to toggle.
- `aria-expanded` / `aria-controls` / `aria-label` on menu control; `aria-current` on active route.
- Focus styling via `--focus-ring` (cinnamon). Authenticated visual inspection of the live shell was not performed (session-gated).

### Verification

- `npm test` — 191 passed (incl. `workspace-nav` tests)
- `npm run typecheck` — pass
- `npx next build` — pass
- ESLint on Phase 4 paths (`lib/navigation`, `components/layout`, `app-shell-styles`) — clean; full-repo `npm run lint` still fails on pre-existing `.vercel` / generated artifacts (not introduced here)

### Intentionally deferred

- Domain page redesign (Overview, Product Hub, tables, etc.) — Phases 5–6
- StatusBadge / formatter / ConfirmDialog adoption across domains — Phase 5
- Optional store name reinforcement in page headers — Phase 4.5 P2 / later
- Touch/focus-trap hardening beyond shell — Phase 7
- Favicon / wordmark assets — Phase 8

### Spec deltas

None — Phase 2 shell IA was implementable as written. Warehouses remains under Stock (design-system order); brand home corrected from Warehouses → Overview.

---

## Phase 3 — Implementation notes (2026-09-15)

### Token location

`app/globals.css` — surfaces, borders, text, brand, semantic (`success` / `warning` / `danger` / `info`), `--focus-ring`.  
Tailwind v4 `@theme inline` maps `--color-*` utilities. Font CSS var renamed to `--font-bkg-sans` (`app/layout.tsx`).

### Shared style constants

`lib/ui/app-shell-styles.ts` — consumes tokens; exports `FOCUS_RING`, semantic `BTN_DANGER`, `BTN_ICON`, `FIELD_INPUT_INVALID`, `DATA_TD_NUMERIC` / `DATA_TH_NUMERIC`, `NUMERIC`.

Auth focus: `components/auth/auth-glass-styles.ts` uses `FOCUS_RING` (amber retired).

### Formatters

`lib/ui/format.ts` — `formatMoney`, `formatQty`, `formatDate`, `formatTimestamp` (+ tests).  
**Not yet** adopted by domain components (local `money()` helpers remain — Phase 5 migration).

### Status system

`lib/ui/status.ts` — `resolveStatus` / semantic map.  
`components/shared/StatusBadge.tsx` — text + semantic chrome.  
**Not yet** wired into Orders / Purchasing / Inventory tables (Phase 5).

### Shared primitives

| Primitive | Path |
|-----------|------|
| EmptyState | `components/shared/EmptyState.tsx` |
| FlashMessage | `components/shared/FlashMessage.tsx` |
| ConfirmDialog | `components/shared/ConfirmDialog.tsx` (foundation only — not wired to domain actions) |

### Intentionally deferred (still Phase 5+)

- Overview attention queue  
- Domain page redesign / StatusBadge adoption  
- ConfirmDialog wiring  
- Replacing local `money()` / raw rose-emerald in feature files  
- Favicon / brand assets  
- Responsive scrollbar strategy  

### Spec deltas

None — Phase 2 decisions were implementable as written.

---

## Phase 1 — Baseline (complete)

**Artifacts:** `UI_UX_BASELINE.md`, `BKG_STOCK_BRAND_DIRECTION.md`

---

## Phase 2 — Design system specification (complete)

**Artifacts:** `BKG_STOCK_DESIGN_SYSTEM.md` (canonical), this roadmap

---

## Phase 4 — Shell / navigation

**Goal:** Orientation and store comprehension. **Status: complete** (2026-09-15).

| ID | Work | Depends | P | Status |
|----|------|---------|---|--------|
| 4.1 | Brand mark → `/workspace/overview` | Phase 2 | P0 | Done |
| 4.2 | Grouped nav in `workspace-nav.ts` + `AppSidebar` | Phase 3 ✓ | P1 | Done |
| 4.3 | Strengthen Active store visual hierarchy | Phase 3 tokens | P1 | Done |
| 4.4 | Sidebar footer action consistency | Phase 3 | P2 | Done (workspace ghost styling) |
| 4.5 | Optional store reinforcement in Overview / Product Hub headers | 4.3 | P2 | Deferred |

---

## Phase 5 — Operational UX patterns

| ID | Work | Depends | P | Status |
|----|------|---------|---|--------|
| 5A | Overview attention dashboard | Phase 3–4 ✓ | P0 | **Done** |
| 5.1 | StatusBadge on Orders / Purchasing / Transfers lists + detail headers | StatusBadge ✓ | P0 | Pending |
| 5.2 | Stock health badges on Inventory + Product Hub | StatusBadge ✓ | P0 | Pending |
| 5.3 | Entity Active/Archived/(Discontinued) badges | StatusBadge ✓ | P1 | Pending |
| 5.4 | Line-item editors: visible Qty / Unit price / Unit cost headers | Spec §12 | P0 | Pending |
| 5.5 | Wire `ConfirmDialog` for Cancel / Archive / Adjust | ConfirmDialog ✓ | P1 | Pending |
| 5.6 | Consequence helper text under lifecycle CTAs | Spec §13 | P0 | Pending |
| 5.7 | Replace local `money()` with `formatMoney` in touched files | format.ts ✓ | P1 | Pending |
| 5.8 | Replace raw rose/emerald flashes with `FlashMessage` where touched | FlashMessage ✓ | P1 | Pending |

---

## Phase 6 — High-value page redesign

Blocked on Phases 4–5. Overview attention queue, Product Hub glance strip, Inventory opening guidance, transactional ActionBars.  
**Forbidden:** chart library; card-grid lists; primary color change; business-logic edits.

---

## Phase 7 — Responsive / accessibility refinement

Touch targets, panel footers, scroll affordance, focus-trap hardening, reduced motion (CSS foundation already includes a reduced-motion media query).

---

## Phase 8 — Brand assets / polish

Favicon, BrandMark/wordmark, OG image, voice pass.

---

## Out of scope (all Feature 5 phases)

- New business modules  
- Schema / API / stock math / lifecycle semantics changes  
- Multi-currency engine  
- shadcn/Radix/Lucide adoption (unless separate ADR)  
- Light theme project  
- Charting / analytics platform  

---

## Definition of done (Feature 5 overall)

Meets acceptance criteria in `BKG_STOCK_DESIGN_SYSTEM.md` §30.
