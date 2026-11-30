# CounterStock — Development & Infrastructure Cost Breakdown

**Document type:** Engineering estimate only  
**Audience:** Internal (for commercial packaging by management)  
**Scope:** Development effort + runtime infrastructure for CounterStock to operate  
**Out of scope:** Client sell price, margin, support retainers, training packages, license markup, SMS pass-through, consulting day-rates packaging  

**Currency notes**

| Layer | Currency | How to use |
|-------|----------|------------|
| Development | Person-days (fill local day rate) | `Cost = person-days × agreed engineering day rate` |
| Infrastructure | USD list-price class (vendor) | Confirm live vendor pricing on quote date; convert to local currency separately |

**Application runtime requirements (facts)**

| Requirement | Detail |
|-------------|--------|
| Application | Next.js (Node.js) with server routes / API |
| Database | PostgreSQL 16+ (Prisma migrations; pooled + direct URLs) |
| Auth | JWT session cookies |
| Optional | Email provider, Stripe (billing), OAuth |
| Not required for core | Separate Redis, message queue, or dedicated app server farm beyond one Node app + Postgres |

---

## Part A — Development cost (effort)

Fill **Day rate (local currency)** once; all line totals = days × rate.

| # | Workstream | Description (engineering only) | Est. person-days | Day rate | Line total |
|---|------------|--------------------------------|-----------------:|---------:|-----------:|
| D1 | Platform foundation | Auth, RBAC, org/store tenancy, base app shell | 15–25 | | |
| D2 | Catalogue | Products, categories, barcodes, store config, import/export | 20–35 | | |
| D3 | Inventory | Warehouses, balances, movements, opening stock, adjustments | 20–35 | | |
| D4 | Transfers | Inter-warehouse transfer lifecycle | 8–15 | | |
| D5 | Sales — POS | Till search, checkout, payments, receipts, idempotency | 20–35 | | |
| D6 | Sales — orders | Counter order draft/confirm/fulfil/cancel | 10–18 | | |
| D7 | Purchasing | Suppliers, POs, receiving into stock | 12–20 | | |
| D8 | Overview / ops UI | Dashboard queries, workspace navigation, settings | 8–15 | | |
| D9 | Billing plumbing | Stripe checkout/webhooks/entitlements (if enabled) | 5–12 | | |
| D10 | Setup / onboarding tooling | Guided setup flows (if in scope) | 10–20 | | |
| D11 | QA & hardening | Automated tests, bugfix, go-live hardening | 15–25 | | |
| D12 | Deploy & environments | CI/CD, env config, migrate/deploy scripts, staging | 5–10 | | |
| | **Subtotal (typical full system)** | | **148–265** | | |
| | **Contingency (recommended)** | Scope risk / integration unknowns | **15% of subtotal** | | |
| | **Engineering total** | | | | |

### Effort bands by engagement size

| Engagement | Assumed scope | Indicative engineering days |
|------------|---------------|----------------------------:|
| Single-store core | Catalogue + inventory + POS + basic admin | 80–120 |
| Multi-store standard | Above + transfers + purchasing + team/roles | 140–200 |
| Full current product surface | All modules above including optional billing/setup | 180–265 |

**Not included in Part A:** client training delivery hours, on-site visits, data-entry by non-engineers, ongoing support SLA, feature roadmap beyond agreed SOW.

---

## Part B — Infrastructure cost

Two deployment scenarios. Choose **one** primary hosting model per client.

Shared assumptions for both scenarios:

| Item | Assumption |
|------|------------|
| Environments | Production (+ recommended staging) |
| Database | PostgreSQL with automated backups |
| TLS | HTTPS required |
| Region | Prefer app and DB in same region |
| Traffic class | SME retail ops (not hyperscale public traffic) |

---

### Scenario 1 — Cloud (vendor-managed)

**Pattern:** Managed Next.js host + managed Postgres (matches current recommended stack: e.g. Vercel + Neon).

#### B1.1 Monthly recurring (production)

| # | Component | Purpose | Indicative USD / month | Notes |
|---|-----------|---------|----------------------:|-------|
| C1 | App hosting (Pro-class) | Next.js SSR/API, HTTPS, deploys | 20–40 | Per-seat/team plan; confirm vendor |
| C2 | Managed Postgres (launch) | Primary DB, storage, connections | 0–25 | Free/launch tier often enough early |
| C3 | Managed Postgres (growth) | Higher storage/compute/connections | 25–70 | When free tier limits hit |
| C4 | Object / file storage (if used) | Uploads/exports if added later | 0–15 | Not required for core today |
| C5 | Transactional email | Password reset / notifications | 0–20 | Omit if unused |
| C6 | Payment processor fees | Subscription billing (if Stripe) | % of charge + fixed | Pass-through; not “hosting” |
| C7 | Domain + DNS | Custom hostname | 1–3 | Annual domain ÷ 12 |
| C8 | Error monitoring (optional) | Crash/alerting | 0–26 | Optional |
| C9 | Staging environment | Separate app + DB | 50–100% of prod C1–C3 | Strongly recommended |
| | **Prod monthly band (lean)** | C1+C2+C5+C7 | **~25–90** | |
| | **Prod monthly band (steady)** | C1+C3+C5+C7+C8 | **~50–160** | |
| | **With staging** | Add C9 | **+25–120** | |

