# BKG Stock — UI/UX Baseline (Feature 5 · Phase 1)

**Status:** Discovery only — no redesign implemented.  
**Evidence date:** 2026-09-15  
**Sources:** repository inspection; deployed login at `https://bkg-stock-app.vercel.app/login` (authenticated workspace not inspected live — session required).

Legend used below:

- **Observed** — verified in code or deployed public UI  
- **Inferred** — reasonable conclusion from code patterns  
- **Recommended** — deferred to design-system / roadmap docs  

---

## 1. Current-state summary

**Observed.** BKG Stock is a dark, table-first operational workspace with a thin shared style layer (`lib/ui/app-shell-styles.ts` + CSS variables in `app/globals.css`). Auth screens are more expressive (cinnamon wash, radial glow, glass-like fields). The product workspace deliberately avoids card grids and dashboard chrome — documented in `docs/PRODUCT_SCOPE.md`:

> dark theme, sidebar nav, **tables** for lists, explicit row actions, no card / rounded panel wrappers.

Visually the app already feels **restrained and operational**, but brand identity is uneven: auth has personality; workspace chrome is competent generic dark SaaS; statuses are plain text; navigation is a flat list of 12 destinations; store context exists in the sidebar but is easy to miss once working in dense tables.

---

## 2. UI architecture map

### 2.1 Technology

| Layer | Observed |
|-------|----------|
| Framework | Next.js App Router 15 |
| Styling | Tailwind CSS v4 (`@import "tailwindcss"`) |
| Tokens | CSS custom properties on `:root` / `.dark` + `@theme inline` |
| Component library | **None** — no `components/ui`, no shadcn, no Radix, no Lucide |
| Class reuse | String constants in `lib/ui/app-shell-styles.ts`, `lib/ui/surface-styles.ts`, `components/auth/auth-glass-styles.ts` |
| Font | Plus Jakarta Sans via `next/font` (CSS var still named `--font-geist-sans`) |
| Icons | Inline SVG package icon in `BrandMark` only; row menus use `⋮` glyph |

### 2.2 Layouts & shells

| Surface | File | Role |
|---------|------|------|
| Root | `app/layout.tsx` | Font + metadata from `BRAND` |
| Auth | `AuthPageShell` + `AuthHeroPanel` | Forced `.dark`, charcoal + cinnamon wash |
| Workspace | `app/workspace/layout.tsx` → `AppShell` → `AppSidebar` + main | Forced `.dark` via `APP_SHELL_ROOT` |
| Page chrome | `PageScaffold` + `PageHeader` | Sticky header band + scroll body |
| Create/edit | `FormSidePanel` | Right drawer, portaled, Escape/backdrop |

### 2.3 Routes (workspace)

| Route | Archetype | Primary UI |
|-------|-----------|------------|
| `/workspace/overview` | Summary list | Setup checklist + definition list counts |
| `/workspace/products` | List + side panel | `ProductTable` |
| `/workspace/products/[id]` | Detail hub | `ProductHubView` |
| `/workspace/categories` | List + side panel | `CategoryTable` |
| `/workspace/inventory` | Operational list | `InventoryTable` |
| `/workspace/inventory/[id]` | Detail / history | `InventoryDetailView` |
| `/workspace/transfers` | List + side panel | `TransferWorkspace` |
| `/workspace/transfers/[id]` | Transaction detail | `TransferDetailView` |
| `/workspace/orders` | List + side panel | `OrderWorkspace` |
| `/workspace/orders/[id]` | Transaction detail | `OrderDetailView` |
| `/workspace/customers` | List + side panel | `CustomerTable` |
| `/workspace/purchasing` | List + side panel | `PurchasingWorkspace` |
| `/workspace/purchasing/[id]` | Transaction detail | `PurchaseOrderDetailView` |
| `/workspace/suppliers` | List + side panel | `SupplierTable` |
| `/workspace/warehouses` | List + side panel | `WarehouseTable` |
| `/workspace/team` | List + side panel | `TeamTable` |
| `/workspace/settings` | Form page | `StoreSettingsForm` |

