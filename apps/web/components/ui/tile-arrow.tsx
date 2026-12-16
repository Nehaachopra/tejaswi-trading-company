import { ChevronRight } from "lucide-react";

import { cn } from "~/lib/utils";

import { Spinner } from "./icons/spinner";

// a tile's arrow (History's rows, the godown, due and order tiles ...): while the page its link opens is on its way,
// a spinner in its place. The tile is marked `arrow-tile` and its link `tile-link` (it may be the tile itself); see
// globals.css
export function TileArrow({ className }: { className?: string }) {
  return (
    <>
      <ChevronRight className={cn("tile-arrow size-5 shrink-0", className)} aria-hidden />
      <Spinner className={cn("tile-arrow-wait size-5", className)} />
    </>
  );
}
