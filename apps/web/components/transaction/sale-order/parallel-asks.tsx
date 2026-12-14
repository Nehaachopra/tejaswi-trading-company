"use client";

import { useState } from "react";

import { AlertPerson, AlertProduct, alertPacks, ChangeAlert } from "~/components/ui/change-alert";

import type { Clash, ClashAnswer } from "./parallel";
import { useSaleOrder } from "./state";

// what one person did to an item: added it, took it off, or its quantity before and after
function useRowOf() {
  const { t } = useSaleOrder();
  return (was: number | null, now: number | null) => ({
    label: t(was === null ? "parallel.addedItem" : now === null ? "parallel.removedItem" : "parallel.updatedQuantity"),
    was: was === null ? null : alertPacks(was),
    now: alertPacks(now ?? 0),
  });
}

// Edit's Save when another edit of the order was saved meanwhile: first everything they changed that wasn't touched
// here, in one alert (Accept takes it all, Reject keeps those items as they are on this form); then each item both changed, one at a time
export function ParallelAsks() {
  const { t, askingEdit, answerChanges, answerClash } = useSaleOrder();
  const rowOf = useRowOf();
  if (!askingEdit) return null;
  const { clash, who, changes } = askingEdit;
  if (clash) return <ClashAsk key={clash.key} clash={clash} who={who} onAnswer={answerClash} />;
  return (
    <ChangeAlert
      key="changes"
      heading={t("parallel.changedTitle")}
      question={t("parallel.keepAsk", { name: who })}
      yes={{ label: t("parallel.accept"), onClick: () => answerChanges(true) }}
      no={{ label: t("parallel.reject"), onClick: () => answerChanges(false) }}
    >
      <AlertPerson who={who}>
        {changes.map((c) => (
          <AlertProduct key={c.key} names={c.names} rows={[rowOf(c.was, c.now)]} />
        ))}
      </AlertPerson>
    </ChangeAlert>
  );
}

// an item both changed: a checkbox and who for each person, then the item with what they did to it. One is ticked
// (ticking it unticks the other; neither is to start with), then Continue
function ClashAsk({ clash, who, onAnswer }: { clash: Clash; who: string; onAnswer: (answer: ClashAnswer) => void }) {
  const { t } = useSaleOrder();
  const rowOf = useRowOf();
  const [picked, setPicked] = useState<ClashAnswer | null>(null);
  // Continue tapped with neither ticked
  const [tried, setTried] = useState(false);
  const missing = tried && picked === null;
  const choices: { key: ClashAnswer; name: string; now: number | null }[] = [
    { key: "theirs", name: who, now: clash.theirs },
    { key: "yours", name: t("parallel.you"), now: clash.yours },
  ];
  return (
    <ChangeAlert
      heading={t("parallel.ask")}
      yes={{ label: t("parallel.continue"), onClick: () => (picked ? onAnswer(picked) : setTried(true)) }}
      error={missing ? t("parallel.pickOne") : null}
    >
      {choices.map((c) => (
        <AlertPerson
          key={c.key}
          who={c.name}
          checked={picked === c.key}
          onCheck={(on) => setPicked(on ? c.key : null)}
          invalid={missing}
        >
          <AlertProduct names={clash.names} rows={[rowOf(clash.was, c.now)]} />
        </AlertPerson>
      ))}
    </ChangeAlert>
  );
}
