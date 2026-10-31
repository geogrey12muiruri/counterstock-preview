# BKG Stock — Commercial pricing model

Draft for **Gregory / BKG Consulting Africa**.  
Product sell-price inside the app (`StoreSkuSellPrice`) is separate — see [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).

This document answers: **how we charge for BKG Stock**.

---

## 1. Two go-to-market motions

| Motion | Who buys | How we charge | Where it shows |
|--------|----------|---------------|----------------|
| **Self-serve SaaS** | Small ops / trial accounts | Monthly subscription | Marketing `#pricing`, `/register` |
| **Managed deployment** | Multi-shop clients (e.g. 8 locations) | One-time packages + monthly hosting/support | Client proposals, quotes |

Same product. Different packaging. Do not mix “$9/mo SaaS” language into an 8-shop implementation quote.

---

## 2. What we meter (commercial levers)

Keep metering simple until billing is automated.

| Lever | Free | Paid SaaS | Managed |
|-------|:----:|:---------:|:-------:|
| Stores (business units) | 1 | Unlimited* | Scoped in SOW (e.g. 8) |
| Warehouses / locations | Unlimited in store | Unlimited | Per SOW |
| Catalogue / SKUs / inventory | ✓ | ✓ | ✓ |
| Transfers, movements, sales, purchasing | Limited** | ✓ | ✓ |
| Team seats (operators) | 2 | Unlimited* | Per SOW |
| Managed hosting + SLA | — | Platform shared | Named retainer |
| Custom build (alerts, returns, finance bridge) | — | Roadmap | Packages B / C |

\* Soft commercial limit until Stripe entitlements exist — enforce in sales/SOW, not code, for v1 of this model.  
\*\* Free = single-store ops; multi-store features are Standard+.

**Not metered in v1 commercial model:** API calls, SKU count, order volume, storage.

---

## 3. Self-serve SaaS (marketing site)

**Currency on site:** USD (easy international).  
**Local quotes:** offer KES at ~130 KES/USD or current bank mid-rate; state “excl. VAT”.

| Plan | Price | Included | Position |
|------|------:|----------|----------|
| **Free** | $0 | 1 store · catalogue & SKUs · opening stock & balances · browser access · 2 seats | Prove the workflow |
| **Standard** | **$19 / mo** | Multi-location inventory · transfers · stock ledger · purchasing · sales orders · store sell prices | Default paid plan |
| **Business** | **$49 / mo** | Everything in Standard · role-based team access · store switching · operational dashboards · priority onboarding · early features | Growing teams |

**Annual:** 2 months free (×10) — Standard **$190/yr**, Business **$490/yr**.

**Why these numbers (not $9 / $12):** multi-location inventory with orders + purchasing is underpriced at <$15/mo; $19 / $49 matches East-Africa-friendly SaaS while staying honest vs feature depth. Adjust after first 5 paying accounts.

**Billing (Phase 1):** Stripe Checkout + Customer Portal + webhook. See [`BILLING_PHASE1.md`](./BILLING_PHASE1.md). Until Stripe keys are set, entitlements still enforce Free limits from `User.plan`.

---

## 4. Managed multi-shop delivery (consulting)

Used for client RFPs like the 8-shop brief. Currency: **KES**. Prices **exclude VAT**. Quote valid **30 days**.

### 4.1 Packages

| Code | Package | One-time (KES) | Monthly (KES) | Scope |
|------|---------|---------------:|--------------:|-------|
| **A1** | Foundation | **350,000** | — | Up to **8** shops · opening stock import · roles · transfers · mobile-ready owner view · training · go-live **hypercare 2–4 wks** |
| **B1** | Retail visibility *(add to A)* | **150,000** | — | Stock & sale alerts · D/W/M sales ledgers · fast/slow reports · customer auto-update on sale |
| **B2** | Alerts channel | — | **8,000** + SMS/WhatsApp pass-through | Optional messaging channel margin |
| **C1** | Returns & finance bridge *(add to A)* | **180,000** | — | Returns/exchanges · accountant export pack |
| **C2** | Accounting sync | — | **15,000** | Optional QuickBooks / Xero / local sync |
| **H** | Managed hosting | — | **15,000** | Backups · uptime monitoring · shared cloud |
| **S** | Support retainer *(after hypercare)* | — | **30,000** | Bug fixes · config help · updates · ticket SLA |

