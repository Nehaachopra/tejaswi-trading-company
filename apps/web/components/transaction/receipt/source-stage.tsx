"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiQr } from "../shared/upi-qr";
import { useReceiptEntry } from "./state";

// a customer receipt's Source, beside its Amount rows, on the shared one (as a sale's): To receive, and where it came
// in. By UPI, the QR code of our account's UPI ID. An edit: only read, the places as saved
export function SourceStage() {
  const {
    t,
    tried,
    value,
    gridTotal,
    gridPlaces,
    refs,
    setRefs,
    setGridText,
    setGridMode,
    qrItems,
    upiIdsOf,
    banks,
    isAdmin,
    setOurUpis,
    setOurUpiApps,
    editing,
  } = useReceiptEntry();
  const ts = useTranslations("transactions.sale");
  return (
    <SharedStage
      beside
      api={{
        way: "received",
        amountLabel: ts("toReceiveOnly"),
        amount: value,
        placed: gridTotal,
        modeLabel: t("receivedBy"),
        modeMissing: t("pickMode"),
        amountMissing: ts("missing.received"),
        places: gridPlaces,
        refOf: (id, mode) => (refs[id]?.mode === mode ? refs[id]!.text : ""),
        qrItems,
        tried,
        locked: editing,
        // no UPI ID on the account: the admin types one in the popup; staff are told to ask
        noUpi: (id) => (upiIdsOf(id).length > 0 ? null : isAdmin ? "" : t("noUpiStaff")),
        newUpi: {
          can: isAdmin,
          taken: (accountId, upiId) => (banks ?? []).some((b) => b.id !== accountId && b.upiIds.includes(upiId)),
          payee: (accountId) => banks?.find((b) => b.id === accountId)?.accountHolderName ?? "",
        },
        upiPart: (id, amount) => (
          <UpiQr
            key={id}
            upiIds={upiIdsOf(id)}
            payee={banks?.find((b) => b.id === id)?.accountHolderName ?? ""}
            amount={amount}
            idAsRow
            oneAppRow
            codeCentered
            idLabel={t("upiId")}
          />
        ),
        upiBad: false,
        put: (id, { amount, mode, ref, newUpi }) => {
          setGridText(id, String(amount));
          setGridMode(id, mode);
          // a UPI ID typed for an account that had none: kept, saved onto the account with the receipt
          if (newUpi) {
            setOurUpis((all) => ({ ...all, [id]: newUpi.upiId }));
            setOurUpiApps((all) => ({ ...all, [id]: newUpi.provider }));
          }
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
