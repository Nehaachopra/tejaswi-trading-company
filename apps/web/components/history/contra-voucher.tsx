"use client";

import { ArrowLeft, CircleAlert, Download, Mail, Pencil, Phone } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { Spinner } from "~/components/ui/icons/spinner";
import { amountInWords } from "~/lib/amount-words";
import { useBankName } from "~/lib/bank-names";
import { DOC_PAGE } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";
import type { HistoryTransaction } from "~/providers/history";
import { useSavedDeposit, useSavedTransfer, useSavedWithdrawal } from "~/providers/saved";

import { Breakup, DocHead, LAST_COL, Remarks } from "../transaction/done/document-parts";
import { band, cell, dated, Detail, money, pill } from "../transaction/done/voucher";
import { CancelledNote } from "./cancelled-note";
import { EditedNote } from "./edited-note";
import { EditLog } from "./edit-log";

type ContraType = "deposit" | "withdrawal" | "transfer";

// /history/[id] for a deposit, a withdrawal or an interbank transfer: as a receipt's or payment's voucher, with no Paid
// from table. On the screen its details across the top (Type, Transaction ID, Dated, Reference, Remarks), then the
// particulars, one line in the success card's words (Deposited into: SBI ••1234), and the amount; printed, the contra
// voucher as issued, with our details and the amount in words. Back goes to History; Download prints it; the admin's
// Edit opens its edit form
export function ContraVoucher({
  id,
  type,
  record,
  isAdmin,
}: {
  id: string;
  type: ContraType;
  record: HistoryTransaction;
  isAdmin: boolean;
}) {
  const t = useTranslations("transactions.voucher");
  const tc = useTranslations("history.contra");
  const th = useTranslations("history");
  const types = useTranslations("accounts.types");
  const deposit = useTranslations("transactions.deposit.success");
  const withdrawal = useTranslations("transactions.withdrawal.success");
  const transfer = useTranslations("transactions.transfer.success");
  const bankName = useBankName();
  const reads = {
    deposit: useSavedDeposit(id, type === "deposit"),
    withdrawal: useSavedWithdrawal(id, type === "withdrawal"),
    transfer: useSavedTransfer(id, type === "transfer"),
  };
  const read = reads[type];

  if (read.loading)
    return (
      <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
        <Spinner /> {t("loading")}
      </p>
    );
  if (read.loadFailed || !read.saved)
    return (
      <p role="alert" className="mt-16 flex items-center justify-center gap-2">
        <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
      </p>
    );

  const c = read.saved;
  const cancelled = c.status === "cancelled";
  // the line it's for: the success card's own sentence (cash is implied; an account by its bank and last 4 digits)
  const accountOf = (b: { name: string; last4: string }) => `${bankName(b.name)} ••${b.last4}`;
  const line =
    type === "deposit" && c.to
      ? deposit("depositedInto", { account: accountOf(c.to) })
      : type === "withdrawal" && c.from
        ? withdrawal("withdrawnFrom", { account: accountOf(c.from) })
        : c.from && c.to
          ? transfer("transferred", { from: accountOf(c.from), to: accountOf(c.to) })
          : types(type);
  const amountLabel = tc(
    type === "deposit"
      ? "amountDeposited"
      : type === "withdrawal"
        ? "amountWithdrawn"
        : "amountTransferred",
  );
  const thCell = cn(cell, "border-r font-semibold");

  return (
    <main className={DOC_PAGE}>
      <h1 className="sr-only">{types(type)}</h1>

      {/* back to History, and the download; on a phone the download is full width, under the back link */}
      <div className="no-print mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <Link href="/history" className="flex min-h-11 items-center gap-1.5 text-sm font-medium">
          <ArrowLeft className="size-4" aria-hidden /> {th("title")}
        </Link>
        {/* (from History, on a phone the buttons sit two to a row) */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:items-center">
          <button type="button" onClick={() => window.print()} className={pill}>
            <Download className="size-4" aria-hidden /> {t("download")}
          </button>
          {/* Edit (the admin's) */}
          {isAdmin && !cancelled && (
            <Link href={`/history/${id}/edit`} className={pill}>
              <Pencil className="size-4" aria-hidden />{" "}
              {tc(
                type === "deposit"
                  ? "editDeposit"
                  : type === "withdrawal"
                    ? "editWithdrawal"
                    : "editTransfer",
              )}
            </Link>
          )}
        </div>
      </div>
      {/* a cancelled one: when, by whom and why; an edited one: when it was last edited, and by whom */}
      {cancelled && (
        <CancelledNote
          at={record.cancelledAt}
          by={record.cancelledByName}
          reason={record.cancelReason}
        />
      )}
      {record.lastEditedAt && record.lastEditedByName && (
        <EditedNote at={record.lastEditedAt} by={record.lastEditedByName} />
      )}

      {/* the voucher itself: the same frame as the others; only its details and line differ */}
      <article className="print-area on-ivory relative overflow-hidden rounded-control bg-ivory p-3 text-sm text-chestnut sm:p-5">
        <DocHead
          title={tc("title")}
          screenTitle={types(type)}
          jurisdiction={t("jurisdiction", { place: c.company.jurisdiction })}
        />

        <div className="border border-chestnut/40">
          {/* on the screen: its details across the full width, two to a row on a wider screen; remarks when typed */}
          <div
            className={cn(
              "grid grid-cols-[auto_1fr] border-b border-chestnut/40 print:hidden sm:grid-cols-[auto_1fr_auto_1fr]",
              "[&>*:nth-child(2n)]:border-r-0 sm:[&>*:nth-child(2n)]:border-r sm:[&>*:nth-child(4n)]:border-r-0",
              "[&>*:nth-last-child(-n+2)]:border-b-0 sm:[&>*:nth-last-child(-n+4)]:border-b-0",
            )}
          >
            <Detail label={tc("type")} value={<span className="font-bold">{types(type)}</span>} />
            <Detail
              label={th("receipt.transactionId")}
              value={<span className="font-bold">{c.assignedId}</span>}
            />
            <Detail label={t("dated")} value={dated(c.dateTime)} />
            <Detail label={tc("reference")} value={c.referenceNumber ?? "—"} />
          </div>
          {c.remarks && (
            <p className={cn(cell, "border-b break-words print:hidden")}>
              <span className="font-semibold">{t("remarks")}:</span> {c.remarks}
            </p>
          )}

          {/* printed: our details, and the voucher's with the remarks under them */}
          <div className="hidden print:grid print:grid-cols-[1fr_1.5fr]">
            <div className="flex min-w-0 flex-col border-b border-r border-chestnut/40">
              <p className={band}>{c.company.name}</p>
              <div className={cn(cell, "flex flex-col gap-0.5 break-words")}>
                <span>{c.company.address}</span>
                <span className="flex items-center gap-1.5">
                  <Phone className="size-3.5 shrink-0" aria-hidden /> {c.company.phone}
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <Mail className="size-3.5 shrink-0" aria-hidden />{" "}
                  <span className="min-w-0 break-all">{c.company.email}</span>
                </span>
                <span>
                  {t("state")}: {c.company.state} {t("code")}: {c.company.stateCode}
                </span>
                <span>GSTIN : {c.company.gstin}</span>
              </div>
            </div>
            <div className="flex min-w-0 flex-col border-b border-chestnut/40">
              <div className="grid grid-cols-[auto_1fr_auto_1fr] content-start [&>*:nth-child(4n)]:border-r-0">
                <Detail
                  label={t("number")}
                  value={<span className="font-bold">{c.assignedId}</span>}
                />
                <Detail label={t("dated")} value={dated(c.dateTime)} />
                <Detail label={tc("type")} value={types(type)} />
                <Detail label={tc("reference")} value={c.referenceNumber ?? "—"} />
              </div>
              <Remarks label={t("remarks")} text={c.remarks} />
            </div>
          </div>

          {/* the particulars: its one line, in the success card's words */}
          <div className="overflow-x-auto">
            <table className="tabular w-full border-collapse">
              <thead>
                <tr className="border-b border-chestnut/40 text-left">
                  <th className={cn(thCell, "w-12")}>{t("sl")}</th>
                  <th className={thCell}>{t("particularsHead")}</th>
                  <th className={cn(cell, LAST_COL, "text-right font-semibold")}>{t("amount")}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="align-top">
                  <td className={cn(cell, "border-r")}>1</td>
                  <td className={cn(cell, "border-r")}>{line}</td>
                  <td className={cn(cell, "text-right")}>{money(c.amount)}</td>
                </tr>
                {/* room below the line, as on the invoice */}
                <tr aria-hidden>
                  <td className="h-14 border-r border-chestnut/40" />
                  <td className="h-14 border-r border-chestnut/40" />
                  <td />
                </tr>
              </tbody>
            </table>
          </div>

          {/* the amount, alone on the right */}
          <div className="grid border-t border-chestnut/40 sm:flex sm:justify-end">
            <Breakup rows={[]} label={amountLabel} amount={`₹${money(c.amount)}`} />
          </div>

          {/* the amount in words (printed) */}
          <div className="hidden border-t border-chestnut/40 print:grid print:grid-cols-[12rem_1fr]">
            <span className={cn(cell, "font-semibold sm:border-r")}>{t("inWords")}</span>
            <span className={cell}>{amountInWords(c.amount)}</span>
          </div>
        </div>

        {/* computer generated, and the signatures (printed) */}
        <p className="hidden pt-2 font-semibold print:block">{t("computerGenerated")}</p>
        <div className="mt-12 hidden items-end justify-between gap-6 print:flex">
          <p>
            {tc("enteredBy")}: {c.createdByName}
          </p>
          <p className="font-semibold">{t("signatory")}</p>
        </div>

        {/* cancelled: stamped across it */}
        {cancelled && (
          <p
            aria-label={t("cancelled")}
            className="pointer-events-none absolute inset-0 grid place-items-center"
          >
            <span className="-rotate-12 rounded-control border-4 border-danger px-6 py-2 font-heading text-4xl font-bold uppercase tracking-widest text-danger opacity-80">
              {t("cancelled")}
            </span>
          </p>
        )}
      </article>

      {/* and its edits */}
      <EditLog edits={record.edits} detailed />
    </main>
  );
}