Auth / store entry: `/login`, `/register`, `/stores/select`, `/stores/new`, `/waiting`.

### 2.4 Navigation

**Observed** (`lib/navigation/workspace-nav.ts`): flat primary nav — Overview, Products, Categories, Inventory, Transfers, Orders, Customers, Purchasing, Suppliers, Warehouses, Team, Settings (admin).

- Active state: muted background + medium weight (`APP_NAV_LINK_ACTIVE`).  
- Mobile: horizontal scroll strip; desktop: left sidebar `md:w-56`.  
- No secondary/contextual nav, no breadcrumbs, no domain grouping.  
- Brand mark in sidebar links to **`/workspace/warehouses`** (surprising home).

### 2.5 Implicit design system (already present)

Canonical constants (preserve as foundation):

| Token group | Examples |
|-------------|----------|
| Shell | `APP_SHELL_ROOT`, `APP_SIDEBAR`, `APP_MAIN_INNER` (`max-w-[96rem]`) |
| Page | `PAGE_TITLE`, `PAGE_DESCRIPTION`, `PAGE_HEADER` |
| Table | `DATA_TABLE`, `DATA_TH`, `DATA_TD`, `DATA_TABLE_WRAP` |
| Buttons | `BTN_PRIMARY`, `BTN_GHOST`, `BTN_DANGER` |
| Fields | `FIELD_INPUT`, `FIELD_LABEL` |
| Panel | `FORM_SIDE_PANEL*` |

Shared components already acting as primitives:

- `PageScaffold`, `PageHeader`
- `FormSidePanel`
- `RowActionsMenu`
- `TablePaginationBar`
- `SkuCombobox`
- `BrandMark`

---

## 3. Brand baseline

| Element | Observed |
|---------|----------|
| Name | **BKG Stock** (`lib/brand.ts`) |
| Tagline | “Inventory intelligence” |
| Description | “Multi-shop inventory, stock, orders, and invoices for retail operations.” |
| Palette named | `whiteSmoke #f5f6f4`, `cinnamon #c46a4a`, `dustGrey #d6ccc2` |
| Logo | CSS box + inline package SVG — **not** a real logomark asset |
| Favicon / app icon | **None** in `app/` or `public/` |
| Imagery | Auth hero: CSS grid + blur orbs only — no photography |
| Tone | Operational, short; auth hero line: “Every item accounted for.” |

**Inferred.** Brand personality is strongest on login; weakest inside the workspace where cinnamon appears mainly as primary buttons and brand icon fill.

---

## 4. Visual language (current)

### Color

**Observed.**

- Workspace forces dark tokens (`hsl` charcoal backgrounds, stone-like muted text).  
- Light `:root` tokens exist but are effectively unused once `.dark` is applied on the shell.  
- Primary = cinnamon `#c46a4a` consistently.  
- Semantic feedback uses raw Tailwind: `rose-300` / `rose-400` / `rose-600`, `emerald-400` / `emerald-700`, occasional `amber` (auth focus, inventory checkbox).  
- Status columns are **plain text** (Draft, Ordered, Low, Zero) — color is not used for lifecycle status.

**Inferred.** Semantic colors exist for messages only, not a shared status system → conflicting rose shades across light/dark class pairs in Inventory vs rose-300 elsewhere.

### Typography

**Observed.**

- Family: Plus Jakarta Sans 400/500/600/700.  
- Page title: `text-xl` / `sm:text-2xl`, `font-semibold`, `tracking-tight`.  
- Body/table: `text-sm`.  
- Labels: `text-xs font-medium text-muted-foreground`.  
- Table headers: uppercase, tracking-wide, muted.  
- Numbers: default proportional digits; local `money()` helpers with 2–4 fraction digits — duplicated across modules, not tabular-nums.

### Shape

**Observed.**

