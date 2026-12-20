"use client";

import { useTranslations } from "next-intl";

import { SourceStage as SharedStage } from "../shared/source-stage";
import { UpiQr } from "../shared/upi-qr";
import { oneLineRow } from "../shared/form-basics";
import { NewUpiRows } from "../shared/new-upi-rows";
import { useReceiptEntry } from "./state";

// a customer receipt's Source, beside its Amount rows, on the shared one (as a sale's): To receive, and where it came
// in. By UPI, the QR code of our account's UPI ID. An edit: only read, the places as saved; an edited loan received's
// only the difference, coming in or paid back to them (no QR then)
export function SourceStage() {
  const {
    t,
    tried,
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
    amountOpen,
    sourceAmount,
    payingBack,
    lenderName,
    savedLenderUpi,
    lenderNewUpi,
    setLenderNewUpi,
    lenderUpiShown,
  } = useReceiptEntry();
  const tf = useTranslations("transactions.receipt.form");
  const ts = useTranslations("transactions.sale");
  const tp = useTranslations("transactions.purchase");
  const te = useTranslations("transactions.sale.edit");
  return (
    <SharedStage
      beside
      api={{
        // (an edited loan received: only the difference, coming in or paid back to them)
        way: payingBack ? "paid" : "received",
        amountLabel: payingBack ? tp("toPayAmount") : ts("toReceiveOnly"),
        amount: sourceAmount,
        placed: gridTotal,
        modeLabel: payingBack ? te("paidBy") : t("receivedBy"),
        modeMissing: t("pickMode"),
        amountMissing: payingBack ? tp("missing.paid") : ts("missing.received"),
        places: gridPlaces,
        refOf: (id, mode) => (refs[id]?.mode === mode ? refs[id]!.text : ""),
        qrItems,
        tried,
        // (an edit keeps them as saved, except a loan received's)
        locked: !amountOpen,
        // no UPI ID on the account: the admin types one in the popup; staff are told to ask
        // (paid back: to their UPI ID, not ours)
        noUpi: (id) => (payingBack || upiIdsOf(id).length > 0 ? null : isAdmin ? "" : t("noUpiStaff")),
        newUpi: {
          can: isAdmin && !payingBack,
          taken: (accountId, upiId) => (banks ?? []).some((b) => b.id !== accountId && b.upiIds.includes(upiId)),
          payee: (accountId) => banks?.find((b) => b.id === accountId)?.accountHolderName ?? "",
        },
        // (paid back: the lender's UPI ID, saved on them as a plain row, or else added as a loan received adds one of
        // ours: UPI app with + UPI app and ID, its card asking the app, then the ID. Then their QR)
        upiPart: (id, amount) => payingBack ? (
          <>
            {savedLenderUpi ? (
              <div className={oneLineRow}>
                <span>{tf("lenderUpi")}</span>
                <span className="flex min-h-12 min-w-0 items-center justify-end pl-3.5 text-base font-semibold">
                  <span className="min-w-0 break-all">{savedLenderUpi}</span>
                </span>
              </div>
            ) : (
              <NewUpiRows value={lenderNewUpi} onChange={setLenderNewUpi} taken={() => false} idLabel={tf("lenderUpi")} noApp />
            )}
            {lenderUpiShown && (
              <UpiQr key={id} upiIds={[lenderUpiShown]} payee={lenderName ?? ""} amount={amount} hideId codeCentered />
            )}
          </>
        ) : (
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
