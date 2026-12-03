import { CircleAlert, Lightbulb } from "lucide-react";

import { cn } from "~/lib/utils";

// a help line under a field: mustard, after a bulb; `bad` turns it into the field's problem instead (red, after an
// alert), for lines that are a hint until what's typed is wrong. Its size comes from `className` (text-xs or text-sm);
// the icon follows the text size
export function Hint({ bad = false, className, children }: { bad?: boolean; className?: string; children: React.ReactNode }) {
  const Icon = bad ? CircleAlert : Lightbulb;
  return (
    <span className={cn("flex items-start gap-1.5", bad ? "text-danger" : "text-mustard", className)}>
      <Icon className="mt-[0.15em] size-[1.15em] shrink-0" aria-hidden />
      <span>{children}</span>
    </span>
  );
}
