"use client";

import type { InventoryImportPhase } from "@/components/inventory/import/useInventoryImportFlow";

const STEPS: Array<[InventoryImportPhase, string]> = [
  ["upload", "1. Upload"],
  ["map", "2. Match columns"],
  ["preview", "3. Preview"],
  ["results", "4. Results"],
];

const ORDER: InventoryImportPhase[] = ["upload", "map", "preview", "results"];

export function ImportPhaseIndicator({
  phase,
}: {
  phase: InventoryImportPhase;
}) {
  const currentIdx = ORDER.indexOf(phase);
  return (
    <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground">
      {STEPS.map(([id, label]) => {
        const stepIdx = ORDER.indexOf(id);
        const done = stepIdx < currentIdx;
        return (
          <li
            key={id}
            className={[
              "rounded-full border px-2.5 py-1",
              phase === id
                ? "border-primary/40 bg-primary/10 font-medium text-foreground"
                : done
                  ? "border-border text-foreground/70"
                  : "border-border",
            ].join(" ")}
          >
            {label}
          </li>
        );
      })}
    </ol>
  );
}