| Context | Radius |
|---------|--------|
| Workspace buttons/inputs | `rounded-sm` |
| Brand icon / auth fields | `rounded-lg` |
| Store select cards | `rounded-xl` |
| Setup checklist | `rounded-md` |

Philosophy comment in `app-shell-styles.ts`: “sharp edges, no card chrome.” Auth deliberately softer.

### Depth

**Observed.** Workspace relies on **borders and muted fills**, not elevation. Exceptions: FormSidePanel `shadow-xl`, RowActionsMenu `shadow-lg`, auth inner shadows. Tables use sticky header with inset shadow hairline.

### Iconography

**Observed.** Almost icon-free. No icon library. Nav is text-only. Actions use text buttons or `⋮`.

### Motion

**Observed.** Minimal: `transition` / `hover:` on links and buttons; no page transitions; panel appears without defined enter animation; no skeleton loaders (pending = disabled controls + opacity).

---

## 5. Component inventory

### Buttons

| Variant | Height | Notes |
|---------|--------|-------|
| Primary | `h-9` workspace / `h-11` auth | Auth more padded |
| Ghost | `h-8` | Border + transparent |
| Danger | `h-8` | Rose border/text |
| Icon menu trigger | `h-8 w-8` | RowActionsMenu |

### Forms

- Side-panel forms dominate create/edit.  
- Detail pages host lifecycle actions inline (Confirm, Fulfill, Receive, Cancel).  
- Labels often `FIELD_LABEL` (xs muted); auth uses larger foreground labels.  
- Line editors (orders/PO/transfers) use dense grids without visible column headers for qty/price/cost (**Observed** UX friction on PO create).

### Tables

Dense, sticky headers, min-width ~40rem, horizontal scroll wrapper. Empty states are muted single-cell messages (“No orders yet.”).

### Dialogs / sheets

- **Sheet:** `FormSidePanel` (canonical).  
- **No modal dialog primitive** for confirmations — destructive actions often fire from menus or inline forms.  
- Dropdown: custom portaled `RowActionsMenu`.

### Cards

Rare by design. Setup checklist uses a bordered muted panel (`rounded-md`). Overview intentionally uses a definition list, not KPI cards.

### Badges / tabs / tooltips / breadcrumbs / toasts

**Observed absent** as shared primitives. Status = text. Filters = native `<select>`. Success/error = inline paragraph under the header.

---

## 6. Data presentation baseline

| Data type | Current treatment |
|-----------|-------------------|
| Quantities | Plain integers in table cells; reserved vs available shown as separate columns where implemented |
| Money | Local `money()` → locale string, 2–4 dp; no currency symbol standard |
| Dates | ISO-ish / locale via `toLocaleString` on detail views |
| Product identity | Name + SKU code (muted) |
| Stock health | Text: OK / Low / Zero — **no color encoding in the status cell** |
| Order / PO / transfer status | Humanized label functions; plain text in tables; detail pages put status in `PageHeader` description |
| Store context | Sidebar “Active store” + often repeated in page description |

---

## 7. Status language inventory

| Domain | States (code) | UI label | Visual |
|--------|---------------|----------|--------|
| Product / category / supplier / customer / warehouse | `active`, `archived` (+ product discontinued variants) | Title case / as stored | Plain text |
| Inventory stock | `ok`, `low`, `zero` | OK / Low / Zero | Plain text |
| Transfer | DRAFT → IN_TRANSIT → COMPLETED / CANCELLED | Draft / In transit / Completed / Cancelled | Plain text |
| Sales order | DRAFT → CONFIRMED → FULFILLED / CANCELLED | Draft / Confirmed / Fulfilled / Cancelled | Plain text |
| Purchase order | DRAFT → ORDERED → PARTIALLY_RECEIVED → RECEIVED / CANCELLED | Draft / Ordered / Partially received / Received / Cancelled | Plain text |

**Observed gap:** no shared `StatusBadge`, no semantic color map, no icon affordance. Users must read words carefully across modules — terminology is already fairly consistent (**Keep**).

