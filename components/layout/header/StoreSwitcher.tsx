"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  StoreIcon,
} from "@/components/layout/header/HeaderIcons";
import { HeaderPopover } from "@/components/layout/header/HeaderPopover";
import { cn } from "@/lib/utils";

type StoreOption = { id: string; name: string; code: string | null };

export function StoreSwitcher({
  organizationName,
  currentStore,
  stores,
  canCreateStore,
}: {
  organizationName: string;
  currentStore: StoreOption;
  stores: StoreOption[];
  canCreateStore: boolean;
}) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function switchTo(storeId: string, close: () => void) {
    if (storeId === currentStore.id) {
      close();
      return;
    }
    setPendingId(storeId);
    setError(null);
    try {
      const response = await fetch("/api/stores/current", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId }),
      });
      if (!response.ok) throw new Error("switch failed");
      close();
      router.push("/workspace/overview");
      router.refresh();
    } catch {
      setError("Could not switch store. Try again.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <HeaderPopover
      label="Switch store"
      align="start"
      className="min-w-0"
      triggerClassName="group flex w-full min-w-0 items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 text-left transition hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8CC4EA]/60 aria-expanded:bg-white/[0.07]"
      trigger={() => (
        <>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#0B4A73]/50 text-[#8CC4EA] ring-1 ring-[#2B7AB0]/30">
            <StoreIcon className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] leading-tight text-muted-foreground">
              {organizationName}
            </span>
            <span className="block truncate text-sm font-semibold leading-tight text-foreground">
              {currentStore.name}
            </span>
          </span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground transition group-aria-expanded:rotate-180" />
        </>
      )}
    >
      {(close) => (
        <div>
          <p className="px-4 pb-2 pt-3.5 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Your stores
          </p>
          <ul className="max-h-72 overflow-y-auto px-1.5 pb-1.5">
            {stores.map((store) => {
              const active = store.id === currentStore.id;
              return (
                <li key={store.id}>
                  <button
                    type="button"
                    disabled={pendingId !== null}
                    onClick={() => void switchTo(store.id, close)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05] disabled:opacity-60",
                      active && "bg-white/[0.04]",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">
                        {store.name}
                      </span>
                      {store.code ? (
                        <span className="block truncate font-mono text-[11px] text-muted-foreground">
                          {store.code}
                        </span>
                      ) : null}
                    </span>
                    {pendingId === store.id ? (
                      <span className="text-[11px] text-muted-foreground">
                        Switching…
                      </span>
                    ) : active ? (
                      <CheckIcon className="size-4 text-[#7FC1B5]" />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {error ? (
            <p className="px-4 pb-2 text-xs text-[#F59AAA]" role="alert">
              {error}
            </p>
          ) : null}
          {canCreateStore ? (
            <div className="border-t border-white/[0.06] p-1.5">
              <Link
                href="/stores/new"
                onClick={close}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground transition hover:bg-white/[0.05]"
              >
                <PlusIcon className="size-4 text-muted-foreground" />
                New store
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </HeaderPopover>
  );
}
