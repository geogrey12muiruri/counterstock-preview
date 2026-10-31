/**
 * Creates Stripe Products + monthly Prices for Standard ($19) and Business ($49).
 * Requires STRIPE_SECRET_KEY in .env. Prints env lines to paste.
 *
 *   pnpm exec tsx scripts/stripe-bootstrap.ts
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import Stripe from "stripe";

function loadDotEnv() {
  const path = resolve(process.cwd(), ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

async function main() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    console.error("Set STRIPE_SECRET_KEY in .env first.");
    process.exit(1);
  }

  const stripe = new Stripe(key);

  async function ensurePlan(name: string, amountUsd: number) {
    const product = await stripe.products.create({
      name: `Counterstock ${name}`,
      description: `${name} plan — Counterstock self-serve`,
      metadata: { bkg_plan: name.toLowerCase() },
    });
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: amountUsd * 100,
      currency: "usd",
      recurring: { interval: "month" },
      metadata: { bkg_plan: name.toLowerCase() },
    });
    return { product, price };
  }

  const standard = await ensurePlan("Standard", 19);
  const business = await ensurePlan("Business", 49);

  console.log("\nAdd these to .env:\n");
  console.log(`STRIPE_PRICE_STANDARD_MONTHLY=${standard.price.id}`);
  console.log(`STRIPE_PRICE_BUSINESS_MONTHLY=${business.price.id}`);
  console.log(`\nProducts: ${standard.product.id}, ${business.product.id}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
