# BKG Stock — Client Capability Proposal  
### Multi-shop retail / inventory enquiry (8 locations)

| | |
|---|---|
| **Prepared by** | Gregory — **BKG Consulting Africa** |
| **Product** | BKG Stock — Inventory & Warehouse Management |
| **Document** | Commercial capability proposal (client Q&A) |
| **One-pager** | [`CLIENT_PROPOSAL_EXECUTIVE_BRIEF.md`](./CLIENT_PROPOSAL_EXECUTIVE_BRIEF.md) — PDF / print brief + pricing placeholders |
| **Integration & UX** | [`CLIENT_INTEGRATION_AND_UX_STRENGTHS.md`](./CLIENT_INTEGRATION_AND_UX_STRENGTHS.md) · point version: [`CLIENT_INTEGRATION_AND_UX_STRENGTHS_POINTS.md`](./CLIENT_INTEGRATION_AND_UX_STRENGTHS_POINTS.md) (REQ-0229) |
| **Trace** | REQ-0228 |
| **Audience** | Client decision-makers + internal sales |
| **Purpose** | Map the client’s 14 questions to **what BKG Stock does today**, **what we can build**, and **how we deliver & support** |
| **Status** | Draft for internal review → client share |

---

## 1. Executive summary

BKG Stock is a **cloud inventory, multi-location stock, order, invoice, and operations platform**. It is built for store owners who need live stock across locations, role-based access, sales/order ledgers, alerts and forecasts — accessible from a **phone browser or tablet** without installing a separate desktop system.

For an **8-shop** client, the right model is:

- Treat each shop as a **location (warehouse)** in one shared catalog and stock ledger  
- Owners and managers see **all shops** from one login (desktop or mobile web)  
- Stock moves between shops via **inter-location transfers**  
- Sales, invoices, and payments update stock and reports when recorded in the system  

**Honest positioning:** BKG Stock is **not a full traditional ERP** (it does not replace a complete accounting suite with formal balance sheet / P&L / cash-flow statements out of the box). It **is** a strong **inventory + commerce operations core** that we can extend toward retail POS workflows, formal period sales ledgers, returns/exchanges, stronger alerts, and optional accounting export or light finance modules.

| Client need (short) | Today | Proposed for this client |
|---|---|---|
| View all 8 shops on phone | Multi-location stock + responsive web | Shop map + mobile-first owner dashboard + optional PWA |
| Stock levels & alerts | Live levels + low-stock / forecast signals | Configurable per-shop alerts (in-app + email/SMS) |
| Balance sheet / P&L / cash flow | Sales & payment money views, not full GL | Phase 2: period finance packs + accounting export |
| Sale alert + daily ledger | Orders/invoices + notifications | Instant sale feed + D/W/M sales ledgers |
| ERP? | Inventory-centric ops platform | “Ops ERP light” + roadmap modules |
| Returns / exchanges | Cancel / refund / stock restore paths | Dedicated returns & exchange workflow |
| Inter-shop transfer & sales | Transfers + warehouse-picked sales | Shop-scoped transfers + shop sales reports |
| Fast / slow movers | Forecast + top products + AI insights | Explicit velocity / ABC reports |
| Security, transition, support | RBAC, audit, tickets, cloud deploy | Hardened controls + migration + SLA support |

---

## 2. What BKG Stock is today (product baseline)

| Area | Current capability |
|---|---|
| **Catalog** | Products (SKU, price, qty), categories, suppliers, QR, import/export |
| **Multi-location stock** | Warehouses/locations; allocate stock; reserved/committed for open orders |
| **Transfers** | Inter-warehouse (inter-shop) stock transfers with quantity validation |
| **Sales path** | Orders → invoices → payments (incl. partial pay / Stripe); shipping optional |
| **Stock on sale** | Order lines can pick a location; stock reserved then fulfilled on payment/confirm |
| **Dashboards** | Role-based admin / supplier / client portals; KPI cards; business insights charts |
| **Forecast & insights** | Demand forecasting, urgent reorder signals, optional AI business insights |
| **Alerts / notifications** | In-app notification bell; optional email queue; low-stock threshold in insights |
| **Access control** | Login (JWT), roles (admin / supplier / client), API validation, activity/audit trails |
| **Access device** | Responsive web app (phone / tablet / desktop); cloud-hosted |
| **Ops support in product** | Support tickets, API status/docs, monitoring hooks (e.g. Sentry) |

