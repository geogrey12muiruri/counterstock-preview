# BKG Stock — Design System Specification

**Status:** Canonical specification (Feature 5 · Phase 2).  
**Foundation code:** Feature 5 · Phase 3 implemented tokens + primitives (see `docs/UI_UX_ROADMAP.md`); domain page adoption starts Phase 5.  
**Authority:** This document is the source of truth for future UI implementation.  
**Inputs:** `docs/UI_UX_BASELINE.md`, `docs/BKG_STOCK_BRAND_DIRECTION.md`, `docs/PRODUCT_SCOPE.md`, and the current repository UI layer.

**Stack constraint:** Evolve Tailwind CSS v4 + existing `lib/ui/*` class constants. Do **not** introduce shadcn, Radix, Lucide, or another UI framework unless a later phase documents a compelling accessibility need that cannot be met incrementally.

---

## 0. Design-system philosophy

BKG Stock is a **branded operational system**, not a branded generic SaaS dashboard.

It must feel: operational, precise, trustworthy, confident, modern, approachable, efficient.

It must remain:

- dark (authenticated workspace)
- table-first
- dense
- restrained
- border-led
- warm (not cold slate / GitHub gray)
- cinnamon-led (not blue / indigo / purple)

It must **not** become: a shadcn admin kit, card-heavy SaaS template, fintech glass UI, neon dark mode, KPI analytics dashboard, or consumer ecommerce storefront.

Respect `PRODUCT_SCOPE.md`:

> dark theme, sidebar nav, **tables** for lists, explicit row actions, no card / rounded panel wrappers.

Exceptions (checklist panels, auth surfaces) are documented below — they are not a license to cardify lists.

---

## 1. Design principles

1. **Operational information outranks decoration.**  
2. **Color communicates state before brand.** Cinnamon = identity + primary CTA; semantic colors = state/feedback only.  
3. **Tables = records; cards/panels = summaries or interactive chrome only.**  
4. **Action chrome is proportional to consequence.**  
5. **Active store context is always visible in shell chrome.**  
6. **Sharp ops / warmer auth** — two intentional geometry systems, never mixed randomly.  
7. **Density by default; progressive disclosure for complexity.**  
8. **Write the consequence, not only the verb.**  
9. **Status is one shared language across domains.**  
10. **Tokens over one-off Tailwind.** Domain UI consumes semantic tokens/classes — not raw `rose-*` / `emerald-*`.

---

## 2. Design tokens

### 2.1 Theme decision

| Context | Theme |
|---------|--------|
| Workspace (`AppShell`) | Forced dark (current `.dark` on `APP_SHELL_ROOT`) |
| Auth / store select / waiting | Same dark foundation + cinnamon wash (`AuthPageShell`) |
| Light `:root` in `globals.css` | Reserved for future print/marketing only — **not** workspace |

### 2.2 Surfaces

| Token (proposed CSS) | Role | Grounded in |
|----------------------|------|-------------|
| `--background` | App canvas, sidebar default, page canvas | Current dark `hsl(20 8% 9%)` |
| `--surface-sidebar` | Sidebar (may equal background; border separates) | `APP_SIDEBAR` |
| `--surface-page` | Main content area (equals background today) | `APP_MAIN` |
| `--surface` / `--card` | Slightly lifted: sticky headers, panel chrome | Current `--card` ~`hsl(20 8% 11%)` |
| `--surface-muted` / `--muted` | Input wells, nav active, selected row, hover fills | Current `--muted` |
| `--surface-input` | Alias of muted for form fields | `FIELD_INPUT` uses `bg-muted` |
| `--surface-hover` | Hover on rows/nav (`muted` or `muted/80`) | `hover:bg-muted` |
| `--surface-selected` | Active editing row | `DATA_ROW_ACTIVE` = `bg-muted/60` |
| `--surface-overlay` | Backdrop behind sheets | `bg-black/55` |

### 2.3 Borders

| Token | Role |
|-------|------|
| `--border` | Default structure, table rules, panel edges |
| `--border-subtle` | Soft dividers (may = border at lower opacity) |
| `--border-strong` | Emphasized frames (filters, focus containers) |
| `--border-focus` | Focus ring companion (maps to primary or focus token) |
| `--border-destructive` | Danger buttons / destructive outlines |

