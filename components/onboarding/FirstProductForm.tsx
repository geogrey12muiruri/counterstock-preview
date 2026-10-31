"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { AuthTextField } from "@/components/auth/AuthFields";
import { AUTH_SUBMIT_BUTTON } from "@/components/auth/auth-glass-styles";

type FirstProductFormProps = {
  storeId: string;
};

/**
 * First-product onboarding form — 2 fields only.
 *
 * All other product fields (SKU, category, pricing, tracking policy) are
 * hidden with safe defaults. SKU generation happens inside createProduct and
 * is invisible to this experience.
 *
 * Opening stock is optional. Zero / negative quantities are treated as
 * "no stock" — the domain rejects them and we never attempt the mutation.
 *
 * Design: matches the auth forms — AuthTextField (underline-only field),
 * flat AUTH_SUBMIT_BUTTON CTA.
 */
export function FirstProductForm({ storeId }: FirstProductFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [stockText, setStockText] = useState("");
  const [stockQty, setStockQty] = useState<number | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function parseStock(raw: string): number | null {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    if (!/^\d+$/.test(trimmed)) return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n <= 0) return null;
    return n;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setNameError("Product name is required.");
      return;
    }

    setPending(true);
    try {
      const body: { name: string; openingStockQuantity?: number } = {
        name: name.trim(),
      };
      if (stockQty !== null) body.openingStockQuantity = stockQty;

      const res = await fetch(
        `/api/onboarding/products/${encodeURIComponent(storeId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create your first product.");
        return;
      }
      router.replace("/onboarding/ready");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full flex-1 flex-col gap-3" noValidate>
      <AuthTextField
        id="product-name"
        label="Product name"
        labelHidden
        name="product-name"
        autoComplete="off"
        autoFocus
        required
        maxLength={200}
        value={name}
        disabled={pending}
        placeholder="e.g. Premium Coffee Beans 1kg"
        error={nameError}
        onChange={(value) => {
          setName(value);
          setNameError(null);
          setError(null);
        }}
        onBlur={() => {
          if (!name.trim()) setNameError("Product name is required.");
        }}
      />

      <div className="space-y-1.5">
        <label
          htmlFor="opening-stock"
          className={cn(
            "text-xs font-medium text-[#F2F4F5]",
            "text-left",
          )}
        >
          Opening stock{" "}
          <span className="font-normal text-[#6B7F8F]">(optional)</span>
        </label>
        <input
          id="opening-stock"
          name="opening-stock"
          inputMode="numeric"
          disabled={pending}
          value={stockText}
          onChange={(event) => {
            const raw = event.target.value;
            setStockText(raw);
            setStockQty(parseStock(raw));
            setError(null);
          }}
          placeholder="e.g. 50"
          className="w-full border-0 border-b border-[#3a3a3a] bg-transparent px-0 text-[0.9375rem] font-medium text-white caret-white outline-none transition-colors placeholder:font-normal placeholder:text-[#8a8a8a] focus:border-[#6ac8c5] focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        <p className="text-[0.6875rem] leading-4 text-[#6B7F8F]">
          How many do you have on hand right now? Skip this to set it up later.
        </p>
      </div>

      {error ? (
        <p className="text-left text-sm text-[#fb7185]" role="alert">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={pending} className={AUTH_SUBMIT_BUTTON}>
        {pending ? "Creating…" : "Add product & continue"}
        {!pending ? (
          <span aria-hidden className="ml-1">
            →
          </span>
        ) : null}
      </button>
      <p className="text-center text-xs text-[#6B7F8F]">
        Skip for now?{" "}
        <a href="/workspace" className="text-white underline-offset-2 hover:underline">
          Go to workspace
        </a>
      </p>
    </form>
  );
}