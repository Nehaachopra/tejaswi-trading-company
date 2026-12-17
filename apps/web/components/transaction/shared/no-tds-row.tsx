"use client";

import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";

import { figure, Line } from "./payment-stage";

// the TDS row where none applies (a purchase; a sale to someone new): ₹0, with no switch, as a saved customer's TDS row
// reads, so every payment stage has the same rows
export function NoTdsRow({ label }: { label: string }) {
  return (
    <Line
      label={<span className="font-semibold">{label}</span>}
      value={<span className={cn(figure, "font-bold")}>{rupees(0)}</span>}
    />
  );
}