### 2.4 Text

| Token | Role |
|-------|------|
| `--foreground` | Primary text |
| `--foreground-secondary` | Optional mid emphasis (may = foreground at 0.85) |
| `--muted-foreground` | Labels, meta, table headers, placeholders |
| `--foreground-disabled` | Disabled text (`opacity` on control is acceptable interim) |
| `--primary-foreground` | Text on cinnamon fills |

### 2.5 Brand

| Token | Value / behavior |
|-------|------------------|
| `--primary` | **Cinnamon `#c46a4a`** (`BRAND.colors.cinnamon`) — protected |
| `--primary-hover` | `#c46a4a` at ~90% (current `hover:bg-primary/90`) |
| `--primary-active` | Slightly darker pressed state (implement as `primary/80` or dedicated HSL) |
| `--primary-subtle` | Low-alpha cinnamon wash (auth radial, rare callouts) — **not** for large workspace panels |
| `--primary-foreground` | `#fafaf9` |

### 2.6 Semantic colors

| Token | When used | When NOT used | Text | Background | Border |
|-------|-----------|---------------|------|------------|--------|
| `--success` | Completed states, positive flashes, setup-complete | Brand CTAs; decorative greens | Yes (badge text, flash) | Yes at low alpha | Yes at low alpha |
| `--warning` | Partial / low / needs attention | Errors; primary CTAs | Yes | Yes low alpha | Yes low alpha |
| `--danger` | Errors, cancelled, destructive actions, zero-critical stock | Warnings; brand | Yes | Yes low alpha | Yes |
| `--info` | In-progress document states (confirmed, ordered, in transit) | Success/complete; brand | Yes | Yes low alpha | Optional |

**Dark UI:** semantic colors stay **desaturated**; backgrounds always low-alpha (`/10`–`/15` range). Never neon fills on full rows.

**Neutral status** (Draft, Archived): use muted foreground + border — not a fifth chromatic hue.

### 2.7 Mapping raw Tailwind → tokens (migration rule)

> Domain UI must consume semantic tokens rather than arbitrary Tailwind color classes.

| Current ad-hoc usage | Maps to |
|----------------------|---------|
| `text-rose-300`, `rose-400`, `rose-600`, `border-rose-500/40`, `bg-rose-500/10` | `--danger` (+ foreground/border/bg variants) |
| `text-emerald-400`, `emerald-700`, `border-emerald-500/30`, `bg-emerald-500/5` | `--success` |
| `amber-500`, `accent-amber-600`, auth `ring-amber-500/50` | Workspace focus → **primary/focus token**; warning semantics → `--warning` |
| `text-muted-foreground`, stone-like muted | `--muted-foreground` (keep) |
| `bg-primary`, cinnamon | `--primary` (keep) |
| `text-red-400` (store select) | `--danger` |

Implementation phases replace literals gradually; new code must not add new raw rose/emerald/amber for semantics.

### 2.8 Focus token (resolves inconsistency)

**Canonical workspace + auth focus:**

```text
focus-visible:outline-none
focus-visible:ring-2
focus-visible:ring-[var(--focus-ring)]
focus-visible:ring-offset-0
```

| Decision | Spec |
|----------|------|
| `--focus-ring` | `color-mix` / alpha of **primary (cinnamon)** ~50% — unifies auth amber and workspace primary rings |
| Auth amber ring | **Retire** during Phase 3 foundation |

---

## 3. Typography

| Role | Size | Weight | Line height | Tracking | Notes |
|------|------|--------|-------------|----------|-------|
| Font family | Plus Jakarta Sans | — | — | — | Already in `app/layout.tsx` |
| Auth display | 36–48px | 600 | ~1.05 | tight | `AuthHeroPanel` only |
| Page title | 20px → 24px `sm` | 600 | tight | `tracking-tight` | `PAGE_TITLE` |
| Section heading | 14–16px | 600 | normal | normal | Detail sections |
| Subsection | 12–14px | 500–600 | normal | normal | |
| Body / table cell | 14px (`text-sm`) | 400 | normal | normal | `DATA_TD` |
| Secondary | 14px | 400 | normal | normal | `muted-foreground` |
| Label | 12px | 500 | normal | normal | `FIELD_LABEL` |
| Table header | 12px | 500 | normal | wide | **Uppercase** — keep |
| Metadata / timestamps | 12px | 400 | normal | normal | muted |
| Button (primary) | 14px | 500 | — | normal | `BTN_PRIMARY` |
| Button (ghost) | 12px | 500 | — | normal | `BTN_GHOST` |
| Status badge | 12px | 500 | — | normal | Never uppercase status words |
| Numeric data | 14px | 500 | — | normal | **`tabular-nums` mandatory** |

