"use client";

import type { ProductImportPhase } from "@/components/catalogue/product-import/types";

const STEPS: Array<[ProductImportPhase, string]> = [
  ["upload", "1. Upload"],
  ["map", "2. Match columns"],
  ["preview", "3. Preview"],
  ["report", "4. Results"],
];

export function ProductImportPhaseIndicator({
  phase,
}: {
  phase: ProductImportPhase;
}) {
  return (
    <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      {STEPS.map(([id, label]) => (
        <li
          key={id}
          className={[
            "rounded-full border px-2.5 py-1",
            phase === id
              ? "border-primary/40 bg-primary/10 font-medium text-foreground"
              : "border-border",
          ].join(" ")}
        >
          {label}
        </li>
      ))}
    </ol>
  );
}
