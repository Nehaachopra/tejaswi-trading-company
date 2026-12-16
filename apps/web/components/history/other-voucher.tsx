"use client";

import { ArrowLeft, CircleAlert, Download, Mail, Pencil, Phone } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { Spinner } from "~/components/ui/icons/spinner";
import { amountInWords } from "~/lib/amount-words";
import { rupees } from "~/lib/format";
import { DOC_PAGE } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";
import type { HistoryTransaction } from "~/providers/history";
import { useOtherVoucher } from "~/providers/saved";
import type { RouterOutputs } from "@repo/trpc/client";

import { useLedgerSentenceName } from "../account/ledger-name";
import { band, cell, dated, Detail, money, pill } from "../transaction/done/voucher";
import { DocHead, LAST_COL, Remarks } from "../transaction/done/document-parts";
import { CancelledNote } from "./cancelled-note";
import { EditedNote } from "./edited-note";
import { EditLog } from "./edit-log";

type Line = RouterOutputs["transactions"]["other"]["voucher"]["lines"][number];
type Loan = Line["loans"][number];

// /history/[id] for an Others entry (a journal entry, an old due added, or a bad debt written off), as a journal
// voucher in the other vouchers' frame. Its details across the top (Type, Transaction ID, Dated, Entered by) and the
// narration, then a line per ledger: its name with what it is and its Type in chips, a party's phone and town or a
// lender's branch under it, and any loan or due it made or settled (which one, its terms, when it's due back); its amount in the Debit or Credit column, and the Total of each under them. Printed: our details
// on top, the amount in words and the signatures below. Back goes to History (from the success card: back to it);
// Download prints it; Edit (from History) opens its edit form. Opened from the success card (`record` none): no notes and no edits log
export function OtherVoucher({ id, record }: { id: string; record?: HistoryTransaction }) {
  const t = useTranslations("transactions.voucher");
  const th = useTranslations("history");
  const tc = useTranslations("history.contra");
  const to = useTranslations("history.other");
  const read = useOtherVoucher(id);

  if (read.loading)
    return (
      <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
        <Spinner /> {t("loading")}
      </p>
    );
  if (read.loadFailed || !read.voucher)
    return (
      <p role="alert" className="mt-16 flex items-center justify-center gap-2">
        <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
      </p>
    );

  const v = read.voucher;
  const cancelled = v.status === "cancelled";
  const type = to(`kinds.${v.kind}`);
  const num = "text-right whitespace-nowrap";
  const thCell = cn(cell, "border-r font-semibold");

  return (
    <main className={DOC_PAGE}>
      <h1 className="sr-only">{to("title")}</h1>

      {/* back to History, and the download; on a phone the download is full width, under the back link */}
      <div className="no-print mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <Link
          href={record ? "/history" : `/transaction/other/${id}`}
          className="flex min-h-11 items-center gap-1.5 text-sm font-medium"
        >
          <ArrowLeft className="size-4" aria-hidden /> {record ? th("title") : t("back")}
        </Link>
        {/* (from History, on a phone the buttons sit two to a row) */}
        <div
          className={
            record && !cancelled
              ? "grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:items-center"
              : undefined
          }
        >
          <button
            type="button"
            onClick={() => window.print()}
            className={cn(pill, "w-full sm:w-auto")}
          >
            <Download className="size-4" aria-hidden /> {t("download")}
          </button>
          {/* Edit (from History; Others is the admin's); a product's opening stock is changed from the product, a
              ledger's opening balance in its Edit details */}
          {record &&
            !cancelled &&
            record.cancelBlockedBy !== "openingStock" &&
            record.cancelBlockedBy !== "openingBalance" && (
              <Link href={`/history/${id}/edit`} className={pill}>
                <Pencil className="size-4" aria-hidden /> {to("edit")}
              </Link>
            )}
        </div>
      </div>
      {/* a cancelled one: when, by whom and why; an edited one: when it was last edited, and by whom */}
      {record && cancelled && (
        <CancelledNote
          at={record.cancelledAt}
          by={record.cancelledByName}
          reason={record.cancelReason}
        />
      )}
      {record?.lastEditedAt && record.lastEditedByName && (
        <EditedNote at={record.lastEditedAt} by={record.lastEditedByName} />
      )}

      {/* the voucher itself: the same frame as the others */}
      <article className="print-area on-ivory relative overflow-hidden rounded-control bg-ivory p-3 text-sm text-chestnut sm:p-5">
        <DocHead
          title={to("title")}
          screenTitle={to("title")}
          jurisdiction={t("jurisdiction", { place: v.company.jurisdiction })}
        />

        <div className="border border-chestnut/40">
          {/* on the screen: its details, two to a row on a wider screen, then the narration */}
          <div
            className={cn(
              "grid grid-cols-[auto_1fr] border-b border-chestnut/40 print:hidden sm:grid-cols-[auto_1fr_auto_1fr]",
              "[&>*:nth-child(2n)]:border-r-0 sm:[&>*:nth-child(2n)]:border-r sm:[&>*:nth-child(4n)]:border-r-0",
              "[&>*:nth-last-child(-n+2)]:border-b-0 sm:[&>*:nth-last-child(-n+4)]:border-b-0",
            )}
          >
            <Detail label={tc("type")} value={<span className="font-bold">{type}</span>} />
            <Detail
              label={th("receipt.transactionId")}
              value={<span className="font-bold">{v.assignedId}</span>}
            />
            <Detail label={t("dated")} value={dated(v.dateTime)} />
            <Detail label={tc("enteredBy")} value={v.createdByName || "—"} />
          </div>
          <p className={cn(cell, "border-b break-words print:hidden")}>
            <span className="font-semibold">{to("narration")}:</span> {v.remarks ?? "—"}
          </p>

          {/* printed: our details, and the voucher's with the narration under them */}
          <div className="hidden print:grid print:grid-cols-[1fr_1.5fr]">
            <div className="flex min-w-0 flex-col border-b border-r border-chestnut/40">
              <p className={band}>{v.company.name}</p>
              <div className={cn(cell, "flex flex-col gap-0.5 break-words")}>
                <span>{v.company.address}</span>
                <span className="flex items-center gap-1.5">
                  <Phone className="size-3.5 shrink-0" aria-hidden /> {v.company.phone}
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <Mail className="size-3.5 shrink-0" aria-hidden />{" "}
                  <span className="min-w-0 break-all">{v.company.email}</span>
                </span>
                <span>
                  {t("state")}: {v.company.state} {t("code")}: {v.company.stateCode}
                </span>
                <span>GSTIN : {v.company.gstin}</span>
              </div>
            </div>
            <div className="flex min-w-0 flex-col border-b border-chestnut/40">
              <div className="grid grid-cols-[auto_1fr_auto_1fr] content-start [&>*:nth-child(4n)]:border-r-0">
                <Detail
                  label={t("number")}
                  value={<span className="font-bold">{v.assignedId}</span>}
                />
                <Detail label={t("dated")} value={dated(v.dateTime)} />
                <Detail label={tc("type")} value={type} />
                <Detail label={tc("enteredBy")} value={v.createdByName || "—"} />
              </div>
              <Remarks label={to("narration")} text={v.remarks} />
            </div>
          </div>

          {/* a line per ledger, its amount under Debit or Credit; then the totals */}
          <div className="overflow-x-auto">
            <table className="tabular w-full min-w-[36rem] border-collapse">
              <thead>
                <tr className="border-b border-chestnut/40 text-left">
                  <th className={cn(thCell, "w-12")}>{t("sl")}</th>
                  <th className={thCell}>{t("particularsHead")}</th>
                  <th className={cn(thCell, LAST_COL, num)}>{to("debit")}</th>
                  <th className={cn(cell, LAST_COL, num, "font-semibold")}>{to("credit")}</th>
                </tr>
              </thead>
              <tbody>
                {v.lines.map((l, i) => (
                  <tr key={l.ledgerId} className="align-top">
                    <td className={cn(cell, "border-r")}>{i + 1}</td>
                    <td className={cn(cell, "border-r")}>
                      <LineParticulars line={l} />
                    </td>
                    <td className={cn(cell, "border-r", num)}>
                      {l.side === "debit" ? money(l.amount) : ""}
                    </td>
                    <td className={cn(cell, num)}>{l.side === "credit" ? money(l.amount) : ""}</td>
                  </tr>
                ))}
                {/* room below the lines, as on the invoice */}
                <tr aria-hidden>
                  <td className="h-14 border-r border-chestnut/40" />
                  <td className="border-r border-chestnut/40" />
                  <td className="border-r border-chestnut/40" />
                  <td />
                </tr>
                <tr className="border-t border-chestnut/40 font-bold">
                  <td className={cn(cell, "border-r")} />
                  <td className={cn(cell, "border-r text-right")}>{to("total")}</td>
                  <td className={cn(cell, "border-r", num)}>₹{money(v.total)}</td>
                  <td className={cn(cell, num)}>₹{money(v.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* the amount in words (printed) */}
          <div className="hidden border-t border-chestnut/40 print:grid print:grid-cols-[12rem_1fr]">
            <span className={cn(cell, "font-semibold sm:border-r")}>{t("inWords")}</span>
            <span className={cell}>{amountInWords(v.total)}</span>
          </div>
        </div>

        {/* computer generated, and the signatures (printed) */}
        <p className="hidden pt-2 font-semibold print:block">{t("computerGenerated")}</p>
        <div className="mt-12 hidden items-end justify-between gap-6 print:flex">
          <p>
            {tc("enteredBy")}: {v.createdByName}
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
      {record && <EditLog edits={record.edits} detailed />}
    </main>
  );
}

// a line's particulars: the ledger's name (only its first letter a capital) with what it is and its Type in chips, a party's phone and town or a lender's
// branch under it, then each loan or due it made or settled
function LineParticulars({ line }: { line: Line }) {
  const to = useTranslations("history.other");
  const heads = useTranslations("accounts.overview.heads");
  const nameOf = useLedgerSentenceName();
  // a party lending to us or borrowing from us reads as one
  const loanKind = line.loans[0]?.kind;
  const what =
    line.entity === "party" && loanKind === "loanTaken"
      ? to("entities.individualLender")
      : line.entity === "party" && loanKind === "loanGiven"
        ? to("entities.borrower")
        : line.entity
          ? to(`entities.${line.entity}`)
          : null;
  const chips = [what, heads(line.head as "asset")].filter(Boolean) as string[];
  return (
    <div className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <span className="font-bold">{nameOf({ key: line.key, name: line.name })}</span>
        {chips.map((c) => (
          <span key={c} className="rounded-control border border-current/40 px-1.5 py-0.5 text-xs">
            {c}
          </span>
        ))}
      </span>
      {/* a party's phone and town, a lender's branch */}
      {(line.phone || line.city || line.branch) && (
        <span className="flex flex-wrap gap-x-4 text-xs opacity-80">
          {line.phone && <span>{line.phone}</span>}
          {line.city && <span>{line.city}</span>}
          {line.branch && <span>{line.branch}</span>}
        </span>
      )}
      {line.loans.map((l, i) => (
        <LoanRows key={i} loan={l} />
      ))}
    </div>
  );
}

// a loan or due a line names, a row each: which one and what this entry did to it, its terms and when it's due back
function LoanRows({ loan }: { loan: Loan }) {
  const to = useTranslations("history.other");
  const tf = useTranslations("transactions.loan.frequencies");
  const isLoan = loan.kind === "loanGiven" || loan.kind === "loanTaken";
  const what =
    loan.action === "new"
      ? to("loan.new")
      : loan.action === "added"
        ? to(isLoan ? "loan.addedLoan" : "loan.addedDue")
        : loan.action === "addedSettles"
          ? to("loan.addedSettles")
          : loan.action === "settles"
            ? to(isLoan ? "loan.settles" : "loan.settlesDue")
            : to("loan.writtenOff");
  const terms =
    loan.repayment === "emi" && loan.emiAmount !== null
      ? to("loan.emi", { amount: rupees(loan.emiAmount), count: loan.emiCount ?? 0 })
      : loan.interestRate !== null
        ? to("loan.interest", {
            rate: loan.interestRate,
            frequency: loan.frequency ? tf(loan.frequency).toLowerCase() : "",
          })
        : null;
  const rows: [string, React.ReactNode][] = [
    [
      what,
      <span key="n" className="font-bold">
        {loan.name}
      </span>,
    ],
    ...(terms ? [[to("loan.terms"), terms] as [string, React.ReactNode]] : []),
    ...(loan.dueOn ? [[to("loan.dueBack"), dated(loan.dueOn)] as [string, React.ReactNode]] : []),
  ];
  return (
    <span className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
      {rows.map(([label, value]) => (
        <span key={label} className="contents">
          <span className="opacity-80">{label}</span>
          <span>{value}</span>
        </span>
      ))}
    </span>
  );
}