### Naming debt

Rename `--font-geist-sans` → `--font-bkg-sans` (or wire Plus Jakarta directly into `--font-sans`) during foundation implementation. Behavior unchanged.

### Tabular numerals — mandatory for

- Quantities (on hand, available, reserved, ordered, received, remaining)
- Money (unit price, unit cost, line total, document total)
- Inventory figures in Product Hub
- Aligned numeric columns in tables

Optional for dates unless column-aligned.

---

## 4. Spacing

Prefer the existing Tailwind rhythm; do not invent a foreign scale.

| Context | Spec |
|---------|------|
| Scale | 4, 8, 12, 16, 24, 32, 48 px |
| Page horizontal padding | `px-4` / `sm:px-6` (`APP_MAIN_INNER`) |
| Content max width | `max-w-[96rem]` |
| Page header band | `pt-6 pb-4` + bottom border (`PageScaffold`) |
| Section gaps | 16–24px |
| Form field stack | 16px (`space-y-4`) |
| Label → control | 8px |
| Table cell | `px-3 py-2.5` |
| Table header cell | `px-3 py-2` |
| Button groups | `gap-2` |
| Sidebar width | `md:w-56` |
| Sidebar nav item | `px-3 py-2` |
| Side panel padding | `px-4 sm:px-5` |

---

## 5. Geometry

### Workspace (sharp / operational)

| Element | Radius |
|---------|--------|
| Buttons, inputs, badges, menus | `rounded-sm` (~2–4px) |
| Summary exception (setup checklist) | `rounded-md` — **documented exception** |
| Tables | No outer radius |

### Auth / onboarding (warmer)

| Element | Radius |
|---------|--------|
| Auth fields / submit | `rounded-lg` |
| Brand icon tile | `rounded-lg` |
| Store select rows | `rounded-xl` |

**Rule:** Auth softness must not leak into workspace tables, filters, or primary ops buttons.

---

## 6. Borders, elevation, surfaces

| Level | Treatment | Allowed |
|-------|-----------|---------|
| Flat | Background | Default |
| Structure | `1px border-border` | Default chrome, tables |
| Emphasis | `bg-muted` / selected | Nav active, row active |
| Overlay | Border + **one** shadow | Sheet `shadow-xl`, menu `shadow-lg` only |

**Shadows prohibited** on: list rows, KPI-like summary rows, table cells, page sections, sidebar.

**Sticky table header:** keep inset hairline (`DATA_TH` shadow) — structural, not elevation fashion.

**Backdrop:** dim + optional `backdrop-blur-[1px]` for sheets only.

---

## 7. Color system summary

- Neutrals: warm charcoal family (hue ~20).  
- Brand: cinnamon only.  
- Semantics: four chromatic roles + muted neutral status.  
- No rainbow dashboards.  
- No replacing primary with blue/purple.

---

## 8. Semantic status system & StatusBadge

### 8.1 Component contract — `StatusBadge`

| Property | Spec |
|----------|------|
| Content | **Always visible text label** (humanized) |
| Shape | `rounded-sm`, `text-xs font-medium`, `px-2 py-0.5`, border |
| Optional | Leading 6px dot in semantic color |
| Icons | Optional later; never icon-only |
| Color | Semantic fg + low-alpha bg + border |
| Tables | Yes — status column |
| Page headers | Yes — beside/under title (promote out of prose description over time) |
| Detail sections | Yes |

### 8.2 Semantic categories

| Category | Token | Meaning |
|----------|-------|---------|
| Neutral | muted | Draft, inactive archival |
| Info | `--info` | In progress / committed outbound or inbound doc |
| Warning | `--warning` | Partial, low, attention |
| Success | `--success` | Complete / healthy |
| Danger | `--danger` | Cancelled, critical zero, blocked |

### 8.3 Inventory stock health

