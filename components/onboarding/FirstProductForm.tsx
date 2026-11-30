"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AuthTextField } from "@/components/auth/AuthFields";
import { AUTH_SUBMIT_BUTTON } from "@/components/auth/auth-glass-styles";

type FirstProductFormProps = {
  storeId: string;
};

/**
 * First-product onboarding form — name only.
 *
 * Opening stock moved to `/onboarding/stock` (one job per step).
 * SKU generation happens inside createProduct and stays invisible here.
 */
export function FirstProductForm({ storeId }: FirstProductFormProps) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setNameError("Product name is required.");
      return;
    }

    setPending(true);
    try {
      const res = await fetch(
        `/api/onboarding/products/${encodeURIComponent(storeId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim() }),
        },
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not create your first product.");
        return;
      }
      router.replace("/onboarding/stock");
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
        <Link
          href="/workspace/inventory"
          className="text-white underline-offset-2 hover:underline"
        >
          Go to inventory
        </Link>
      </p>
    </form>
  );
}
