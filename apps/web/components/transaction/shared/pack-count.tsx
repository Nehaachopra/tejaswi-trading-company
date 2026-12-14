import { Box } from "lucide-react";

import { cn } from "~/lib/utils";

// how many packs, as a product's card in a godown shows it: a box, then the number (as ₹ comes before a price), at the
// left. `label`: what they are, for a screen reader
export function PackCount({ n, label, className }: { n: number; label?: string; className?: string }) {
  return (
    <div
      className={cn(
        "tabular flex w-full min-w-0 flex-1 items-center justify-start gap-2 truncate rounded-lg p-1 font-heading text-xl font-bold",
        className,
      )}
    >
      <Box className="size-3.5 shrink-0" aria-hidden />
      {label && <span className="sr-only">{label}</span>}
      {n.toLocaleString("en-IN")}
    </div>
  );
}