---

## 8. Information architecture

### Does nav tell the business story?

**Inferred.** Partially. Domains exist, but ordering mixes catalogue (Products, Categories), stock (Inventory, Transfers, Warehouses), commerce (Orders, Customers), supply (Purchasing, Suppliers), and admin (Team, Settings) without grouping. Operators scanning 12 items pay a comprehension tax.

### Store context

**Observed strengths:** sidebar “Active store” with name + code; Switch store when `storeCount > 1`; overview description includes store name.  
**Observed weaknesses:** Brand link → Warehouses; no persistent warehouse filter context in chrome; Product Hub mixes global product identity with active-store stock/price — explained in sections but easy to misread under time pressure.

### Overview (first 10 seconds)

**Observed.** Setup checklist (if incomplete) + count rows with “Open” links. No urgency queue (low stock, open POs, draft orders). Useful for empty/onboarding stores; thin for day-to-day operations.

---

## 9. Product & inventory UX (baseline questions)

### Product Hub

**Observed.** Answers identity, status, type flags, store enablement, sell price (active store), stock by warehouse, recent movements, purchasing signals (last received cost, open PO count). Hierarchy is sectioned definition lists + tables — scannable but visually flat; no “at a glance” stock health strip.

### Inventory

**Observed.** Filters + table of on-hand / available / status + row actions (Opening / Receive / Adjust / History). Opening-before-receive rule is enforced server-side and surfaced as error copy — correct operationally, easy to stumble on during purchasing receive (**document clearly in UI standards**).

---

## 10. Transactional UX

| Workflow | Clarity (**Observed**) |
|----------|------------------------|
| Sales: Draft → Confirm → Fulfill | Detail page actions; confirm reserves stock; fulfill depletes — copy in docs stronger than UI consequence hints |
| Purchasing: Draft → Order → Receive | Order does not change stock; Receive does — panel copy says this; detail page receive qty inputs default to remaining |
| Transfers: Draft → Ship → Receive | Destination opening required — same inventory rule |

**Gap:** irreversible / inventory-mutating actions lack a shared confirmation pattern and consequence summary.

---

## 11. Responsive baseline

| Area | Desktop | Mobile (**Observed** from classes) |
|------|---------|-------------------------------------|
| Shell | Sidebar left | Top brand/store + horizontal nav scroll |
| Content | `max-w-[96rem]` padded | Same padding scale `px-4 sm:px-6` |
| Tables | Full columns | Horizontal scroll (`min-w-[40rem]`) — not cardized |
| Side panel | `max-w-lg` | Full width |
| Auth | Hero + form | Form only; hero `hidden lg:block` |

**Inferred.** Tables remain usable but dense on phones; no dedicated mobile list archetype yet.

---

## 12. Accessibility baseline

| Topic | Observed |
|-------|----------|
| Focus | Auth: amber `focus-visible:ring-2`; workspace fields: `focus:ring-1 ring-primary/40` — **inconsistent** |
| Labels | Most inputs labeled; line qty/cost often `aria-label` only |
| Dialogs | FormSidePanel: `role="dialog"`, `aria-modal`, labelled title |
| Menus | RowActionsMenu: `aria-expanded`, `role="menu"` |
| Alerts | Many `role="alert"` / `role="status"` |
| Contrast | Dark charcoal + muted stone — generally OK; cinnamon on dark for primary CTA OK; muted-foreground on background needs care for small uppercase headers |
| Touch targets | Ghost `h-8` and icon `w-8` are borderline for mobile |
| Color-only status | Stock Low/Zero rely on text (good); success/error rely on color + text |
| Scrollbars | Intentionally hidden (`.scrollbar-none`) — may hide affordance |

---

## 13. Inconsistency inventory (classified)

