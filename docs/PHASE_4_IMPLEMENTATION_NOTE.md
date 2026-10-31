# Phase 4 — Implementation note (preflight)

## Observed

- Shell: `app/workspace/layout.tsx` → `AppShell` → `AppSidebar` + main (`APP_MAIN_INNER`).
- Nav: flat `WORKSPACE_NAV` in `lib/navigation/workspace-nav.ts`; `adminOnly` on Settings; `workspaceNavForRole(canManageStore)`.
- Active route: `pathname === href || startsWith(href/)`.
- Sidebar: brand → **`/workspace/warehouses`**; Active store at top; flat horizontal-scroll nav on mobile; desktop `md:w-56` column; footer has user, Switch store (`storeCount > 1` → `/stores/select`), New store (admin), Logout.
- Store resolution: `requireWorkspaceContext` + `bkg_current_store` cookie hint; membership re-checked in `store-access.ts`. No separate “All Stores” workspace mode — admins list all stores on `/stores/select`.
- Page scaffold: `PageScaffold` + `PageHeader` already exist.
- Styles: Phase 3 tokens in `app-shell-styles.ts`.

## Required (design system Phase 4)

- Grouped nav (Overview / Catalogue / Stock / Sales / Purchasing / Administration).
- Brand home → `/workspace/overview`.
- Stronger store context + Switch store entry (existing behavior).
- Desktop sidebar + usable mobile/top chrome with all permitted destinations (Settings for admins).
- Active nested routes; `aria-current`; cinnamon focus ring.
- No domain page redesign; no business-logic changes.

## Delta

1. Evolve `workspace-nav.ts` with group metadata + grouped helper; keep active-route helper.
2. Restructure `AppSidebar` for desktop grouped nav; store block near footer/switch.
3. Add mobile workspace header + expandable grouped nav (stop relying on unusable shrunk horizontal strip alone).
4. Wire shell styles (group labels, focus on nav links, mobile chrome).
5. Point BrandMark to Overview; add nav/shell tests; update roadmap after verification.
6. Leave `PageScaffold` as-is (already adequate).
