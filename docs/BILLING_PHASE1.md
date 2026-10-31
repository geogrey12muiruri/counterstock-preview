# Billing Phase 1 — self-serve plans in the product

Marketing Free / Standard / Business were **UI-only**. This phase wires them into
the app so plan limits are real, and Stripe Checkout can upgrade accounts.

## What is integrated

| Piece | Status |
|-------|--------|
| `User.plan` (`free` \| `standard` \| `business`) | ✓ |
| Entitlements: Free = **1 store**, **2 seats/store** | ✓ enforced on create store / add member |
| Stripe Checkout + Customer Portal + webhook | ✓ code ready (needs keys) |
| Workspace **Billing** page | ✓ `/workspace/billing` |
| Marketing Select → login → billing | ✓ |

SKU sell prices (`StoreSkuSellPrice`) are unrelated — see [`PRICING_PHASE1.md`](./PRICING_PHASE1.md).

## Entitlements

| Plan | Stores (`createdById`) | Seats per store |
|------|------------------------:|----------------:|
| Free | 1 | 2 |
| Standard | unlimited | unlimited |
| Business | unlimited | unlimited |

Past-due / canceled subscriptions fall back to **Free** limits until payment recovers.

## Local setup (Stripe)

1. Create a [Stripe](https://dashboard.stripe.com) account (test mode).
2. Copy secret key into `.env`:

```bash
STRIPE_SECRET_KEY=sk_test_…
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_…   # optional for now
```

3. Create **two Products** (one per plan — do not put both tiers on one Product):
   - Product “BKG Stock Standard” → recurring Price **$19 / month** → copy Price id
   - Product “BKG Stock Business” → recurring Price **$49 / month** → copy Price id

   Or run:

```bash
pnpm exec tsx scripts/stripe-bootstrap.ts
```

4. Add price ids:

```bash
STRIPE_PRICE_STANDARD_MONTHLY=price_…
STRIPE_PRICE_BUSINESS_MONTHLY=price_…
```

5. Forward webhooks locally (Stripe CLI):

```bash
# install: https://docs.stripe.com/stripe-cli
stripe login
stripe listen --forward-to localhost:3000/api/billing/webhook
```

Copy the webhook signing secret:

```bash
STRIPE_WEBHOOK_SECRET=whsec_…
```

6. In Stripe Dashboard → Settings → Billing → Customer portal: enable
   cancel / plan changes as you prefer.

7. Restart `pnpm dev`. Open **Administration → Billing**, upgrade with test card
   `4242 4242 4242 4242`.

Without Stripe keys, entitlements still work from `User.plan` (edit in Prisma
Studio or seed). Checkout returns 503 with a clear message.

## Dev accounts

Seed sets `admin@bkg.local` to **Business** so multi-store demos are not blocked.
Public register → **Free** + workspace owner → `/stores/new` (1 store · 2 seats).

## Self-serve Free path

```text
Register → sign in → Create store → /workspace
```

Entitlements live in `lib/billing/plans.ts`; signup policy in `lib/onboarding/self-serve.ts`.

## Tax

If you will charge US/EU customers, enable [Stripe Tax](https://docs.stripe.com/billing/taxes/collect-taxes)
and complete a registration before turning on `automatic_tax` — otherwise Stripe
collects no tax silently.

## Not in Phase 1

- Invite-token operator signup (operators still register as owners or are seeded)
- Soft feature flags beyond store/seat counts
- Annual prices on marketing
- Stripe MCP / live keys in CI
