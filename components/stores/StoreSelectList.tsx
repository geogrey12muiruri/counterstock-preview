"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type StoreOption = { id: string; name: string; code: string | null };

export function StoreSelectList({ stores }: { stores: StoreOption[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function selectStore(storeId: string) {
    setError(null);
    setPendingId(storeId);
    try {
      const res = await fetch("/api/stores/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Could not select store.");
        return;
      }
      router.replace("/workspace");
      router.refresh();
    } catch {
      setError("Network error. Try again.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-3">
      {stores.map((store) => (
        <button
          key={store.id}
          type="button"
          disabled={pendingId !== null}
          onClick={() => void selectStore(store.id)}
          className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/[0.03] px-4 py-3 text-left transition hover:border-primary/50 hover:bg-white/[0.06] disabled:opacity-70"
        >
          <span>
            <span className="block text-sm font-medium text-foreground">
              {store.name}
            </span>
            {store.code ? (
              <span className="text-xs text-muted-foreground">{store.code}</span>
            ) : null}
          </span>
          <span className="text-xs text-primary">
            {pendingId === store.id ? "Opening…" : "Enter"}
          </span>
        </button>
      ))}
      {error ? (
        <p className="text-sm text-red-400" role="alert">
          {error}
        </p>
      ) : null}
      <p className="pt-2 text-center text-xs text-muted-foreground">
        You can switch stores later from the workspace header.
      </p>
    </div>
  );
}
