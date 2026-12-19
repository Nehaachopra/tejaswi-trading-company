"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiQr } from "../shared/upi-qr";
import { useSaleEdit } from "./state";

// an edit's source stage, on the shared one as a sale's: To receive as settled in Payment, and where it came in. By
// UPI, the QR code of our account's UPI ID. A walk-in paid over: To pay, and where it's paid back from
export function SourceStage() {
  const e = useSaleEdit();
  const tf = useTranslations("transactions.receipt.form");
  return (
    <SharedStage
      beside
      api={{
        way: e.refunding ? "paid" : "received",
        amountLabel: e.movingLabel,
        amount: e.received,
        placed: e.gridTotal,
        modeLabel: e.refunding ? e.t("edit.paidBy") : tf("receivedBy"),
        modeMissing: tf("pickMode"),
        amountMissing: e.refunding ? e.tp("missing.paid") : e.t("missing.received"),
        places: e.gridPlaces,
        refOf: e.refOf,
        qrItems: e.qrItems,
        tried: e.tried,
        // (money paid back goes to their UPI ID, not ours)
        // (money paid back goes to their UPI ID, not ours) no UPI ID on our account: typed in the popup
        noUpi: (id) => (!e.refunding && e.upiIdsOf(id).length === 0 ? "" : null),
        newUpi: e.refunding ? undefined : e.newUpiApi,
        upiPart: (id, amount) =>
          e.refunding ? null : (
            <UpiQr
              key={id}
              upiIds={e.upiIdsOf(id)}
              payee={e.banks.find((b) => b.id === id)?.accountHolderName ?? ""}
              amount={amount}
              idAsRow
              oneAppRow
              codeCentered
              idLabel={tf("upiId")}
            />
          ),
        upiBad: false,
        put: e.putSource,
        clear: e.clearSource,
      }}
    />
  );
}
