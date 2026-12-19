"use client";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiIdField } from "../shared/upi-id-field";
import { UpiQr } from "../shared/upi-qr";
import { usePurchaseEdit } from "./state";

// an edit's source stage, on the shared one as a purchase's: To pay as settled in Payment, and where it's paid from
// (never more than a place holds). Paying by UPI: the supplier's UPI ID (asked while they have
// none; it may be left empty), then their QR code
export function SourceStage() {
  const e = usePurchaseEdit();
  return (
    <SharedStage
      beside
      api={{
        way: "paid",
        amountLabel: e.t("toPayAmount"),
        amount: e.moving,
        placed: e.splitTotal,
        modeLabel: e.tpf("paidBy"),
        modeMissing: e.tpf("pickMode"),
        amountMissing: e.t("missing.paid"),
        places: e.places,
        refOf: e.refOf,
        qrItems: e.qrItems,
        tried: e.tried,
        noUpi: () => null,
        upiPart: (id, amount, popupTried) => (
          <>
            <UpiIdField
              row
              saveBeside
              show={!e.upiKept}
              label={e.tpf("supplierUpi")}
              state={{ ...e.upiId, tried: popupTried }}
            />
            {e.upiId.ok && (
              <UpiQr
                key={id}
                upiIds={[e.upiId.typed.trim().toLowerCase()]}
                payee={e.purchase.supplier.name}
                amount={amount}
                idAsRow
                codeCentered
                idLabel={e.tpf("supplierUpi")}
                // (hidden while it's changed in its box)
                hideId={!e.upiKept}
                onEdit={() => e.upiId.setEditing(true)}
              />
            )}
          </>
        ),
        // one typed must be right, or cleared
        upiBad: e.upiId.typed.trim() !== "" && !e.upiId.ok,
        put: e.putSource,
        clear: e.clearSource,
      }}
    />
  );
}
