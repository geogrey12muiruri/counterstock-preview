"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AuthTextField } from "@/components/auth/AuthFields";
import { AUTH_SUBMIT_BUTTON } from "@/components/auth/auth-glass-styles";
import { cn } from "@/lib/utils";

type StockTheBooksFormProps = {
  warehouseId: string;
  warehouseName: string;
  skuId: string;
  skuCode: string;
  productName: string;
};

/**
 * Onboarding “Stock the books” — opening qty for the first product on Main,
 * or skip / import. One job: record opening stock honestly.
 */
export function StockTheBooksForm({
  warehouseId,
  warehouseName,
  skuId,
  skuCode,
  productName,
}: StockTheBooksFormProps) {
  const router = useRouter();
  const [stockText, setStockText] = useState("");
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

  async function submitOpening(quantity: number) {
    const res = await fetch("/api/inventory/opening-stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ warehouseId, skuId, quantity }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Could not record opening stock.");
      return false;
    }
    return true;
  }

  async function skipStock() {
    const res = await fetch("/api/onboarding/stock-skip", { method: "POST" });
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "Could not skip stock setup.");
      return false;
    }
    return true;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const quantity = parseStock(stockText);
    if (quantity === null) {
      setError("Enter a whole number greater than 0.");
      return;
    }
    setPending(true);
    try {
      const ok = await submitOpening(quantity);
      if (!ok) return;
      router.replace("/onboarding/ready");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function onSkip() {
    setError(null);
    setPending(true);
    try {
      const ok = await skipStock();
      if (!ok) return;
      router.replace("/onboarding/ready");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function onImport() {
    setError(null);
    setPending(true);
    try {
      // Mark stock addressed so Ready / re-entry do not loop; import is the path.
      const ok = await skipStock();
      if (!ok) return;
      router.replace("/workspace/inventory?import=1");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="flex w-full flex-1 flex-col gap-3"
      noValidate
    >
      <p className="text-left text-[0.8125rem] leading-5 text-[#93A7B8]">
        <span className="text-[#F2F4F5]">{productName}</span>
        {" · "}
        {skuCode}
        {" · "}
        {warehouseName}
      </p>

      <AuthTextField
        id="opening-stock"
        label="Opening quantity"
        name="opening-stock"
        inputMode="numeric"
        autoFocus
        required
        value={stockText}
        disabled={pending}
        placeholder="e.g. 50"
        error={null}
        onChange={(value) => {
          setStockText(value);
          setError(null);
        }}
      />
      <p className="-mt-1 text-[0.6875rem] leading-4 text-[#6B7F8F]">
        How many do you have on hand right now at this stock area?
      </p>

      {error ? (
        <p className="text-left text-sm text-[#fb7185]" role="alert">
          {error}
        </p>
      ) : null}

      <button type="submit" disabled={pending} className={AUTH_SUBMIT_BUTTON}>
        {pending ? "Saving…" : "Record opening stock"}
        {!pending ? (
          <span aria-hidden className="ml-1">
            →
          </span>
        ) : null}
      </button>

      <div className="flex flex-col gap-2 pt-1 text-center text-xs text-[#6B7F8F]">
        <button
          type="button"
          disabled={pending}
          onClick={() => void onImport()}
          className={cn(
            "text-white underline-offset-2 hover:underline disabled:opacity-60",
          )}
        >
          I&apos;ll import a spreadsheet instead
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => void onSkip()}
          className="underline-offset-2 hover:underline disabled:opacity-60"
        >
          Skip for now
        </button>
      </div>
    </form>
  );
}
