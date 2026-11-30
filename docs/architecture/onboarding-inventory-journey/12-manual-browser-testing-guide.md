# 12 — Manual Browser Testing Guide  
## Onboarding & Initial Inventory Journey

| Field | Value |
|---|---|
| **Audience** | Product Owner |
| **App** | Local CounterStock (already running) |
| **Inspected commit** | `main` @ `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| **Nature** | Guide only — do **not** treat any row as PASS until you execute it |
| **Final status** | `MANUAL BROWSER TESTING GUIDE READY FOR PRODUCT OWNER EXECUTION` |

Use a private/incognito window per new tenant where practical. Prefer labelled QA data (`QA Onboarding Store`, `QA Opening Product`, etc.). Do not use real customer data. Do not run SQL, migrations, or edit shared/production databases.

---

## How to use this guide

1. Work section by section (A → F).  
2. Fill the **Results checklist** (§G) as you go (`NOT TESTED` / `PASS` / `FAIL` / `BLOCKED` / `NOT AVAILABLE THROUGH UI`).  
3. For each FAIL, copy the **Evidence template** (§H).  
4. Capture screenshots of Ready headings, setup guide stock step, and Import outcomes when relevant.

### Milestone reminders (accepted rules)

| Milestone | Meaning | Browser signal |
|---|---|---|
| **A — Workspace access** | Store + ≥1 active product enabled for the store | You can use `/workspace/*`; post-login is not blocked by missing stock |
| **B — Inventory ready** | Active **Main** warehouse + enabled active product + qualifying **OPENING_STOCK** on that Main (direct **or** `COMPLETED` import with posted opening row) | Ready heading **Inventory is ready**; setup guide step **Tell us how many you have** marked done |

**Skip cookie never establishes Milestone B.** Import CTA from Stock the books also sets the skip cookie so you leave the interstitial — readiness still needs a real opening.

---

## Preconditions (every new-tenant path)

### Register & verify

| Step | Action |
|---|---|
| 1 | Open `/register` |
| 2 | Step 1: enter **Your name**, **Business name**, **Email** → **Continue** |
| 3 | Step 2: password + confirm → **Create account** |
| 4 | You should land on **Verify your email** (`/verify-email/pending`) |
| 5 | Complete email verification using the link from your local mail path (or the mechanism your local env already uses) |
| 6 | Sign in at `/login` if needed |

**Failure indicators:** signup stuck without verification; login rejected while still pending.

After verification, incomplete onboarding typically routes to `/onboarding/welcome` (or `/onboarding/location` / `/onboarding/product` depending on state).

### Suggested QA labels

| Entity | Suggested value |
|---|---|
| Location name | `QA Onboarding Store` |
| Location code (optional) | `QA-01` |
| First product | `QA Opening Product` |
| Extra product (import/receipt) | `QA Receipt Product` |
| Extra warehouse | `QA Secondary Warehouse` |

---

## A. Workspace access and onboarding

### A1 — New tenant through product (Milestone A, no stock yet)

| | |
|---|---|
| **Purpose** | Milestone A completes at location + enabled product; stock is **not** required for workspace access. |
| **Starting conditions** | Fresh verified account; no store yet. |
| **Browser navigation** | `/onboarding/welcome` → follow flow. |

**Actions**

1. On **Welcome to …** click **Start with your first location**.  
2. On **Create your first location** enter Location name `QA Onboarding Store` (optional Code `QA-01`) → **Create location & continue**.  
3. Confirm you land on **Add your first product**.  
4. Enter Product name `QA Opening Product` → **Add product & continue**.  
5. Confirm you land on **Stock the books** (`/onboarding/stock`), showing product name · SKU · warehouse name (auto Main is created as **Main warehouse**).

**Expected**

- Stock interstitial appears (product milestone done).  
- You are **not** forced to record stock before the interstitial.  
- Workspace is reachable after skip (A2) without openings.

**Failure indicators**

- Sent to workspace **before** product exists (unless you deliberately skipped).  
- Cannot open workspace after product exists even after skip.  
- Stock treated as a login gate.

---

### A2 — Skip initial stock; workspace access without inventory ready

| | |
|---|---|
| **Purpose** | Skip allows Ready/workspace; does **not** establish Milestone B. |
| **Starting conditions** | A1 complete; still on **Stock the books**. |

**Actions**

1. Click **Skip for now**.  
2. On Ready, read the heading and Opening stock row.  
3. Click **Open inventory**.  
4. Confirm URL is `/workspace/inventory` (brand home / landing).  
5. Refresh the page; navigate to **Warehouses** then back to **Inventory**.  
6. Look for setup guide card **Get this location ready** / **Finish setting up**. Note whether step **Tell us how many you have** is still incomplete (CTA **Set stock**).

**Expected**

| Check | Expect |
|---|---|
| Ready heading | **Workspace is ready** (not Inventory is ready) |
| Opening stock row | **Skipped** |
| Blurb | Mentions opening stock was skipped; setup guide will remind you |
| Landing | Inventory |
| Setup stock step | **Not** done |

**Failure indicators**

- Heading **Inventory is ready** after skip only.  
- Setup stock step marked done without an opening.  
- Locked out of workspace.

**Cleanup:** none required; keep this tenant for B/C or register a new one.

---

### A3 — Import CTA from Stock the books (skip + leave interstitial)

| | |
|---|---|
| **Purpose** | Spreadsheet path leaves onboarding via skip cookie + Inventory import panel; still not Milestone B until openings post. |
| **Starting conditions** | New tenant through A1, still on Stock the books (or a second QA tenant). |

**Actions**

1. Click **I'll import a spreadsheet instead**.  
2. Confirm redirect to `/workspace/inventory?import=1` with panel **Import stock** open (or openable).  
3. Close panel without importing (**Cancel**).  
4. Open `/onboarding/ready` if reachable, or rely on setup guide: stock should still be incomplete.

**Expected:** Workspace usable; no readiness until a qualifying opening exists.  
**Failure:** Marked inventory-ready with no posted opening.

---

## B. Warehouse and product eligibility

Milestone B only counts openings on an **active Main** for an **active, store-enabled** product.

### B1 — Opening on active Main (happy path) — browser-testable

| | |
|---|---|
| **Purpose** | Qualifying direct opening on Main → Milestone B. |
| **Starting conditions** | Tenant with product enabled; Main active; **no** opening yet (skipped or fresh). |

**Actions**

1. Go to `/workspace/inventory`.  
2. Switch to **Locations** view if needed; enable empty rows if the product/warehouse row is hidden (**Show empty warehouses** / equivalent empty-row control if present).  
3. On the row for `QA Opening Product` × **Main warehouse**, open **Actions** → **Set opening**.  
4. Panel title **Set opening stock** — enter a whole number (e.g. `25`) → **Confirm**.  
5. Re-check setup guide: **Tell us how many you have** should become done.  
6. Optional: visit Ready only if still in onboarding path; otherwise use checklist as Milestone B signal.

**Expected:** Success; on-hand shows quantity; stock setup step done.  
**Failure:** Opening succeeds but stock step stays incomplete (or reverse).

**Distinguish opening vs receipt:** After opening exists, Actions show **Receive** / **Adjust**, not **Set opening**. **Receive** requires opening already set; panel copy says opening must already exist.

---

### B2 — Opening only on a non-Main warehouse — browser-testable with care

| | |
|---|---|
| **Purpose** | Opening on Satellite (or other non-Main) must **not** satisfy Milestone B while Main has none. |
| **Starting conditions** | Product enabled; Main active with **no** opening; permission to add warehouses. |

**Actions**

1. `/workspace/warehouses` → **Add warehouse**.  
2. Name `QA Secondary Warehouse`, Type **Satellite** → **Create warehouse**.  
3. `/workspace/inventory` → Locations → **Set opening** on the **secondary** warehouse row for a QA product (not Main).  
4. Confirm setup stock step remains **incomplete**.  
5. Then **Set opening** on **Main warehouse** for an eligible product and confirm stock step completes.

**Expected:** Secondary-only opening ≠ ready; Main opening → ready.  
**Failure:** Ready after secondary-only opening.

---

### B3 — Inactive Main — partially browser-testable

| | |
|---|---|
| **Purpose** | Openings on inactive Main (or no active Main) do not satisfy Milestone B. |
| **UI prep** | Warehouses → select Main → **Deactivate** (confirm dialog). Deactivation may be **blocked** if open orders/reservations/transfers/POs exist, or if it would leave zero active warehouses (keep `QA Secondary Warehouse` active first). |

**Actions**

1. Ensure a Satellite warehouse is active.  
2. If Main already has an opening from B1, deactivate Main.  
3. Refresh Inventory / setup guide: stock readiness should flip to **incomplete** (no active Main).  
4. Reactivate Main (**Activate** on the warehouse row) and confirm readiness returns if the opening still exists.

**Expected:** No active Main → not inventory-ready.  
**Failure:** Still ready with Main inactive.  
**BLOCKED:** If UI refuses deactivation — record message; mark BLOCKED (controlled fixture would deactivate Main while leaving another warehouse active).

---

### B4 — Missing Main warehouse — limited in UI

| | |
|---|---|
| **Purpose** | No active Main → not ready. |
| **UI reality** | Location creation always adds **Main warehouse**. You cannot delete Main via normal UI; you can only deactivate (subject to guards). |

**Guidance:** Treat as extension of B3. Full “no Main row at all” is **NOT AVAILABLE THROUGH UI** without a controlled test fixture. Do not edit the database yourself.

---

### B5 — Disabled or inactive product — browser-testable

| | |
|---|---|
| **Purpose** | Opening for ineligible product must not count; enabled active product openings do. |
| **Starting conditions** | At least two products, or one product you can disable after opening another. |

**Actions — disable enablement**

1. `/workspace/products` → open `QA Opening Product` (or a second product).  
2. Uncheck **Enabled for store** → save.  
3. Ensure any openings that remain are only for disabled/ineligible products (or create opening only on disabled product via Inventory if still allowed).  
4. Check setup stock step / readiness.

**Actions — lifecycle inactive**

1. Product row Actions → **Deactivate** (active → inactive).  
2. Confirm openings for that product no longer satisfy Milestone B if no other eligible opening exists.

**Expected:** Only active + enabled products’ Main openings qualify.  
**Failure:** Ready while only disabled/inactive product openings exist.

---

## C. Direct opening-stock workflow

### C1 — Onboarding Stock the books

| | |
|---|---|
| **Purpose** | Direct opening via onboarding interstitial → Milestone B. |
| **Starting conditions** | New tenant after first product; on `/onboarding/stock`. |

**Actions**

1. Confirm line shows product · SKU · **Main warehouse** (or renamed Main).  
2. **Opening quantity** — enter `50` (whole number > 0).  
3. Click **Record opening stock**.  
4. Ready page: heading **Inventory is ready**; Opening stock **Done**.  
5. **Open inventory** → confirm on-hand.  
6. Setup guide stock step done.

**Validation to try:** blank / `0` / `1.5` → error **Enter a whole number greater than 0.**

**Failure indicators:** Ready says Workspace is ready after successful record; duplicate opening allowed without G1 error on second attempt.

---

### C2 — Workspace Set opening (same engine)

| | |
|---|---|
| **Purpose** | Same authoritative opening path from Inventory Actions. |
| **Actions** | As B1. Panel: **Set opening stock** → **Confirm**. |
| **Expected** | Same readiness effect as C1. |
| **Opening vs receipt** | **Set opening** only when no opening yet; afterward **Receive** adds stock (receipt), which alone never establishes first opening / Milestone B. |

---

## D. Spreadsheet import workflow

### Template (actual columns)

In **Import stock** panel footer, click **Template** (downloads via `/api/inventory/import`).

Canonical headers (verified):

```text
warehouse,sku,quantity,notes,mode
```

Accepted mode values in cells: `opening` / `open`, `receipt` / `receive` (blank uses **Default mode**).  
Quantity: **positive integer** (decimals rejected at normalize).  
Products must **already exist**; match by **SKU** (copy SKU from Products or Stock the books line).

### D1 — Minimal opening import → readiness

| | |
|---|---|
| **Purpose** | `COMPLETED` batch with posted opening on active Main → Milestone B. |
| **Starting conditions** | Eligible product with known SKU; Main active; **no** opening on that Main×SKU yet. Prefer a tenant that skipped stock. |

**Example CSV** (replace SKU and warehouse name with yours — default Main name is `Main warehouse`):

```csv
warehouse,sku,quantity,notes,mode
Main warehouse,YOUR-SKU-HERE,12,QA opening,opening
```

**Actions**

1. `/workspace/inventory` → **Import stock**.  
2. **Default mode:** Opening stock.  
3. **Stock destination:** leave single Main, or choose Main if multi-warehouse.  
4. Choose file → map columns if prompted (auto-map when headers match).  
5. Phase **3. Preview** — confirm warehouse/sku/qty/mode.  
6. Click **Import**.  
7. **Import outcomes:** note `batchStatus`, `posted` / `failed` / `pending`, per-row **Posted** vs **Business failure** / **Invalid**.  
8. Confirm setup stock step becomes done when status is **COMPLETED** and a Main opening posted.

**Expected:** At least one row **Posted**; batch **COMPLETED** if all rows terminal; inventory ready.  
**Failure:** Ready after PARTIAL-only success, or ready from receipt-only file.

---

### D2 — Receipt-only completed batch → not ready (if no prior opening)

| | |
|---|---|
| **Purpose** | Receipt imports do not establish opening / Milestone B. |

**Example** (SKU that has **no** opening yet will typically **fail** with opening-required business error; use that to confirm receipt ≠ opening):

```csv
warehouse,sku,quantity,notes,mode
Main warehouse,YOUR-SKU-HERE,5,QA receipt attempt,receipt
```

Or set **Default mode** to **Receipt** and omit mode column.

**Expected:** No Milestone B from receipt-only outcomes. If opening was already set another way, receipt may post but readiness was already from the opening.  
**Failure:** Receipt-only path marks inventory ready with no OPENING_STOCK.

---

### D3 — Completed batch with terminal failed rows

| | |
|---|---|
| **Purpose** | `COMPLETED` may include `FAILED_BUSINESS` / `INVALID` rows; UI must show failures; readiness only if a **posted opening** on Main exists. |

**Actions**

1. Import a file with one valid opening row and one bad SKU (or duplicate opening for G1).  
2. On **Import outcomes**, confirm failed rows show **Business failure** or **Invalid**, not Posted.  
3. If batch status is **COMPLETED** and the good opening posted on Main → readiness OK.  
4. If **only** failures posted nothing → not ready.

**Expected:** Failures visible; not described as successfully imported.  
**Failure:** UI claims full success while failed > 0; or ready with zero posted openings.

---

### D4 — Partial / staged / processing / expired — limited in UI

| Status | Browser-testable? |
|---|---|
| **PARTIAL** | Possible if some rows post and some remain **retryable** (`pending` > 0). Primary button becomes **Resume failed rows**. Until COMPLETED, Milestone B must **not** rely on that import alone. |
| **STAGED / PROCESSING** | Transient; hard to freeze in UI. Treat deep verification as **backend / automated**. |
| **EXPIRED** | 30-day unfinished retention — **NOT AVAILABLE THROUGH UI** in a normal session. |

**Mark** deep expiry/staged cases **NOT AVAILABLE THROUGH UI** unless your local env already has a fixture batch.

---

## E. G23 import reliability and recovery

### E1 — What you can test in the browser

| | |
|---|---|
| **Purpose** | Same submission does not duplicate posted stock; per-row outcomes; resume only for retryable rows. |

**Actions**

1. Complete D1 (or a multi-row file). Note summary like `Import completed: N posted, M failed, P pending`.  
2. Without closing the panel, if **Resume failed rows** appears (`pending` > 0), click it — posted count should not increase for already **Posted** rows.  
3. Close the panel (**Done** / **Cancel**).  
4. Re-open **Import stock** and try to re-upload the **same** file / flow: expect either a new submission or conflict/warning behaviour — **do not** expect a batch picker listing old batches.

**Expected**

- Posted rows stay posted; no double opening (G1 → **Business failure** / `OPENING_ALREADY_SET` style message on retry of same opening).  
- **Resume failed rows** only when `pending` > 0 (retryable). Terminal **Business failure** / **Invalid** are **not** resumed in-panel (need a corrected new file/batch).

**Failure:** Duplicate on-hand from re-import of already-posted openings; Resume offered for terminal business failures as if retryable.

### E2 — In-session recovery limitation (accepted)

| | |
|---|---|
| **Purpose** | Document current UX limit. |

**Actions**

1. Start an import that leaves `pending` > 0.  
2. Close the panel or refresh the browser.  
3. Re-open **Import stock**.

**Expected:** No durable “pick previous batch” UI. In-session resume via **Resume failed rows** works only while that panel session still holds the report. After close/refresh, recovery of that batch is **not** available in UI (known limitation).

**Mark:** Cross-session batch picker = **NOT AVAILABLE THROUGH UI**.

### E3 — Backend-only (do not attempt in this guide)

Concurrent duplicate commits, fingerprint conflict matrix, payload expiry purge, DB row locks — covered by automated/PG tests, not this browser guide.

---

## F. Ready page and workspace

### F1 — Milestone A vs B on Ready

| Scenario | Ready heading | Opening stock row |
|---|---|---|
| Skipped, no opening | **Workspace is ready** | **Skipped** |
| Opening recorded (direct or qualifying COMPLETED import) | **Inventory is ready** | **Done** |

**Actions**

1. Compare skip tenant vs stocked tenant (two accounts or sequential flow).  
2. From Ready, **Open inventory** → `/workspace/inventory`.  
3. Navigate **Products** / **Warehouses** / brand home; refresh.  
4. Confirm setup guide stock step matches Ready (done only when truly inventory-ready).

**Failure:** Skip shown as Done; Inventory is ready without Main opening; landing on Warehouses as default home.

### F2 — Later links

Ready footer: **set a sell price** → `/workspace/products`; **invite a teammate** → `/workspace/team`. Optional smoke click only.

---

## G. Results checklist

Fill during execution. Initial status for every row: leave as **NOT TESTED** until you run it.

| ID | Scenario | Status | Notes |
|---|---|---|---|
| A1 | New tenant → product → Stock the books | NOT TESTED | |
| A2 | Skip → Workspace ready; stock incomplete | NOT TESTED | |
| A3 | Import CTA from Stock the books | NOT TESTED | |
| B1 | Opening on active Main → ready | NOT TESTED | |
| B2 | Opening on secondary only → not ready | NOT TESTED | |
| B3 | Inactive Main → not ready | NOT TESTED | |
| B4 | Missing Main entirely | NOT TESTED | Often NOT AVAILABLE THROUGH UI |
| B5 | Disabled / inactive product | NOT TESTED | |
| C1 | Stock the books record opening | NOT TESTED | |
| C2 | Inventory Set opening | NOT TESTED | |
| D1 | Opening CSV → COMPLETED → ready | NOT TESTED | |
| D2 | Receipt-only does not establish B | NOT TESTED | |
| D3 | COMPLETED with failed rows + visibility | NOT TESTED | |
| D4 | PARTIAL does not establish B via import | NOT TESTED | |
| E1 | No duplicate posted stock / resume behaviour | NOT TESTED | |
| E2 | No cross-session batch picker | NOT TESTED | |
| F1 | Ready A vs B + landing Inventory | NOT TESTED | |
| F2 | Ready secondary links | NOT TESTED | |

---

## H. Failure evidence template

```text
Test ID:
Route:
Preconditions:
Steps performed:
Expected:
Actual:
Screenshot/reference:
Additional observations:
```

---

## I. Scenarios requiring non-browser fixtures

| Scenario | Why |
|---|---|
| Store with **no** Main warehouse row | UI always creates Main; cannot delete |
| Frozen **STAGED** / **PROCESSING** batch | Transient server states |
| **EXPIRED** unfinished batch | 30-day policy; not practical in a live session |
| Concurrent duplicate commit races | Needs automated/PG tests |
| Historical openings on deactivated Main without UI deactivation rights | Needs controlled fixture |

---

## J. Implementation notes / discrepancies to watch while testing

1. **Import from Stock the books** sets the **skip cookie** then opens Inventory import — Ready may show **Skipped** until openings exist; that is intentional.  
2. **Resume failed rows** applies to **pending/retryable** rows only, not terminal business failures.  
3. **COMPLETED ≠ all rows succeeded** — always read posted/failed counts.  
4. Default Main name is **`Main warehouse`** — CSV warehouse column must match (or rely on Stock destination when warehouse column blank).  
5. Quantity in import and Stock the books: **whole numbers only** in current UI/normalize path.  
6. Brand / `/workspace` landing is **Inventory**, not Warehouses.

---

## K. Completion report (authoring of this guide)

| Item | Value |
|---|---|
| Branch / commit inspected | `main` / `4cb0261966b2560098bbf8909fd1a6dae22c799b` |
| Working tree before | Dirty (~100 paths of prior journey work); preserved |
| Working tree after | Same + this guide file `12-manual-browser-testing-guide.md` |
| Application code changed | **None** |
| Database / migrations / remotes | **None accessed or changed** |
| Docs inspected | `08`–`10` journey reports; UX redesign referenced indirectly via routes |
| Source inspected | Onboarding pages/forms; `stock-step` / `inventory-readiness` / `setup-checklist`; Ready page; Inventory import panel + columns/template; Warehouses table; Product enablement/lifecycle; workspace nav; register/verify; post-login path |
| Routes verified | `/register`, `/login`, `/verify-email/pending`, `/onboarding/welcome`, `/onboarding/location`, `/onboarding/product`, `/onboarding/stock`, `/onboarding/ready`, `/workspace`, `/workspace/inventory`, `/workspace/warehouses`, `/workspace/products`, `/workspace/team`, `/api/inventory/import` (template) |
| UI controls verified | Create location & continue; Add product & continue; Opening quantity / Record opening stock; Skip for now; I'll import a spreadsheet instead; Open inventory; Import stock; Template; Default mode; Stock destination; Import / Resume failed rows / Done; Set opening / Receive / Adjust; Add warehouse / Deactivate; Enabled for store; Deactivate product |
| Workflows covered | A–F above |
| Non-browser fixtures | §I |

**Final status:** `MANUAL BROWSER TESTING GUIDE READY FOR PRODUCT OWNER EXECUTION`

Next step: Product Owner executes this guide in the browser and reports observed results. No further implementation phase starts from this document.