This is the foundation we customise for an 8-shop retail / wholesale client — not a greenfield rewrite.

---

## 3. Answers to the client’s 14 questions

Legend for each answer:

- **Now** — available in current BKG Stock (configure / train)  
- **Gap** — not full retail/accounting expectation yet  
- **We offer** — what we propose to deliver for this engagement  

---

### Q1 — Is the system real-time? Can I view all 8 shops on my phone?

| | |
|---|---|
| **Now** | One system, many **locations (warehouses)**. Stock, orders, and dashboards update when users save sales/transfers (near real-time UI sync after each action — not a delayed end-of-day batch). The UI is **mobile-responsive**: owners can open BKG Stock in a phone browser and view catalog, location stock, orders, and KPIs. |
| **Gap** | Not a native App Store / Play Store app; not a live “cash register stream” unless every sale is entered (or integrated) into BKG Stock. No dedicated “8 shops map” screen yet. |
| **We offer** | (1) Configure **8 shops = 8 locations**. (2) **Owner mobile dashboard**: all shops’ stock, sales today, low-stock flags in one scroll. (3) Optional **installable PWA** (Add to Home Screen) for app-like phone use. (4) Optional later: native wrappers or POS device integration. |

**Client takeaway:** Yes — you can monitor all shops from your phone via the web app once shops are set up as locations; we harden the mobile owner view as part of the project.

---

### Q2 — Does it produce stock levels and alerts, or is confirmation manual?

| | |
|---|---|
| **Now** | **Stock levels are system-produced**, not spreadsheet-manual: allocations per location, available vs reserved/committed, low-stock rules in insights/forecast (e.g. threshold-based), urgent reorder lists. Users still **confirm business actions** (create order, complete transfer, adjust allocation) — that is normal control, not manual stock math. |
| **Gap** | Alerts are not yet a full “SMS the owner the moment Shop 3 hits 5 units” product for every SKU. Thresholds are not fully per-shop configurable in a retail alert centre. |
| **We offer** | **Automatic stock engine** (already) + **Alert pack**: configurable min/max per shop/SKU; in-app + email; optional SMS/WhatsApp; daily low-stock digest. Managers confirm only exceptions (damage, count variance), not every level. |

**Client takeaway:** Levels are automatic; we add proactive alerts so you are not relying on someone remembering to check.

---

### Q3 — Balance sheet, P&L, and cash flow?

| | |
|---|---|
| **Now** | Strong on **operational money**: orders, invoices, amounts paid/partial/due, revenue-style KPIs, business insights. Suitable for sales and receivables visibility. |
| **Gap** | **Not a full accounting GL.** No formal Balance Sheet, Accrual P&L, or Cash Flow Statement as in Sage/QuickBooks/Xero. |
| **We offer** | **Phase A (fast):** Sales, receipts, outstanding, and period summaries exportable to Excel/PDF for your accountant. **Phase B:** Chart-of-accounts light module *or* **two-way / one-way sync** with the client’s preferred accounting package. We do not oversell “full ERP finance on day one.” |

**Client takeaway:** Day-one focus = accurate sales & stock money trail; formal BS/P&L/cash flow via export or Phase B finance integration.

---

### Q4 — Daily sales ledger — do I get an alert immediately when a sale is made?

| | |
|---|---|
| **Now** | Every recorded order/invoice is a ledger entry you can filter by date and export. In-app notifications exist for system events; dashboards show recent activity. |
| **Gap** | Immediate **push/SMS to the owner on every sale** is not the default today. “Daily sales ledger” as a named retail report pack is not yet a one-click productised report. |
| **We offer** | **Sale event alerts** (in-app + email; optional SMS) when an order is confirmed/paid. **Daily sales ledger** (shop + all-shops rollup) auto-generated each evening + on-demand. Optional live “Today’s sales” ticker on the owner phone dashboard. |

**Client takeaway:** Yes for ledger once sales are in the system; we add immediate sale alerts as a deliverable.

---

### Q5 — Is it an ERP?

