"use client";

import { IndianRupee } from "lucide-react";

import { fieldClass } from "~/components/ui/card-form";
import { MicButton } from "~/components/ui/mic-button";
import { NumberInput } from "~/components/ui/number-input";
import { wordsToNumber } from "~/lib/number-words";
import { cn } from "~/lib/utils";

// a money box: ₹ at its left, grouped the Indian way, and the mic beside it taking an amount said
export function RupeeBox({ value, onChange, bad }: { value: string; onChange: (v: string) => void; bad: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="relative block min-w-0 flex-1">
        <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
        <NumberInput
          value={value}
          onChange={onChange}
          decimals={2}
          maxDigits={13}
          placeholder="0"
          aria-invalid={bad || undefined}
          className={cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/60", fieldClass(bad), "tabular pl-9 text-right")}
        />
      </span>
      <MicButton
        throughPauses
        onText={(said) => {
          const n = wordsToNumber(said);
          if (n !== null && n > 0) onChange(String(n));
        }}
      />
    </span>
  );
}
