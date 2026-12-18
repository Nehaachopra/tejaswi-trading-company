"use client";

import { Sparkles } from "lucide-react";

import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";

import { fieldRow, input } from "../shared/form-basics";
import { BillAttach } from "./bill-attach";
import { BILL_NUMBER_MAX, billNumberFine, usePurchaseEntry } from "./state";

// the Bill card: the supplier's bill on top (a photo or PDF, optional, can be attached later), then its number (optional:
// goods may come before the bill; capital letters, digits, / and - only, as GST allows), each a row: label left, box
// right. The bill's date is the purchase's, asked on Details as a sale's. On a plain purchase (the Bill stage first), a
// bill attached shows Auto fill under it: Gemini reads it and fills what's empty on the form, why it couldn't under it
export function BillCard() {
  const {
    t,
    billNumber,
    setBillNumber,
    billUrl,
    setBillUrl,
    billBusy,
    setBillBusy,
    tried,
    billFirst,
    autoFill,
    reading,
    readError,
  } = usePurchaseEntry();
  const numberBad = tried && !billNumberFine(billNumber);
  return (
    <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {/* the bill on top, in the left column (the right one empty) */}
      <div className={cn(fieldRow, "sm:col-start-1")}>
        <span>{t("billPhoto")}</span>
        <div className="flex flex-col gap-2">
          <BillAttach value={billUrl} onChange={setBillUrl} onBusy={setBillBusy} />
          {/* Auto fill, once a bill is attached; reading: a spinner in its place */}
          {billFirst && billUrl && !billBusy && (
            <button
              type="button"
              onClick={() => void autoFill()}
              aria-busy={reading}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-4 text-sm font-semibold text-ivory aria-busy:opacity-80 sm:w-auto sm:self-start"
            >
              {reading ? (
                <Spinner className="size-4" />
              ) : (
                <Sparkles className="size-4" aria-hidden />
              )}
              {t(reading ? "autoFill.reading" : "autoFill.button")}
            </button>
          )}
          {readError && !reading && <FieldMessage className="mt-0">{readError}</FieldMessage>}
        </div>
      </div>
      {/* then its number */}
      <label className={cn(fieldRow, "sm:col-start-1")}>
        {/* (optional: goods may come before the bill, given later by editing the purchase) */}
        <span>{t("billNumberOptional")}</span>
        <input
          value={billNumber}
          maxLength={BILL_NUMBER_MAX}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) =>
            setBillNumber(
              e.target.value
                .toUpperCase()
                .replace(/[^A-Z0-9/-]/g, "")
                .slice(0, BILL_NUMBER_MAX),
            )
          }
          aria-invalid={numberBad || undefined}
          className={cn(input(numberBad), "tabular uppercase")}
        />
      </label>
    </div>
  );
}