| | |
|---|---|
| **Now** | BKG Stock is best described as an **inventory- and commerce-centric operations platform** (catalog, multi-location stock, orders, invoices, payments, shipping, users, tickets, analytics). |
| **Gap** | Classic ERP also includes full finance, HR, manufacturing MRP, fixed assets, etc. Those are **out of current core**. |
| **We offer** | Position honestly: **“Retail / wholesale inventory ERP core”** with a clear module roadmap (returns, POS, finance export, CRM). Avoid claiming SAP/Oracle parity; claim **fit for multi-shop stock + sales control**, expandable. |

**Client takeaway:** It is the operational spine for stock and sales; not a claim of total enterprise ERP on day one.

---

### Q6 — How will it handle returns and exchanges of items?

| | |
|---|---|
| **Now** | Order **cancel**, **refund** paths for paid orders, and stock restore/release behaviour on cancellation/settlement flows. Suitable for void/cancel/refund, not a full retail RMA desk. |
| **Gap** | No dedicated **Return / Exchange** document type (reason codes, restock vs write-off, exchange for different SKU, store credit). |
| **We offer** | **Returns & Exchanges module:** link to original sale; choose refund / store credit / exchange; restock to the receiving shop; manager approval optional; updates stock and sales ledger. |

**Client takeaway:** Refund/cancel exists; full returns/exchanges is a planned build for this client.

---

### Q7 — Inter-shop transfers and sales?

| | |
|---|---|
| **Now** | **Inter-location transfers** are already in product (create + complete transfer between warehouses). **Sales** can be tied to stock at a specific location (warehouse pick on order lines). |
| **Gap** | UI/language is “warehouse” not always “shop”; shop-level P&L of transfer cost and shop-only sales packs need packaging for retail managers. |
| **We offer** | Rename/map UI to **Shops**; transfer workflow training + optional approval; **shop sales** and **transfer history** reports; prevent overselling with available-at-shop checks (already in stock validation DNA). |

**Client takeaway:** Transfers and location-aware sales are a current strength; we brand and report them as shops for the client.

---

### Q8 — Daily, weekly, and monthly sales ledgers?

| | |
|---|---|
| **Now** | Date-filtered orders/invoices, CSV/Excel-style exports, dashboard KPIs, business insights over ranges. |
| **Gap** | Not yet a fixed **D / W / M sales ledger pack** (standard retail close reports) with scheduled email. |
| **We offer** | **Period Sales Ledger pack:** Daily close, Weekly summary, Monthly summary — by shop and consolidated; PDF + Excel; optional email to owner/accountant. |

**Client takeaway:** Data is there; we productise the three period ledgers the client asked for.

---

### Q9 — Customer automatic database update?

| | |
|---|---|
| **Now** | Customers (clients) exist as users/parties on orders; registration and order entry create/update buyer linkage. Admin can manage users. |
| **Gap** | Not a full **CRM** that auto-enriches every walk-in POS ticket, loyalty points, or marketing segment without further design. |
| **We offer** | On every sale: **upsert customer** (phone/email/name), attach purchase history, optional consent flags. Optional import of existing customer list at go-live. |

**Client takeaway:** Customer records update with sales; we extend to automatic CRM-style upsert for retail.

---

### Q10 — Fast-moving and slow-moving items?

| | |
|---|---|
| **Now** | Forecasting, urgent reorder, top-products style analytics, AI insights, stock health signals — good directional view of what moves and what sits. |
| **Gap** | Explicit **Fast / Slow / Dead stock** ranking with velocity (units/week) and days-of-cover per shop is not a named report yet. |
| **We offer** | **Velocity report:** Fast movers, Slow movers, Dead stock — by shop and group; suggested transfer from slow shop to fast shop; reorder suggestions. |

**Client takeaway:** Analytics foundation exists; we deliver clear fast/slow reports for buying and transfer decisions.

---

### Q11 — Security and controls?

| | |
|---|---|
| **Now** | Authenticated sessions; **role-based access** (admin / supplier / client); validated APIs; activity/audit visibility; cloud HTTPS deployment patterns; monitoring hooks. Soft-delete and stock rules reduce accidental data loss. |
| **Gap** | Shop-manager vs cashier roles, 2FA, dual-approval for large transfers/refunds, and field-level segregation may need client-specific hardening. |
| **We offer** | **Controls pack:** shop-scoped users; least-privilege roles; optional 2FA; approval for transfers/refunds above threshold; audit export; password/session policy aligned to client IT. |