| UI label | Code | Semantic | Notes |
|----------|------|----------|-------|
| OK | `ok` | Success | Healthy availability |
| Low | `low` | Warning | Below threshold |
| Zero | `zero` | Danger | No stock |

### 8.4 Sales orders

| Label | Code | Semantic |
|-------|------|----------|
| Draft | `DRAFT` | Neutral |
| Confirmed | `CONFIRMED` | Info |
| Fulfilled | `FULFILLED` | Success |
| Cancelled | `CANCELLED` | Danger |

### 8.5 Purchase orders

| Label | Code | Semantic |
|-------|------|----------|
| Draft | `DRAFT` | Neutral |
| Ordered | `ORDERED` | Info |
| Partially received | `PARTIALLY_RECEIVED` | Warning |
| Received | `RECEIVED` | Success |
| Cancelled | `CANCELLED` | Danger |

### 8.6 Transfers

| Label | Code | Semantic |
|-------|------|----------|
| Draft | `DRAFT` | Neutral |
| In transit | `IN_TRANSIT` | Info |
| Completed | `COMPLETED` | Success |
| Cancelled | `CANCELLED` | Danger |

### 8.7 Entity lifecycle

| Label | Applies | Semantic |
|-------|---------|----------|
| Draft | Product | Neutral |
| Active | Product, category, supplier, customer, warehouse, store | Success (or Neutral if quieter preferred — **default Success for “Active”**) |
| Inactive | Product | Warning |
| Discontinued | Product | Danger |
| Archived | Product, category, supplier, customer, etc. | Neutral |

**Do not change domain strings** — wrap existing label helpers (`salesOrderStatusLabel`, `purchaseOrderStatusLabel`, transfer labels, etc.).

---

## 9. Numeric / data formatting

Canonical helpers (to live under e.g. `lib/ui/format.ts` during implementation):

### Money

| Rule | Spec |
|------|------|
| Helper | `formatMoney(value: number \| string)` |
| Decimals | Minimum 2, maximum 4 (match current PO/order displays) |
| Symbol | **No currency symbol** in Phase 5 unless product later defines one store currency label |
| Negatives | Leading minus; danger color only if “adjustment decrease” contexts need emphasis |
| Zero | `0.00` |
| Locale | Runtime `toLocaleString` default |
| Display | `tabular-nums` |

### Quantity

| Rule | Spec |
|------|------|
| Helper | `formatQty(value)` |
| Decimals | Integers by default (domain is integer qty today) |
| Zero | `0` |
| Alignment | **Right** in table numeric columns |

### Dates / timestamps

| Rule | Spec |
|------|------|
| Date | Locale short date |
| Timestamp | Locale date + time |
| Relative | Optional secondary (“2h ago”) — not required |

### SKU codes

| Rule | Spec |
|------|------|
| Font | Inherit; prefer muted secondary under product name |
| Wrap | Prefer truncate with title attribute on narrow layouts |
| Case | Preserve stored code |

**Multi-currency:** out of scope.

---

## 10. Core component system

### Level 1 — Primitives

| Primitive | Purpose | Use | Don’t use | Density / a11y |
|-----------|---------|-----|-----------|----------------|
| Button | Primary / ghost / danger | Actions | Navigation that isn’t a control | `h-9` primary; focus ring; disabled opacity |
| IconButton | Compact control (⋮) | Row menus | Lone unlabeled icons | `aria-label` required; ≥32px, prefer 36px |
| Input / Select / Textarea | Data entry | Forms | Fancy custom selects unless needed | Label association; `h-9` workspace |
| Label | Field caption | Always with controls | As section titles | `FIELD_LABEL` |
| StatusBadge | State | Status columns/headers | Decorative tags | Text + color |
| Divider | Section break | Forms, panels | Heavy ornament | `border-border` |
| EmptyState | No data | Tables/lists | Loading | Title + sentence + optional CTA |
| Alert / FlashMessage | Feedback | Success/error under header | Modal for routine success | `role="status"` / `alert` |
| ConfirmDialog | Consequence gate | Destructive / high-impact | Routine save | Focus trap; Escape cancels |
| Spinner / pending | Mutation wait | Disable + label change (“Saving…”) | Full-page spinners for every click | Prefer button pending state |

