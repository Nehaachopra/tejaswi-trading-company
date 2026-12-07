import { cn } from "~/lib/utils";

// the amber of something still under way (an order pending, a godown being counted), for the dot and its words
export const PENDING_TONE = "text-[#a15c07]";

// a status dot with a soft ring that breathes (still with reduced motion), in the colour of the words beside it:
// an order pending, a godown being counted
export function GlowDot({ className }: { className?: string }) {
  return <span className={cn("status-glow size-3 shrink-0 rounded-full bg-current", className)} aria-hidden />;
}