**Client takeaway:** Solid baseline controls; we tailor shop-level security for multi-branch retail.

---

### Q12 — Backend support?

| | |
|---|---|
| **Now** | Cloud-ready architecture (web app + API + database); in-product support tickets; operational monitoring can be enabled. |
| **Gap** | Commercial **SLA**, named support hours, and managed hosting are a **service wrap**, not automatic with OSS demo use. |
| **We offer** | Managed cloud hosting, backups, uptime monitoring, ticket channel (email + in-app), severity response targets (e.g. P1 within X hours). Optional after-hours emergency contact. |

**Client takeaway:** Backend is ours to run and support under a clear support agreement.

---

### Q13 — Transition period?

| | |
|---|---|
| **Now** | Demo seed / import paths for products; CSV/Excel catalog import patterns. |
| **Gap** | Every client’s legacy (Excel, till software, paper) differs — needs a planned cutover. |
| **We offer** | **Transition plan (typical 4–8 weeks, sized to readiness):**  
  1. Discovery & shop mapping  
  2. Data cleanse + import (products, opening stock per shop, customers)  
  3. Parallel run (old process + BKG Stock) for an agreed period  
  4. Staff training (owner, shop managers, cashiers if POS)  
  5. Go-live weekend + hypercare  

**Client takeaway:** Structured migration — not a cold switch with no safety net.

---

### Q14 — After-installation support?

| | |
|---|---|
| **Now** | In-app tickets; documentation patterns; fix/release pipeline for the product. |
| **Gap** | Client needs a named commercial support tier. |
| **We offer** | **Hypercare (2–4 weeks post go-live)** included in project, then **monthly support retainer**: bug fixes, small config changes, training refreshers, version updates. Change requests outside retainer quoted separately. |

**Client takeaway:** You are not left alone after install; support is packaged and ongoing.

---

## 4. Proposed delivery packages

### Package A — Foundation (go-live for 8 shops)

- 8 shops configured as locations + shared catalog  
- Opening stock load + user roles (owner, shop manager)  
- Transfers + location-aware sales/orders  
- Mobile-friendly owner view of all shops  
- Training + go-live hypercare  

**Addresses:** Q1, Q2 (levels), Q5 (positioning), Q7, Q11 (baseline), Q12–Q14  

### Package B — Retail control & visibility (recommended with A)

- Configurable stock alerts (in-app + email; SMS optional)  
- Immediate sale notifications  
- Daily / Weekly / Monthly sales ledger pack  
- Fast / slow mover velocity reports  
- Customer auto-upsert on sale  

**Addresses:** Q2 (alerts), Q4, Q8, Q9, Q10  

### Package C — Returns & finance bridge

- Returns / exchanges workflow + restock rules  
- Accountant export pack (period sales, receipts, outstanding)  
- Optional Phase B: QuickBooks / Xero / local accounting sync or light P&L  

**Addresses:** Q3, Q6  

### Optional add-ons

| Add-on | Purpose |
|---|---|
| POS / barcode till mode | Counter sales speed for cashiers |
| Native / PWA polish | Stronger phone “app” feel |
| WhatsApp / SMS alerts | Owner alerts without opening the app |
| Shop tablet kiosk mode | Locked-down shop floor UI |
| Custom branding | Client logo, colours, domain |

---

## 5. Suggested timeline (indicative)

| Phase | Duration (indicative) | Outcome |
|---|---|---|
| Discovery & shop mapping | 1–2 weeks | Confirmed processes, roles, data sources |
| Configure + Package A build/config | 2–4 weeks | 8 shops live in staging |
| Package B reports & alerts | 2–3 weeks | Ledgers + alerts + velocity |
| Package C returns / finance bridge | 2–4 weeks | Returns live; accountant exports |
| Parallel run + training | 1–2 weeks | Staff ready |
| Go-live + hypercare | 2–4 weeks | Stabilised production |

*Durations depend on data quality, POS scope, and how many Package C finance integrations are required. A firm quote follows discovery.*

---

## 6. Pricing (BKG Consulting Africa)

> Draft list prices from [`COMMERCIAL_PRICING_MODEL.md`](./COMMERCIAL_PRICING_MODEL.md). Confirm after discovery. Currency: **KES**. Exclude VAT unless stated. Quote valid **30** days. Prepared by **Gregory**.