#### B1.2 One-time / annual cloud setup

| # | Item | Indicative USD | Notes |
|---|------|---------------:|-------|
| C10 | Cloud project setup | 0–200 (eng. time usually in D12) | Accounts, env vars, migrate |
| C11 | TLS certificates | 0 | Included on managed hosts |
| C12 | Domain registration | 10–20 / year | |
| C13 | Initial DB capacity | 0 | Usually included in plan |

#### B1.3 Cloud cost summary (fill-in)

| Line | Amount |
|------|-------:|
| Engineering (Part A) | |
| Cloud infra — month 1 (incl. setup) | |
| Cloud infra — recurring / month | |
| Staging / month (if yes) | |

---

### Scenario 2 — Client server (client-hosted / on-premises or client VPS)

**Pattern:** Client provides (or rents) a server; CounterStock runs as Node.js app + PostgreSQL (+ reverse proxy).

#### B2.1 Server sizing (minimum for smooth operation)

| Resource | Minimum | Recommended |
|----------|---------|-------------|
| vCPU | 2 | 4 |
| RAM | 4 GB | 8 GB |
| Disk | 40 GB SSD | 80–160 GB SSD |
| OS | Linux (Ubuntu LTS or equivalent) | Same |
| Network | Public HTTPS or VPN + reverse proxy | Same |

#### B2.2 Monthly recurring (client-hosted)

| # | Component | Purpose | Indicative USD / month | Who pays |
|---|-----------|---------|----------------------:|----------|
| S1 | VPS / VM | App + DB host (or split) | 12–40 (min) · 40–80 (recommended) | Client infra budget |
| S2 | Managed VPS backups | Snapshot / backup add-on | 2–15 | Client |
| S3 | Object storage off-box (optional) | Off-server backups | 1–10 | Client |
| S4 | Transactional email | Same as cloud | 0–20 | Client or shared |
| S5 | Domain + DNS | Hostname | 1–3 | Client |
| S6 | Uptime monitor (optional) | External ping | 0–10 | Client |
| | **Monthly band (lean single VM)** | | **~15–55** | |
| | **Monthly band (recommended)** | | **~45–120** | |

If app and DB are split (2 VMs): add roughly **+50–100%** of S1.

#### B2.3 One-time client-server setup (engineering / ops)

| # | Item | Est. person-days | Day rate | Line total |
|---|------|-----------------:|---------:|-----------:|
| S10 | Server provisioning & hardening | 1–2 | | |
| S11 | Postgres install, users, backups | 1–2 | | |
| S12 | App deploy (Node, process manager, reverse proxy, TLS) | 1–3 | | |
| S13 | Migrations, env, smoke test | 0.5–1 | | |
| S14 | Staging server (optional duplicate) | 1–2 | | |
| | **Client-host deploy effort** | **4.5–10** | | |

#### B2.4 Client-server cost summary (fill-in)

| Line | Amount |
|------|-------:|
| Engineering product build (Part A) | |
| Client-host deploy effort (S10–S14) | |
| Client infra — recurring / month (S1–S6) | |
| Staging server / month (if yes) | |

**Client responsibility (not priced here):** OS licenses if any, physical hardware purchase, on-site power/network, client IT staff time, firewall policy, corporate VPN.

---

## Part C — Side-by-side comparison (infra only)

| Cost element | Scenario 1 — Cloud | Scenario 2 — Client server |
|--------------|--------------------|----------------------------|
| App runtime | Managed Node/Next host | Client VM + process manager |
| Database | Managed Postgres | Postgres on client VM (or client-managed DB) |
| TLS / HTTPS | Usually included | Reverse proxy + cert (Let's Encrypt or client cert) |
| Backups | Vendor backups + PITR options | Must configure explicitly (S2/S3) |
| Scaling | Vendor plans | Resize VM / add VM |
| Ops burden | Lower on client IT | Higher on client IT / us (if contracted) |
| Typical recurring (lean) | ~USD 25–90 / mo | ~USD 15–55 / mo |
| Typical recurring (comfortable) | ~USD 50–160 / mo + staging | ~USD 45–120 / mo + staging |
| Deploy engineering | Mostly D12 | D12 + S10–S14 |

---

## Part D — What this document does **not** price

| Excluded | Owner |
|----------|--------|
| Client quote packages / sell price | Commercial / management |
| Support retainer / SLA markup | Commercial / management |
| Training workshops, change management | Delivery / commercial |
| SMS / WhatsApp message fees | Pass-through + commercial |
| Accounting integration projects | Separate SOW |
| Hardware (scanners, printers, cash drawers) | Client procurement |

---

## Part E — Engineer response template (copy when asked for pricing)

> Engineering can provide:  
> 1) **Development effort** in person-days by workstream (Part A).  
> 2) **Infrastructure cost bands** for **Cloud** vs **Client-hosted** (Part B).  
>  
> Engineering does **not** set client sell price, margin, or support retainers.  
> Please apply the agreed day rate to Part A and select Scenario 1 or 2 for Part B.

---

## Revision

| Date | Note |
|------|------|
| 2026-11-06 | Initial engineering-only breakdown (cloud vs client server). Vendor USD bands indicative; confirm on quote date. |