### Level 2 — Application patterns

| Pattern | Canonical today | Rules |
|---------|-----------------|-------|
| PageScaffold | `components/layout/PageScaffold.tsx` | **Required** for workspace pages |
| PageHeader | `PageHeader.tsx` | One `h1`; actions right |
| FormSidePanel | `FormSidePanel.tsx` | Default create/edit; portaled; `.dark` on panel |
| RowActionsMenu | Existing | Overflow actions; portal |
| TablePaginationBar | Existing | Bottom of lists |
| FilterBar | Informal today | Horizontal filters above table |
| SectionHeader | Informal | 14–16px semibold + optional description |
| DetailSection | Informal `dl` / tables | Border-led, not cards |
| ActionBar | Informal on detail pages | Primary / secondary / danger grouping |
| DataTable | `DATA_*` constants | See §11 |
| FormSection | Informal | Label cluster + fields |

### Level 3 — Domain patterns

| Pattern | Purpose |
|---------|---------|
| StoreContextBlock | Sidebar active store (mandatory) |
| DocumentLifecycleHeader | Title + StatusBadge + warehouse/meta |
| InventoryHealthCell | StatusBadge for OK/Low/Zero |
| ProductIdentityCell | Name primary + SKU muted |
| MoneyCell / QtyCell | Tabular right-aligned |
| LineItemEditor | Headered columns for SO/PO/transfer lines |
| StockConsequenceHint | One-line helper under lifecycle CTAs |
| ReceivingEditor | Remaining vs receive-now qty |

---

## 11. Table system

**Protect tables.** They are a core brand + UX strength.

| Aspect | Spec |
|--------|------|
| Header | Sticky, uppercase xs muted, bottom border, bg background/surface |
| Row height | Comfortable dense: ~40–44px via `py-2.5` |
| Cell padding | `px-3 py-2.5` |
| Text align | Left default; **numeric right** |
| Primary text | Foreground |
| Secondary | Muted (SKU, codes) |
| Hover | Optional `hover:bg-muted/40` (add consistently later) |
| Selected | `DATA_ROW_ACTIVE` when panel open for row |
| Overflow | Horizontal scroll wrapper; `min-w-[40rem]` baseline |
| Pagination | `TablePaginationBar` |
| Empty | Single muted cell spanning columns **or** `EmptyState` |
| Loading | Keep prior rows + disable controls; or muted “Loading…” row — no skeleton fad required |
| Actions column | Right; `RowActionsMenu` preferred over many inline buttons |

**Remain a table when:** lists of homogeneous records, multi-column compare, numeric ops.

**Not a table when:** setup checklist, auth hero, single-entity summary `dl`, confirmation dialog body.

**Mobile:** keep table + horizontal scroll by default. Cardize only after usability evidence (roadmap Phase 7) — never as blanket policy.

---

## 12. Forms

| Topic | Spec |
|-------|------|
| Labels | Above field; `FIELD_LABEL` |
| Spacing | 16px between fields |
| Helper | Muted 12–14px under control |
| Errors | Danger text; `role="alert"`; field-level when possible |
| Required | Native `required` + visible indicator if multi-step |
| Disabled | `disabled:opacity-60`; no silent disables without `title`/hint |
| Focus | Canonical focus ring (§2.8) |
| Numeric | `inputMode` appropriate; right-align in line grids |
| Side panel footer | Cancel ghost + Submit primary |

### Line-item editors (canonical)

Visible column headers **required**:

| Domain | Columns |
|--------|---------|
| Sales order | SKU · Quantity · Unit price · (optional Line total) |
| Purchase order | SKU · Quantity · Unit cost · (optional Line total) |
| Transfer | SKU · Quantity |

Headers use table-header typography (xs muted, not necessarily uppercase if space-tight — prefer short Title Case: “Qty”, “Unit cost”).  
Never rely on `aria-label` alone for the primary operator path.

---

## 13. Actions & lifecycle UX

