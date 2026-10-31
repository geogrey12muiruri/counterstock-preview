import { cn } from "@/lib/utils";

export function PoweredByBkg({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "text-center text-[0.6875rem] tracking-[0.12em] text-white/35",
        className,
      )}
    >
      Powered by{" "}
      <a
        href="https://www.bkgconsultants.com/"
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-white/50 underline-offset-2 transition-colors hover:text-white/80 hover:underline focus-visible:text-white/80 focus-visible:underline focus-visible:outline-none"
      >
        BKG
      </a>
    </p>
  );
}
