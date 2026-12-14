import { Plus } from "lucide-react";

import { cn } from "~/lib/utils";

// the last card after the products, in the shape of one, dashed: adds a product that isn't there yet
export function AddTile({ label, onClick, className }: { label: string; onClick: () => void; className?: string }) {
  return (
    <li className={cn("flex min-w-0", className)}>
      <button
        type="button"
        onClick={onClick}
        aria-haspopup="dialog"
        className="flex h-full min-h-48 w-full flex-col items-center justify-center gap-2 rounded-control border border-dashed border-chestnut/40 p-3.5 text-sm font-semibold transition-colors hover:bg-chestnut/[0.04]"
      >
        <Plus className="size-6" aria-hidden />
        {label}
      </button>
    </li>
  );
}
