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
import { useSavedDrawing } from "~/providers/saved";

import {
  Breakup,
  type BreakupRow,
  DocHead,
  LAST_COL,
  Remarks,
} from "../transaction/done/document-parts";
import { band, cell, dated, Detail, money, pill } from "../transaction/done/voucher";
import { CancelledNote } from "./cancelled-note";
import { EditedNote } from "./edited-note";
import { EditLog } from "./edit-log";

// /history/[id] for a drawing, in the voucher's frame. On the screen its details across the top (Type, Transaction
// ID, Dated, Reference, Remarks), then the particulars: money drawn its one line in the success card's words (Drawn
// from: SBI ••1234) and Amount drawn; goods a line per pack size (its godowns under its name, how many, a pack's cost,
// GST %, the GST reversed and the line's amount) and a breakup of Cost, GST reversed and Amount drawn. Printed, the
// drawing voucher as issued, with our details, the amount in words and signatures. Back goes to History; Download
// prints it; the admin's Edit opens its edit form
export function DrawingVoucher({
  id,
  record,
  isAdmin,
}: {
  id: string;
  record: HistoryTransaction;
  isAdmin: boolean;
}) {
  const t = useTranslations("transactions.voucher");
  const tc = useTranslations("history.contra");
  const th = useTranslations("history");
  const td = useTranslations("transactions.drawing");
  const tw = useTranslations("history.drawing");
  const types = useTranslations("accounts.types");
  const bankName = useBankName();
  const read = useSavedDrawing(id, true);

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

  const d = read.saved;
  const cancelled = d.status === "cancelled";
  const goods = d.kind === "goods";
  const type = `${types("drawing")} (${td(`kinds.${d.kind}`).toLowerCase()})`;
  // goods: a line per pack size, its godowns with how many from each, its cost and the GST reversed on it
  const items = Object.values(
    d.lines.reduce<
      Record<
        string,
        {
          name: string;
          parts: string[];
          quantity: number;
          unitCost: number;
          gstRate: number;
          itc: number;
        }
      >
    >((all, l) => {
      const it = (all[l.productId] ??= {
        name: l.name,
        parts: [],
        quantity: 0,
        unitCost: l.unitCost,
        gstRate: l.gstRate,
        itc: 0,
      });
      it.parts.push(`${l.godownName} × ${l.quantity.toLocaleString("en-IN")}`);
      it.quantity += l.quantity;
      it.itc = Math.round((it.itc + l.itcReversal) * 100) / 100;
      return all;
    }, {}),
  );
  // money: its one line, in the success card's words
  const moneyLine = td("drawnFrom", {
    place: d.bank ? `${bankName(d.bank.name)} ••${d.bank.last4}` : t("cash"),
  });
  const breakup: BreakupRow[] = goods
    ? [
        { key: "cost", label: td("cost"), value: `₹${money(d.cost)}` },
        { key: "itc", label: td("gstReversed"), value: `+ ₹${money(d.itcReversal)}` },
      ]
    : [];
  const thCell = cn(cell, "border-r font-semibold");
  const num = "text-right whitespace-nowrap";

  return (
    <main className={DOC_PAGE}>
      <h1 className="sr-only">{types("drawing")}</h1>

      {/* back to History, and the download; on a phone the download is full width, under the back link */}
      <div className="no-print mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <Link href="/history" className="flex min-h-11 items-center gap-1.5 text-sm font-medium">
          <ArrowLeft className="size-4" aria-hidden /> {th("title")}
        </Link>
        {/* (on a phone the buttons sit two to a row) */}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:items-center">
          <button type="button" onClick={() => window.print()} className={pill}>
            <Download className="size-4" aria-hidden /> {t("download")}
          </button>
          {/* Edit (the admin's) */}
          {isAdmin && !cancelled && (
            <Link href={`/history/${id}/edit`} className={pill}>
              <Pencil className="size-4" aria-hidden /> {tw("edit.title")}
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

      {/* the voucher itself: the same frame as the others */}
      <article className="print-area on-ivory relative overflow-hidden rounded-control bg-ivory p-3 text-sm text-chestnut sm:p-5">
        <DocHead
          title={tw("title")}
          screenTitle={types("drawing")}
          jurisdiction={t("jurisdiction", { place: d.company.jurisdiction })}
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
            <Detail label={tc("type")} value={<span className="font-bold">{type}</span>} />
            <Detail
              label={th("receipt.transactionId")}
              value={<span className="font-bold">{d.assignedId}</span>}
            />
            <Detail label={t("dated")} value={dated(d.dateTime)} />
            <Detail label={tc("reference")} value={d.referenceNumber ?? "—"} />
          </div>
          {d.remarks && (
            <p className={cn(cell, "border-b break-words print:hidden")}>
              <span className="font-semibold">{t("remarks")}:</span> {d.remarks}
            </p>
          )}

          {/* printed: our details, and the voucher's with the remarks under them */}
          <div className="hidden print:grid print:grid-cols-[1fr_1.5fr]">
            <div className="flex min-w-0 flex-col border-b border-r border-chestnut/40">
              <p className={band}>{d.company.name}</p>
              <div className={cn(cell, "flex flex-col gap-0.5 break-words")}>
                <span>{d.company.address}</span>
                <span className="flex items-center gap-1.5">
                  <Phone className="size-3.5 shrink-0" aria-hidden /> {d.company.phone}
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <Mail className="size-3.5 shrink-0" aria-hidden />{" "}
                  <span className="min-w-0 break-all">{d.company.email}</span>
                </span>
                <span>
                  {t("state")}: {d.company.state} {t("code")}: {d.company.stateCode}
                </span>
                <span>GSTIN : {d.company.gstin}</span>
              </div>
            </div>
            <div className="flex min-w-0 flex-col border-b border-chestnut/40">
              <div className="grid grid-cols-[auto_1fr_auto_1fr] content-start [&>*:nth-child(4n)]:border-r-0">
                <Detail
                  label={t("number")}
                  value={<span className="font-bold">{d.assignedId}</span>}
                />
                <Detail label={t("dated")} value={dated(d.dateTime)} />
                <Detail label={tc("type")} value={type} />
                <Detail label={tc("reference")} value={d.referenceNumber ?? "—"} />
              </div>
              <Remarks label={t("remarks")} text={d.remarks} />
            </div>
          </div>

          {/* the particulars: money's one line; goods a line per pack size */}
          <div className="overflow-x-auto">
            <table className={cn("tabular w-full border-collapse", goods && "min-w-[40rem]")}>
              <thead>
                <tr className="border-b border-chestnut/40 text-left">
                  <th className={cn(thCell, "w-12")}>{t("sl")}</th>
                  <th className={thCell}>{t("particularsHead")}</th>
                  {goods && (
                    <>
                      <th className={cn(thCell, num)}>{tw("qty")}</th>
                      <th className={cn(thCell, num)}>{td("costPer")}</th>
                      <th className={cn(thCell, num)}>GST %</th>
                      <th className={cn(thCell, num)}>{td("gstReversed")}</th>
                    </>
                  )}
                  <th className={cn(cell, LAST_COL, "text-right font-semibold")}>{t("amount")}</th>
                </tr>
              </thead>
              <tbody>
                {goods ? (
                  items.map((it, i) => (
                    <tr key={i} className="align-top">
                      <td className={cn(cell, "border-r")}>{i + 1}</td>
                      <td className={cn(cell, "border-r")}>
                        {it.name}
                        <span className="block text-xs opacity-75">{it.parts.join(", ")}</span>
                      </td>
                      <td className={cn(cell, "border-r", num)}>
                        {it.quantity.toLocaleString("en-IN")}
                      </td>
                      <td className={cn(cell, "border-r", num)}>{money(it.unitCost)}</td>
                      <td className={cn(cell, "border-r", num)}>{it.gstRate}%</td>
                      <td className={cn(cell, "border-r", num)}>{money(it.itc)}</td>
                      <td className={cn(cell, num)}>
                        {money(Math.round((it.unitCost * it.quantity + it.itc) * 100) / 100)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr className="align-top">
                    <td className={cn(cell, "border-r")}>1</td>
                    <td className={cn(cell, "border-r")}>{moneyLine}</td>
                    <td className={cn(cell, "text-right")}>{money(d.total)}</td>
                  </tr>
                )}
                {/* room below the lines, as on the invoice */}
                <tr aria-hidden>
                  {Array.from({ length: goods ? 6 : 2 }, (_, i) => (
                    <td key={i} className="h-14 border-r border-chestnut/40" />
                  ))}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>

          {/* the breakup alone on the right: goods' cost and GST reversed, then Amount drawn */}
          <div className="grid border-t border-chestnut/40 sm:flex sm:justify-end">
            <Breakup rows={breakup} label={tw("amountDrawn")} amount={`₹${money(d.total)}`} />
          </div>

          {/* the amount in words (printed) */}
          <div className="hidden border-t border-chestnut/40 print:grid print:grid-cols-[12rem_1fr]">
            <span className={cn(cell, "font-semibold sm:border-r")}>{t("inWords")}</span>
            <span className={cell}>{amountInWords(d.total)}</span>
          </div>
        </div>

        {/* computer generated, and the signatures (printed) */}
        <p className="hidden pt-2 font-semibold print:block">{t("computerGenerated")}</p>
        <div className="mt-12 hidden items-end justify-between gap-6 print:flex">
          <p>
            {tc("enteredBy")}: {d.createdByName}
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