### 4.2 Add-ons

| Code | Item | Amount (KES) |
|------|------|-------------:|
| **O1** | POS / barcode till mode | **200,000** one-time (or phased) |
| **O2** | WhatsApp / SMS alert pack (setup) | **40,000** |
| **O3** | Custom domain + branding | **25,000** |
| **O4** | Extra shop beyond 8 | **18,000** one-time (+ review H) |

### 4.3 Bundle examples (indicative)

| Bundle | One-time | Monthly (go-live) | Monthly (post-hypercare) |
|--------|----------:|------------------:|-------------------------:|
| A only | 350,000 | H 15,000 | H 15,000 + S 30,000 |
| A + B | 500,000 | H 15,000 (+ B2 if SMS) | H + S (+ B2) |
| A + B + C | 680,000 | H 15,000 (+ B2/C2) | H + S (+ add-ons) |

USD guide (÷130, round): A1 ≈ **$2,700** · A+B ≈ **$3,850** · A+B+C ≈ **$5,230** · H ≈ **$115/mo** · S ≈ **$230/mo**.

### 4.4 Discount guardrails

| Situation | Max discount |
|-----------|-------------|
| Multi-year hosting prepay (12 mo) | 10% on H only |
| A+B+C signed together | 5% on one-time sum |
| NGO / education | Case-by-case, Gregory approval |
| Below floor (A1 &lt; 280k or S &lt; 20k) | Not allowed without director sign-off |

---

## 5. Cost floor (internal — do not publish)

Rough monthly cost to serve one managed client (shared Neon + Vercel + support time):

| Item | Rough KES / mo |
|------|---------------:|
| Hosting / DB / observability | 3,000 – 8,000 |
| Support load (hours × rate) | 12,000 – 25,000 |
| Messaging (if used) | Pass-through |

**H + S** should stay above ~**KES 35,000/mo** combined so support is funded. SaaS Standard at $19 needs volume; treat early SaaS as acquisition, not margin.

---

## 6. Mapping product → plan (honesty check)

| Capability (today) | Free | Standard | Business | Managed A |
|--------------------|:----:|:--------:|:--------:|:---------:|
| Catalogue / Product Hub / store sell price | ✓ | ✓ | ✓ | ✓ |
| Inventory · warehouses · transfers | 1 store | ✓ | ✓ | ✓ |
| Sales orders · customers | ✓ | ✓ | ✓ | ✓ |
| Purchasing · suppliers | ✓ | ✓ | ✓ | ✓ |
| Team RBAC · multi-store switch | — | Soft | ✓ | ✓ |
| Custom alerts / DWM ledgers / returns module | Roadmap | Roadmap | Priority | B / C build |

Until entitlement code exists, **marketing plans are commercial promises**; enforce with onboarding + SOW. Track entitlement implementation as a later billing epic — do not block quoting.

---

## 7. Decision log

| Decision | Choice |
|----------|--------|
| Primary consulting currency | KES |
| Primary marketing SaaS currency | USD |
| SaaS list prices | Free / **$19** / **$49** |
| Managed backbone | Packages **A / B / C** + **H** + **S** |
| In-app SKU pricing | Unrelated domain (`StoreSkuSellPrice`) |
| Entitlement enforcement in code | Deferred |

---

## 8. Next commercial actions

1. Gregory confirms or edits numbers in §3–§4 (especially A1 and S).  
2. Mirror filled codes into client brief + multi-shop proposal.  
3. Update marketing pricing section to Free / $19 / $49.  
4. After first paid SaaS customer: wire Stripe + soft store/seat limits.

*Owner: Gregory — BKG Consulting Africa. Product reference: `PRODUCT_SCOPE.md`.*
