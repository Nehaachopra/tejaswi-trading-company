"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiQr } from "../shared/upi-qr";
import { useReturnEntry } from "./state";

// a cash refund's Source, beside Payment, on the shared one (as a sale return's): To receive as settled in Payment, and
// where the supplier's money comes into (money coming in: no cap at what a place holds). By UPI, the QR code of our
// account's UPI ID
export function SourceStage() {
  const {
    t,
    tried,
    payBack,
    splitTotal,
    places,
    refs,
    setRefs,
    setSplitText,
    setBankMode,
    upiIdsOf,
    qrItems,
    payeeOf,
    putNewUpi,
    newUpiApi,
  } = useReturnEntry();
  const tr = useTranslations("transactions.receipt.form");
  const trm = useTranslations("transactions.receipt.form.missing");
  return (
    <SharedStage
      beside
      api={{
        way: "received",
        amountLabel: t("toReceive"),
        amount: payBack,
        placed: splitTotal,
        modeLabel: tr("receivedBy"),
        modeMissing: tr("pickMode"),
        amountMissing: trm("amountEmpty"),
        places,
        refOf: (id, mode) => (refs[id]?.mode === mode ? refs[id]!.text : ""),
        qrItems,
        tried,
        // by UPI: into one of our UPI IDs, its QR code for the amount; none on the account: typed in the popup
        noUpi: (id) => (upiIdsOf(id).length === 0 ? "" : null),
        newUpi: newUpiApi,
        upiPart: (id, amount) => (
          <UpiQr
            key={id}
            upiIds={upiIdsOf(id)}
            payee={payeeOf(id)}
            amount={amount}
            idAsRow
            oneAppRow
            codeCentered
            idLabel={tr("upiId")}
          />
        ),
        upiBad: false,
        put: (id, { amount, mode, ref, newUpi }) => {
          setSplitText(id, String(amount));
          setBankMode(id, mode);
          putNewUpi(id, mode, newUpi);
          if (mode) setRefs((all) => ({ ...all, [id]: { mode, text: ref } }));
        },
        // its amount and how it came in go (its reference is asked again with them)
        clear: (id) => {
          setSplitText(id, "");
          setBankMode(id, null);
          putNewUpi(id, null, null);
        },
      }}
    />
  );
}
