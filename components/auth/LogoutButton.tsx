"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FOCUS_RING } from "@/lib/ui/app-shell-styles";
import { cn } from "@/lib/utils";

type LogoutButtonProps = {
  /** Auth + workspace shells are dark; use onLight only on light surfaces. */
  tone?: "onDark" | "onLight";
  className?: string;
};

export function LogoutButton({
  tone = "onLight",
  className,
}: LogoutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onLogout() {
    setPending(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void onLogout()}
      disabled={pending}
      className={cn(
        FOCUS_RING,
        "w-fit rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-60",
        tone === "onDark"
          ? "border border-white/25 bg-white/[0.08] text-white hover:bg-white/[0.14]"
          : "border border-border bg-white text-foreground hover:bg-muted",
        className,
      )}
    >
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}
