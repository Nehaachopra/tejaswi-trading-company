"use client";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiIdField } from "../shared/upi-id-field";
import { UpiQr } from "../shared/upi-qr";
import { usePurchaseEntry } from "./state";

// a cash purchase's source stage, on the shared one: To pay as settled in Payment, and where it's paid from, never more than a place
// holds. By UPI: the supplier's UPI ID (asked while they have none; it may be left empty), then their QR code
export function SourceStage() {
  const {
    t,
    tpf,
    tried,
    paid,
    splitTotal,
    places,
    bankRefs,
    putSource,
    clearSource,
    qrItems,
    upiId,
    upiKept,
    supplierName,
  } = usePurchaseEntry();
  return (
    <SharedStage
      beside
      api={{
        way: "paid",
        amountLabel: t("toPayAmount"),
        amount: paid,
        placed: splitTotal,
        modeLabel: tpf("paidBy"),
        modeMissing: tpf("pickMode"),
        amountMissing: t("missing.paid"),
        places,
        refOf: (id) => bankRefs[id] ?? "",
        qrItems,
        tried,
        noUpi: () => null,
        upiPart: (id, amount, popupTried) => (
          <>
            <UpiIdField
              row
              saveBeside
              show={!upiKept}
              label={tpf("supplierUpi")}
              state={{ ...upiId, tried: popupTried }}
            />
            {upiId.ok && (
              <UpiQr
                key={id}
                upiIds={[upiId.typed.trim().toLowerCase()]}
                payee={supplierName}
                amount={amount}
                idAsRow
                codeCentered
                idLabel={tpf("supplierUpi")}
                // (hidden while it's changed in its box)
                hideId={!upiKept}
                onEdit={() => upiId.setEditing(true)}
              />
            )}
          </>
        ),
        // one typed must be right, or cleared
        upiBad: upiId.typed.trim() !== "" && !upiId.ok,
        put: putSource,
        clear: clearSource,
      }}
    />
  );
}