| Action | Typical tone | Stock effect (presentation must say) | Confirm? |
|--------|--------------|--------------------------------------|----------|
| Create / Add | Primary | None | No |
| Save draft | Primary | None | No |
| Edit | Ghost | None | No |
| Confirm (sales) | Primary | **Reserves** stock | Soft confirm if large qty (optional); default ConfirmDialog when risk high |
| Fulfill | Primary | **Reduces** stock | Yes if not already explicit on detail with consequence text |
| Order (PO) | Primary | **No** stock change | No (helper text required) |
| Receive (PO / inventory) | Primary | **Increases** stock | Consequence text; confirm if oversize |
| Ship (transfer) | Primary | Source decreases / in transit | Consequence text |
| Receive transfer | Primary | Destination increases (opening required) | Consequence text |
| Adjust | Ghost/Primary | Changes on-hand | **Yes** |
| Cancel | Danger | Docs close; stock rules per domain | **Yes** |
| Archive | Danger/Ghost | Hides from active pickers | **Yes** when hard to undo |

### UI structure for inventory-mutating actions

1. **Action** control  
2. **Context** (warehouse, SKU, document id)  
3. **Consequence** one-liner  
4. **Confirmation** when required (§14)  
5. **Result** FlashMessage (success/error stating whether stock changed)

---

## 14. Confirmation behavior

### Routine — no dialog

Open, Edit, Save draft, Add line, Filter, Paginate, Close panel.

### State-changing — consequence text required; dialog optional

Confirm order, Order PO, Ship, Receive, Fulfill — if the detail page already shows a clear consequence + explicit CTA, dialog may be skipped; prefer dialog when action is from a row menu with low context.

### Destructive / irreversible — dialog required

Cancel order/PO/transfer, Archive, Remove member, Delete warehouse (when allowed), Adjust stock.

### ConfirmDialog content

| Element | Spec |
|---------|------|
| Title | Verb + object (“Cancel purchase order?”) |
| Body | Consequence summary (stock/doc effects) |
| Primary | Confirm verb matching action (danger tone if destructive) |
| Cancel | “Keep editing” / “Back” ghost |
| Loading | Disable both; primary shows pending label |
| Failure | Inline alert in dialog; do not close on error |

---

## 15. Navigation & information architecture

### Proposed groups (same routes — no new destinations)

```text
Overview
  · Overview

Catalogue
  · Products
  · Categories

Stock
  · Inventory
  · Transfers
  · Warehouses

Sales
  · Orders
  · Customers

Purchasing
  · Purchasing
  · Suppliers

Administration
  · Team
  · Settings   (adminOnly — existing)
```

| Topic | Spec |
|-------|------|
| Grouping logic | Business domain story |
| Order | Overview → flow of goods (catalogue → stock → sales → purchasing) → admin |
| Active state | Current `APP_NAV_LINK_ACTIVE` |
| Group labels | xs uppercase muted; not clickable |
| Collapse | Desktop: groups always visible (no accordion required v1) |
| Mobile | Horizontal scroll **or** grouped sections in top chrome; avoid losing Settings |
| Brand home | **`/workspace/overview`** (fix Warehouses link) |
| Scalability | New modules join an existing group; new group only for new domain |

---

## 16. Store / workspace context

| Surface | Spec |
|---------|------|
| Sidebar | “Active store” label + name + code (keep) |
| Switch store | Footer link when `storeCount > 1` |
| Mobile | Store block remains above nav |
| Page header | May repeat store name when ambiguity is high (Overview, Product Hub) — not mandatory everywhere |
| Product Hub | Explicit sections: **Product (global)** vs **This store** vs **Warehouses** |
| Warehouse | Always named in inventory/transfer/PO contexts — never implied |

Operators must answer without hunting:

1. Which store am I in?  
2. Which warehouse does this action use?  
3. Is this product identity global or store configuration?

---

## 17. Overview principles

**First 10 seconds:** what needs attention, then where to go.

| Tier | Content | Rule |
|------|---------|------|
| 1 | Needs attention | Low/zero stock counts, draft sales orders, open/partial POs, in-transit transfers — each with deep link |
| 2 | Setup checklist | Only if incomplete (existing) |
| 3 | Store snapshot counts | Existing definition list — demote below attention |

Every Overview element must enable a **decision or action**.  
No charts. No colorful KPI card grid. No vanity metrics.

---

## 18. Product Hub hierarchy

