"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiQr } from "../shared/upi-qr";
import { useSaleEntry } from "./state";

// a cash sale's source stage, on the shared one: To receive as settled in Payment, and where it came in. By UPI, the QR code of our
// account's UPI ID
export function SourceStage() {
  const {
    t,
    tried,
    received,
    gridTotal,
    gridPlaces,
    refs,
    setRefs,
    setGridText,
    setGridMode,
    qrItems,
    upiIdsOf,
    banks,
  } = useSaleEntry();
  const tf = useTranslations("transactions.receipt.form");
  return (
    <SharedStage
      beside
      api={{
        way: "received",
        amountLabel: t("toReceiveOnly"),
        amount: received,
        placed: gridTotal,
        modeLabel: tf("receivedBy"),
        modeMissing: tf("pickMode"),
        amountMissing: t("missing.received"),
        places: gridPlaces,
        refOf: (id, mode) => (refs[id]?.mode === mode ? refs[id]!.text : ""),
        qrItems,
        tried,
        noUpi: (id) => (upiIdsOf(id).length === 0 ? t("noUpi") : null),
        upiPart: (id, amount) => (
          <UpiQr
            key={id}
            upiIds={upiIdsOf(id)}
            payee={banks.find((b) => b.id === id)?.accountHolderName ?? ""}
            amount={amount}
            idAsRow
            codeCentered
            idLabel={tf("upiId")}
          />
        ),
        upiBad: false,
        put: (id, { amount, mode, ref }) => {
          setGridText(id, String(amount));
          setGridMode(id, mode);
          if (mode) setRefs((all) => ({ ...all, [id]: { mode, text: ref } }));
        },
        // its amount and how it came in go (its reference is asked again with them)
        clear: (id) => {
          setGridText(id, "");
          setGridMode(id, null);
        },
      }}
    />
  );
}
