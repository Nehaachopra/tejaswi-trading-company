"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { useReturnEntry } from "./state";

// a cash refund's source stage, on the shared one (as a cash purchase's): To refund as settled in Payment, and where
// it's paid back from, never more than a place holds
export function SourceStage() {
  const { t, tried, payBack, splitTotal, places, refs, setRefs, setSplitText, setBankMode } =
    useReturnEntry();
  const tpf = useTranslations("transactions.payment.form");
  return (
    <SharedStage
      beside
      api={{
        way: "paid",
        amountLabel: t("toRefund"),
        amount: payBack,
        placed: splitTotal,
        modeLabel: tpf("paidBy"),
        modeMissing: tpf("pickMode"),
        amountMissing: t("missing.amount"),
        places,
        refOf: (id, mode) => (refs[id]?.mode === mode ? refs[id]!.text : ""),
        qrItems: [],
        tried,
        noUpi: () => null,
        upiPart: () => null,
        upiBad: false,
        put: (id, { amount, mode, ref }) => {
          setSplitText(id, String(amount));
          setBankMode(id, mode);
          if (mode) setRefs((all) => ({ ...all, [id]: { mode, text: ref } }));
        },
        // its amount and how it was paid go (its reference is asked again with them)
        clear: (id) => {
          setSplitText(id, "");
          setBankMode(id, null);
        },
      }}
    />
  );
}