| Priority | Content | Presentation |
|----------|---------|--------------|
| 1 | Identity (name, SKU) | Title |
| 2 | Product state | StatusBadge |
| 3 | Store enablement / flags | Compact dl |
| 4 | Sell price (active store) | Prominent money + edit |
| 5 | Stock position summary | Total available / reserved glance |
| 6 | Warehouse breakdown | **Table** |
| 7 | Purchasing signals | Secondary dl (last cost, open POs) |
| 8 | Movement history | Table + pagination |

Immediately visible: 1–5. Secondary: 6–7. History: 8 (scroll).  
Do not convert Hub into a card dashboard.

---

## 19. Page archetypes

### List

`PageHeader` → `FilterBar` → `DataTable` → Pagination → `FormSidePanel`

### Detail

`PageHeader` + StatusBadge → `ActionBar` → summary → sections/tables → flashes

### Create/edit

`FormSidePanel` with consequence description + headered line editors

### Operational (Inventory)

Filters (warehouse!) → health-aware table → row ops → consequence-aware panels

---

## 20. Responsive rules

| Breakpoint | Behavior |
|------------|----------|
| Desktop (`md+`) | Sidebar left; dense tables; side panel `max-w-lg` |
| Tablet | Same structures; slightly tighter; tables scroll-x if needed |
| Mobile | Top chrome + horizontal/grouped nav; panel full width; tables scroll-x; primary action in header wraps |

| May hide on narrow | Keep visible |
|--------------------|--------------|
| Secondary meta columns | Name/SKU, status, primary qty, actions |
| Optional line totals | Qty + price/cost |

Touch: prefer 36px controls; primary CTA ≥36px height.

---

## 21. Accessibility

| Topic | Standard |
|-------|----------|
| Keyboard | All actions reachable; menus arrow-key desirable (enhance RowActionsMenu later) |
| Focus | Single cinnamon focus ring; never `outline-none` without visible replacement |
| Labels | Visible or `aria-label`; line headers preferred over aria-only |
| Dialogs | `role="dialog"`, `aria-modal`, labelled title (FormSidePanel already) |
| Menus | `aria-expanded`, `role="menu"` (existing) |
| Status | Text always; color reinforces |
| Errors | `role="alert"` + next step |
| Contrast | Muted text on dark ≥ 4.5:1 for essential labels where feasible |
| Touch | ≥32px; prefer 36px |
| Reduced motion | Respect `prefers-reduced-motion`: skip panel translate; keep opacity instant |
| Scroll | Hidden scrollbars are debt — provide visible affordance or `scrollbar-gutter` strategy in Phase 7 |

---

## 22. Iconography

| Allowed | Not allowed |
|---------|-------------|
| Brand package/monogram | Icons on every table row |
| Optional nav group glyphs (Phase F / optional) | Icon-only status |
| ⋮ for overflow | Emoji decoration |
| Rare empty-state glyph | Illustrated mascots |

UI must remain understandable if all icons removed (text labels remain).  
Icon-only buttons require `aria-label`.

**Lucide:** optional later; default = no new dependency.

---

## 23. Motion

| Allowed | Duration |
|---------|----------|
| Hover color/bg | ~150ms |
| Focus ring | instant / short |
| Panel/menu appear | ≤200ms opacity/translate **or** none |
| Button pending opacity | — |

**Forbidden:** page transition libraries, parallax, dashboard animations, celebratory motion.

`prefers-reduced-motion: reduce` → disable non-essential motion.

---

## 24. Empty / loading / error

### Empty

Answer: what / why / next. Pattern: title + one sentence + optional primary CTA (“Add supplier”).

### Loading

| Context | Pattern |
|---------|---------|
| Route transition | Next.js default OK |
| Table refresh | Disable filters/actions; keep structure |
| Side panel save | Button pending + `closeDisabled` (existing) |
| Mutation | Button label “Saving…” / “Receiving…” |

### Error

Template: **What happened** + **What changed (or didn’t)** + **What to do**.  
No Prisma / HTTP / “internal” jargon in operator-facing copy.

---

## 25. UX writing

Follow Brand Direction. Protected terms:

| Use | Don’t casually use |
|-----|--------------------|
| Store | Shop |
| Warehouse | Location (unless explaining address) |
| SKU | Item (alone) |
| Supplier | Vendor |
| Customer | Client (in UI chrome) |
| Opening stock | Initial sync / seed (in ops UI) |
| Receive / Confirm / Fulfill / Order | Checkout |

