import Stripe from "stripe";

let client: Stripe | null = null;

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim());
}

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    throw new Error(
      "STRIPE_SECRET_KEY is not set. Add it to .env (see docs/BILLING_PHASE1.md).",
    );
  }
  if (!client) {
    client = new Stripe(key);
  }
  return client;
}

export function stripePriceIdForPlan(
  plan: "standard" | "business",
): string | null {
  const key =
    plan === "standard"
      ? "STRIPE_PRICE_STANDARD_MONTHLY"
      : "STRIPE_PRICE_BUSINESS_MONTHLY";
  const id = process.env[key]?.trim();
  return id || null;
}

export function appBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "http://localhost:3000"
  );
}