| Line | Code | Amount (KES) | Notes |
|---|---|---:|---|
| Package A — Foundation (one-time) | A1 | **350,000** | 8 shops, config, training, hypercare |
| Package B — Retail visibility (one-time) | B1 | **150,000** | Alerts, D/W/M ledgers, velocity, customer upsert |
| Package B — SMS/WhatsApp channel (monthly) | B2 | **8,000** + pass-through | Optional; messaging pass-through + margin |
| Package C — Returns & finance bridge (one-time) | C1 | **180,000** | Returns/exchanges + accountant export |
| Package C — Accounting sync (monthly) | C2 | **15,000** | Optional QuickBooks/Xero/local |
| Managed hosting / cloud (monthly) | H | **15,000** | Backups + uptime monitoring |
| Support retainer (monthly, post-hypercare) | S | **30,000** | SLA ticket support |
| Add-on: POS / barcode till | O1 | **200,000** | One-time or phased |
| Add-on: WhatsApp/SMS alert pack | O2 | **40,000** | Setup |
| Add-on: Custom domain + branding | O3 | **25,000** | One-time |
| Add-on: Extra shop (each beyond 8) | O4 | **18,000** | One-time + check hosting |

**Bundle examples:** A only = 350k + H · A+B = 500k + H · A+B+C = 680k + H · then + S after hypercare.

## 7. Commercial next steps (for internal use)

1. Confirm client vertical (retail / wholesale / mixed) and whether sales are **counter POS**, **phone orders**, or **both**.  
2. Confirm whether formal **BS / P&L / cash flow inside BKG Stock** is mandatory Day 1, or **accountant export** is acceptable.  
3. Confirm alert channels (email only vs SMS/WhatsApp).  
4. Schedule a **demo** of multi-location stock, transfer, order→invoice→pay, and mobile dashboard.  
5. Gregory / BKG Consulting Africa issues scoped quotation: Package A / A+B / A+B+C using list prices in §6 (adjust after discovery).  

---

## 8. One-page talk track (for the meeting)

> “BKG Stock already gives you one system for stock across locations, transfers between shops, orders and invoices, and dashboards you can open on your phone. Stock levels are calculated by the system.  
> What we will build for you on top is the retail layer you asked about: shop naming for all eight branches, stronger alerts when stock is low or a sale is made, daily/weekly/monthly sales ledgers, fast and slow movers, proper returns and exchanges, and a clear bridge to your accountant for balance sheet and P&L.  
> It is not pretending to be a 20-year mega-ERP on day one — it is the inventory and sales control system for your shops, with a roadmap and support so you are covered through transition and after go-live.”

---

## 9. Capability matrix (quick reference)

| # | Question | Now | Build for client |
|---|---|---|---|
| 1 | Real-time + 8 shops on phone | Near real-time multi-location + responsive web | Owner mobile dashboard + PWA |
| 2 | Stock levels & alerts | Auto levels + insight thresholds | Per-shop alert centre |
| 3 | BS / P&L / cash flow | Ops money & KPIs | Export + optional finance module/sync |
| 4 | Daily ledger + sale alert | Orders/invoices + notifications | Instant sale alert + daily ledger |
| 5 | ERP? | Inventory/commerce ops core | Honest “ops ERP” + modules |
| 6 | Returns / exchanges | Cancel / refund / stock restore | Full RMA / exchange module |
| 7 | Inter-shop transfer & sales | Transfers + location picks | Shop UX + shop reports |
| 8 | D / W / M sales ledgers | Filters + export + insights | Scheduled period ledger pack |
| 9 | Customer DB auto-update | Users / buyers on orders | Auto CRM upsert on sale |
| 10 | Fast / slow movers | Forecast + top products + AI | Velocity / ABC reports |
| 11 | Security & controls | Auth, RBAC, audit, validation | Shop roles, 2FA, approvals |
| 12 | Backend support | Cloud-ready + tickets | Managed hosting + SLA |
| 13 | Transition | Import patterns | Parallel run + training plan |
| 14 | After-install support | In-app tickets | Hypercare + retainer |

---

*Prepared by Gregory for BKG Consulting Africa. Document owner: delivery / sales. Update after discovery with client name, filled pricing codes, and signed scope. One-pager: `CLIENT_PROPOSAL_EXECUTIVE_BRIEF.md`. Traceability: REQ-0228.*