Buttons = verbs. Helpers = sentences. Destructive copy names outcomes.

---

## 26. Brand expression

| Surface | Expression |
|---------|------------|
| Auth | Full brand: mark, hero line, cinnamon CTA, wash |
| Store select | Brand + warm selectable rows |
| Sidebar | Compact BrandMark + cinnamon tile |
| Workspace pages | Quiet — data and status lead |
| Feedback | Semantic colors; cinnamon only for primary actions |
| Future email/PDF | Same cinnamon + Plus Jakarta |

Brand home link → Overview.

---

## 27. Protected design principles (guardrails)

Future agents **must not**:

- Abandon dark workspace for light without an explicit project
- Replace cinnamon with blue/purple/indigo
- Cardify list pages
- Add chart libraries for Overview vanity
- Add decorative workspace imagery
- Reduce density into sparse marketing layouts
- Introduce glassmorphism as default
- Change inventory math, RBAC, APIs, or lifecycle semantics under a “UI” banner
- Invent routes for nonexistent features
- Create color-only status

---

## 28. Implementation architecture

| Concern | Canonical location |
|---------|-------------------|
| CSS variables | `app/globals.css` + `@theme inline` |
| Shell / table / button / field classes | `lib/ui/app-shell-styles.ts` (**evolve, don’t replace**) |
| Auth surfaces | `lib/ui/surface-styles.ts`, `components/auth/auth-glass-styles.ts` |
| Brand copy/colors | `lib/brand.ts` |
| Nav config | `lib/navigation/workspace-nav.ts` (+ group metadata) |
| Formatters | New `lib/ui/format.ts` (or similar) |
| Status map + StatusBadge | New `lib/ui/status.ts` + `components/shared/StatusBadge.tsx` |
| ConfirmDialog / EmptyState / Flash | `components/shared/*` |
| Layout patterns | `components/layout/*` |
| Domain views | Existing `components/{domain}/*` consume shared primitives |

**Portals:** continue requiring `.dark` on portaled surfaces (FormSidePanel pattern).

**No shadcn/Radix** by default.

---

## 29. Implementation sequence

| Phase | Name | Delivers | Depends on |
|-------|------|----------|------------|
| **1** | Baseline | `UI_UX_BASELINE.md`, brand direction | — |
| **2** | Design system specification | **This document** + roadmap update | Phase 1 |
| **3** | Foundation implementation | Tokens, focus, formatters, StatusBadge, Flash/Empty, style-constant mapping | Phase 2 |
| **4** | Shell / navigation | Grouped nav, brand→Overview, stronger store context | Phase 3 |
| **5** | Operational UX | Badges on lists/details, line headers, confirmations, consequence hints | Phase 3 |
| **6** | High-value pages | Overview attention, Product Hub hierarchy, Inventory/Orders/PO/Transfer polish | Phases 4–5 |
| **7** | Responsive / a11y | Touch, scroll affordance, focus trap hardening, reduced motion | Phase 5–6 |
| **8** | Brand assets | Favicon, mark/wordmark, OG | Phase 3+ |

**Hard rule:** Phase 6 page work must not invent local colors/radii/status styles that bypass Phase 3 tokens.

---

## 30. Acceptance criteria

Implementation is successful when:

1. Same semantic state looks the same across sales, purchasing, transfers, inventory, and entities.  
2. Same button intent (primary/ghost/danger) matches across domains.  
3. Forms share label/spacing/focus/error behavior.  
4. Numeric columns use tabular nums and consistent formatters.  
5. Active store is obvious without reading page body.  
6. Tables remain dense and horizontally usable on mobile.  
7. Focus visibility is consistent (no amber vs primary split).  
8. Destructive flows explain consequences.  
9. Redesigned surfaces contain **no** raw rose/emerald/amber semantic one-offs.  
10. No page invents a private spacing/radius/status language.  
11. Brand is recognizable without overwhelming data.  
12. **No** underlying business behavior, RBAC, or stock math changes.

---

## Document control

| Version | Phase | Notes |
|---------|-------|-------|
| Phase 1 draft | Proposal | Superseded |
| **Phase 2** | **Canonical spec** | This file |

*Companion roadmap: `docs/UI_UX_ROADMAP.md`.*