| Issue | Class | Notes |
|-------|-------|-------|
| Workspace `rounded-sm` vs auth `rounded-lg` / store `rounded-xl` | **B Normalize** | Dual systems OK if intentional (auth brand vs ops sharp) — document the split |
| Primary button `h-9` vs auth `h-11` | **B** | |
| Focus rings amber (auth) vs primary (workspace) | **B** | Pick one focus token |
| Error rose-300 vs rose-400 vs rose-600(+dark:) | **B** | Centralize semantic tokens |
| Status as plain text everywhere | **A Preserve** wording; **C Replace** presentation with StatusBadge later |
| Duplicate local `money()` helpers | **B** | |
| Line editors without visible column headers | **C** | PO/order qty vs cost confusion |
| Flat 12-item nav | **B** | Optional grouping — not novelty restructure |
| Brand → Warehouses | **C** | Should be Overview |
| Overview counts without operational queues | **B Improve** | |
| Setup checklist `rounded-md` card vs “no cards” rule | **B** | Exception OK if documented |
| Font CSS var named geist | **D Remove** naming debt |
| No favicon | **C Introduce** | |
| Light `:root` unused while forced dark | **B** | Decide single theme story for Phase 1 system |
| Inventory status text without emphasis | **B** | |
| No shared EmptyState / Toast / ConfirmDialog | **Introduce** | |
| PageScaffold not historically universal (now widely used) | **A** | Make mandatory for workspace pages |

---

## 14. Strengths (preserve)

1. **Table-first operational density** — matches warehouse work.  
2. **Shared shell style module** — already a design-system seed.  
3. **FormSidePanel** — keeps list context while editing.  
4. **PageScaffold** sticky header — good for long tables.  
5. **RowActionsMenu** — reduces action clutter.  
6. **Explicit store scoping** in sidebar.  
7. **Auth brand moment** (cinnamon + “Every item accounted for”) — emotional anchor.  
8. **Honest lifecycle copy** in docs and some panels (order ≠ stock).  
9. **No shadcn default look** — room to own identity without fighting a kit.  
10. **PRODUCT_SCOPE UI rules** — intentional restraint already written down.

---

## 15. Weaknesses (ranked)

1. **No status visual system** — high cognitive load across modules.  
2. **Nav flatness + weak IA story** — domains blur.  
3. **Overview not operational** — counts ≠ work.  
4. **Brand incomplete** — no logo asset, favicon, or workspace brand expression beyond icon chip.  
5. **Token drift** — auth vs workspace geometry/focus/semantic colors.  
6. **Form line UX** — unlabeled numeric columns.  
7. **Consequence-light destructive actions**.  
8. **Mobile tables only scroll** — workable, not refined.  
9. **Hidden scrollbars** — discoverability.  
10. **Duplicated formatting helpers**.

---

## 16. Deployed app inspection notes

| Surface | Access | Finding |
|---------|--------|---------|
| `/login` | **Observed** live | Title “BKG Stock — Inventory intelligence”; “Welcome back” / “Sign in to continue”; BrandMark present |
| `/` | Redirects to login when unauthenticated | Same auth surface |
| Authenticated workspace | **Not inspected live** | Baseline for workspace UI is **from repository only** |

---

## 17. Keep / Improve / Replace / Introduce

| Keep | Improve | Replace | Introduce |
|------|---------|---------|-----------|
| Dark table-first shell | Nav grouping & labels | Brand→warehouses link | StatusBadge + status tokens |
| `app-shell-styles` constants | Overview as ops inbox | Ad-hoc rose/emerald classes | Shared `formatMoney` / `formatQty` |
| FormSidePanel pattern | Line editor headers | — | ConfirmDialog for stock mutations |
| PageScaffold / PageHeader | Focus token unity | — | Favicon + real brand mark |
| Cinnamon primary | Store context prominence | — | EmptyState primitive |
| Auth hero messaging | Product Hub “at a glance” | — | Optional nav icons (restrained) |

---

*Next artifacts: `BKG_STOCK_DESIGN_SYSTEM.md`, `BKG_STOCK_BRAND_DIRECTION.md`, `UI_UX_ROADMAP.md`.*
