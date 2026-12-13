"use client";

import { FixedBanner } from "../shared/amount-banner";
import { PackBar } from "../shared/pack-bar";
import { SourcesTable } from "./sources-table";
import { useSaleEntry } from "./state";

// a cash sale's source stage, after Payment (only when money comes in): To receive as settled there, how much of it has a
// source so far (Received / Remaining), then the table of where it came in. Half the card wide on a wider screen
export function SourceStage() {
  const { t, received, gridTotal } = useSaleEntry();
  return (
    <div className="flex min-w-0 flex-col gap-2.5 sm:w-[calc(50%-1.5rem)]">
      <FixedBanner noSlot label={t("toReceiveOnly")} amount={received} />
      <PackBar way="money" total={received} added={gridTotal} totalLabel={t("toReceiveOnly")} />
      <SourcesTable />
    </div>
  );
}
