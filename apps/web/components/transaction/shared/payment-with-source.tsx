"use client";

import type { ReactNode } from "react";

import { cn } from "~/lib/utils";

import { SECTION_TITLE } from "../../account/party/party-fields";

// a cash Payment stage with its Source beside it (a sale, an edited sale, a sale return): Payment's rows in the left
// half, Source in the right half on a computer (its heading level with Payment's, in the card's heading row: StepCard's
// `sideName`); on a phone Source under Payment, under its own heading. No row here has a mic or an arrow: the empty
// column at their right end goes, the figures up to the edge. `source` null: nothing moves, Payment alone
export function PaymentWithSource({
  idPrefix,
  payment,
  source,
  sourceName,
}: {
  idPrefix: string;
  payment: ReactNode;
  source: ReactNode | null;
  sourceName: string;
}) {
  const titleId = `${idPrefix}-source-title`;
  return (
    <div className="flex flex-col gap-6 sm:grid sm:gap-0">
      <div className="min-w-0 sm:[grid-area:1/1] [&_[data-slot]:empty]:hidden">{payment}</div>
      {source !== null && (
        <section
          aria-labelledby={titleId}
          className="flex min-w-0 flex-col gap-3 sm:ml-[calc(50%+1.5rem)] sm:[grid-area:1/1]"
        >
          {/* (on a wider screen it sits level with Payment's, in the card's heading row) */}
          <h3 id={titleId} className={cn(SECTION_TITLE, "sm:sr-only")}>
            {sourceName}
          </h3>
          {source}
        </section>
      )}
    </div>
  );
}
