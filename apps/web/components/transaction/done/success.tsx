"use client";

import { BookOpen, CircleAlert, CircleCheck, FileText, Plus } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { CopyButton } from "~/components/ui/copy-button";
import { ICON_BUTTON, PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { useBankName } from "~/lib/bank-names";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import {
  useSavedDeposit,
  useSavedDrawing,
  useSavedOther,
  useSavedPayment,
  useSavedReceipt,
  useSavedSalaries,
  useSavedSalary,
  useSavedTransfer,
  useSavedWithdrawal,
} from "~/providers/saved";

import { NEW_TRANSACTION_HREF } from "../../shell/nav-items";
import { FlowParts } from "../shared/fold-group";
import { useSuccessSound } from "~/components/ui/success-sound";

// /transaction/receipt/[id], /transaction/payment/[id] and /transaction/deposit/[id], where a saved receipt, payment or
// deposit lands (and a voucher returns to): that it worked, its number and voucher (a deposit has none), and the way to
// a new transaction. No balances: not what cash or a bank holds, nor what anyone owes in all
export function ReceiptSuccess({
  id,
  flow = "receipt",
  also = [],
}: {
  id: string;
  flow?: "receipt" | "payment" | "deposit" | "withdrawal" | "transfer" | "other" | "salary" | "drawing";
  // salary paid to many in one save: the other payments' ids
  also?: string[];
}) {
  // a save went through: the success sound as the card opens
  useSuccessSound();
  const base = useTranslations("transactions.receipt.success");
  // a payment's, deposit's or withdrawal's own words where it has them, the receipt's otherwise
  const ownPayment = useTranslations("transactions.payment.success");
  const ownDeposit = useTranslations("transactions.deposit.success");
  const ownWithdrawal = useTranslations("transactions.withdrawal.success");
  const ownTransfer = useTranslations("transactions.transfer.success");
  const ownOther = useTranslations("transactions.other.success");
  const ownSalary = useTranslations("transactions.salary.success");
  // a salary's last row under its employees: Total, as a voucher's
  const tVoucher = useTranslations("transactions.voucher");
  // TDS, as the forms name it
  const tChat = useTranslations("transactions.chat");
  // where money moved, named once: Cash, Bank, or Cash + Bank (never account by account)
  const placeLabel = (settledIn: "cash" | "bank" | "cashAndBank") =>
    settledIn === "cash" ? tVoucher("cash") : settledIn === "bank" ? tVoucher("bank") : `${tVoucher("cash")} + ${tVoucher("bank")}`;
  // a loan given, an expense and a tax: named as on the payment's voucher (Loan given, Expense: Electricity paid, Tax:
  // CGST paid)
  const particulars = useTranslations("transactions.payment.voucher.particulars");
  const ownDrawing = useTranslations("transactions.drawing.success");
  const tdr = useTranslations("transactions.drawing");
  // a goods drawing's Items, as a sale's cart names them
  const tSale = useTranslations("transactions.sale");
  const own =
    flow === "drawing"
      ? ownDrawing
      : flow === "deposit"
      ? ownDeposit
      : flow === "withdrawal"
        ? ownWithdrawal
        : flow === "transfer"
          ? ownTransfer
          : flow === "other"
            ? ownOther
            : flow === "salary"
              ? ownSalary
              : ownPayment;
  const t = ((key: string, values?: Record<string, string>) =>
    flow !== "receipt" && own.has(key as never)
      ? own(key as never, values as never)
      : base(key as never, values as never)) as typeof base;
  const tf = useTranslations("transactions.receipt.form");
  // bank names in the language picked
  const bankName = useBankName();
  // a scrap sale's name, as History's
  const tkinds = useTranslations("history.receipt.kinds");
  const isPayment = flow === "payment";
  // a deposit, withdrawal or transfer: cash and an account, or two accounts; no voucher
  const isDeposit = flow === "deposit" || flow === "withdrawal" || flow === "transfer";
  // a journal entry (Others): no cash or bank, no voucher; only its number
  const isOther = flow === "other";
  const otherGet = useSavedOther(id, isOther);
  // a salary or advance: cash or one bank account, no voucher yet
  const isSalary = flow === "salary";
  const salaryGet = useSavedSalary(id, isSalary);
  // salary paid to many: every payment, each with its employee and number
  const salaryMany = useSavedSalaries(isSalary ? also : []);
  const many =
    isSalary && also.length > 0 && salaryGet.saved && salaryMany.salaries
      ? [salaryGet.saved, ...salaryMany.salaries]
      : null;
  // a drawing: money out of cash or one bank account, or goods at cost (no cash or bank: its cost and GST reversed)
  const isDrawing = flow === "drawing";
  const drawingGet = useSavedDrawing(id, isDrawing);
  const dr = drawingGet.saved;
  const receiptGet = useSavedReceipt(id, flow === "receipt");
  const paymentGet = useSavedPayment(id, isPayment);
  const depositGet = useSavedDeposit(id, flow === "deposit");
  const withdrawalGet = useSavedWithdrawal(id, flow === "withdrawal");
  const transferGet = useSavedTransfer(id, flow === "transfer");
  const contraGet =
    flow === "withdrawal" ? withdrawalGet : flow === "transfer" ? transferGet : depositGet;
  const asked = isDrawing
    ? drawingGet
    : isSalary
    ? salaryGet
    : isOther
      ? otherGet
      : isDeposit
        ? contraGet
        : isPayment
          ? paymentGet
          : receiptGet;
  // what this page shows of it, the same for every flow: a deposit or withdrawal moved cash and one account (shown as
  // cash and a bank), a transfer two accounts (the one it left, then the one it went into)
  const d = contraGet.saved;
  const contraBank = d ? (d.from ?? d.to) : null;
  const receipt = {
    loading: asked.loading,
    loadFailed: asked.loadFailed,
    data: isDrawing
      ? dr && {
          assignedId: dr.assignedId,
          bankDetailsId: dr.bank?.id ?? "",
          // goods touch no cash or bank: nothing to show (as Others)
          settledIn: dr.kind === "goods" ? ("none" as const) : dr.bank ? ("bank" as const) : ("cash" as const),
          moreBankParts: [] as { bankDetailsId: string }[],
          split: null,
        }
      : isSalary
      ? salaryGet.saved && {
          assignedId: salaryGet.saved.assignedId,
          bankDetailsId: salaryGet.saved.bankDetailsId ?? "",
          settledIn: salaryGet.saved.settledIn,
          moreBankParts: [] as { bankDetailsId: string }[],
          split: null,
        }
      : isOther
        ? otherGet.saved && {
            assignedId: otherGet.saved.assignedId,
            bankDetailsId: "",
            settledIn: "bank" as const,
            moreBankParts: [] as { bankDetailsId: string }[],
            split: null,
          }
        : isDeposit
          ? d &&
            contraBank && {
              assignedId: d.assignedId,
              bankDetailsId: contraBank.id,
              settledIn: d.from && d.to ? ("bank" as const) : ("cashAndBank" as const),
              moreBankParts: (d.from && d.to ? [{ bankDetailsId: d.to.id }] : []) as {
                bankDetailsId: string;
              }[],
              split: null,
            }
          : (isPayment ? paymentGet : receiptGet).saved,
  };
  // a loan given: the loan's amount, never what they owe in all (no balances on a success card)
  const loanGiven = isPayment && paymentGet.saved?.paidFor === "loanGiven" ? paymentGet.saved.amount : null;
  // a tax paid: just which tax (CGST, SGST, IGST, TDS, TCS, read off its ledger's name) and the amount
  const paid = paymentGet.saved;
  const taxPaid =
    isPayment && paid?.paidFor === "taxPaid"
      ? { tax: /[csi]?gst|tds|tcs/i.exec(paid.paidToName)?.[0]?.toUpperCase() ?? paid.paidToName.toLowerCase(), amount: paid.amount }
      : null;
  // a supplier, a loan repaid or its interest: what was handed over
  const handedKey =
    isPayment && paid && (paid.paidFor === "supplier" || paid.paidFor === "loanRepaid" || paid.paidFor === "interestPaid")
      ? ({ supplier: "supplierPaid", loanRepaid: "loanRepaid", interestPaid: "interestPaid" } as const)[paid.paidFor]
      : null;
  // a customer's receipt: what came in (cash and bank together)
  const fromCustomer = flow === "receipt" && receiptGet.saved?.receivedFor === "customer" ? receiptGet.saved : null;
  // what was handed over (paid, or received from a customer), and with more than was owed, its parts as the voucher
  // has them: towards the due (its TDS taken out, so the parts add up to what was handed over) and the advance
  // (a supplier's or customer's always shows both parts: nothing past the due is an advance of 0)
  // With TDS taken out, the row is all it settles (TDS included) and flows into what moved (Cash, Bank or Cash + Bank,
  // named once), the TDS and any advance, as an expense's
  const handedOf = (
    label: string,
    r: {
      amount: number;
      tdsAmount: number | null;
      settledIn: "cash" | "bank" | "cashAndBank";
      split: { due: number; advance: number } | null;
    },
    withParts: boolean,
  ) => {
    const tds = r.tdsAmount ?? 0;
    const due = r.split ? Math.max(0, Math.round((r.split.due - tds) * 100) / 100) : r.amount;
    const advance = withParts ? Math.round((r.amount - due) * 100) / 100 : 0;
    if (tds > 0)
      return {
        label,
        amount: Math.round((r.amount + tds) * 100) / 100,
        parts: [
          { key: "place", label: placeLabel(r.settledIn), amount: Math.round((r.amount - advance) * 100) / 100 },
          { key: "tds", label: tChat("sum.tds"), amount: tds },
          ...(advance > 0 ? [{ key: "advance", label: tf("advancePart"), amount: advance }] : []),
        ],
      };
    return {
      label,
      amount: r.amount,
      parts: withParts
        ? [
            { key: "due", label: tf("due"), amount: due },
            { key: "advance", label: tf("advancePart"), amount: advance },
          ]
        : null,
    };
  };
  // a customer's receipt: who paid, by full name
  const customerName = fromCustomer
    ? titleCase((fromCustomer.party?.name ?? fromCustomer.receivedFromName).toLowerCase())
    : null;
  // a loan received, or a loan repaid to us: its amount, as a loan repaid's row
  const loanTaken = flow === "receipt" && receiptGet.saved?.receivedFor === "loanTaken" ? receiptGet.saved : null;
  const loanBack = flow === "receipt" && receiptGet.saved?.receivedFor === "loanReturned" ? receiptGet.saved : null;
  // interest received: what came in, as interest paid's row
  const interestIn = flow === "receipt" && receiptGet.saved?.receivedFor === "interestReceived" ? receiptGet.saved : null;
  // capital put in: what came in, as a loan received's row
  const capitalIn = flow === "receipt" && receiptGet.saved?.receivedFor === "capital" ? receiptGet.saved : null;
  const handed =
    handedKey && paid
      ? handedOf(
          // a supplier named in full, as an expense's head is ("Supplier: Sri Ramswamy Traders paid")
          paid.paidFor === "supplier"
            ? ownPayment("supplierPaidTo", { name: titleCase((paid.party?.name ?? paid.paidToName).toLowerCase()) })
            : ownPayment(handedKey),
          paid,
          paid.paidFor === "supplier",
        )
      : loanTaken
          ? handedOf(base("loanTaken"), loanTaken, false)
          : loanBack
            ? handedOf(base("loanReturned"), loanBack, false)
            : interestIn
              ? handedOf(base("interestReceived"), interestIn, false)
              : capitalIn
                ? handedOf(base("capital"), capitalIn, false)
                : null;
  // a salary or an advance: what was paid (every employee's together when many were paid)
  const salaryPaid = isSalary && salaryGet.saved
    ? {
        kind: salaryGet.saved.kind,
        amount: Math.round((many ?? [salaryGet.saved]).reduce((sum, m) => sum + m.amount, 0) * 100) / 100,
      }
    : null;
  // an expense: its head (Rent, Electricity…) and what's booked to it, TDS included
  const expense =
    isPayment && paid?.paidFor === "expense"
      ? {
          head: paid.paidToName,
          booked: Math.round((paid.amount + (paid.tdsAmount ?? 0)) * 100) / 100,
          // with TDS taken out: what was paid (from cash, the bank, or both, named once, never account by account) and
          // the TDS, as a supplier's due and advance
          parts:
            (paid.tdsAmount ?? 0) > 0
              ? [
                  {
                    key: "paid",
                    label: placeLabel(paid.settledIn),
                    amount: paid.amount,
                  },
                  { key: "tds", label: tChat("sum.tds"), amount: paid.tdsAmount ?? 0 },
                ]
              : null,
        }
      : null;

  // other income: which income (its head; a scrap sale by its own name, its row's name is the buyer's) and what came in
  const income =
    flow === "receipt" && receiptGet.saved?.receivedFor === "otherIncome"
      ? {
          head: receiptGet.saved.gst ? tkinds("scrap") : titleCase(receiptGet.saved.receivedFromName),
          amount: receiptGet.saved.amount,
        }
      : null;

  // a deposit, withdrawal or transfer: one row naming where it moved (cash is implied; the account by bank and last 4)
  const accountOf = (b: { name: string; last4: string }) => `${bankName(b.name)} ••${b.last4}`;
  const moved =
    isDeposit && d
      ? {
          label:
            flow === "deposit" && d.to
              ? ownDeposit("depositedInto", { account: accountOf(d.to) })
              : flow === "withdrawal" && d.from
                ? ownWithdrawal("withdrawnFrom", { account: accountOf(d.from) })
                : d.from && d.to
                  ? ownTransfer("transferred", { from: accountOf(d.from), to: accountOf(d.to) })
                  : null,
          amount: d.amount,
        }
      : null;

  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{t("title")}</h1>

      {receipt.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : receipt.loadFailed || !receipt.data ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : (
        <section
          role="status"
          className="on-ivory flex flex-col items-center gap-6 rounded-control bg-ivory p-6 text-center text-chestnut sm:p-8"
        >
          {/* it worked */}
          <div className="flex flex-col items-center gap-3">
            <span className="success-check grid size-20 place-items-center rounded-full bg-success/15">
              <CircleCheck className="size-12 text-success" strokeWidth={2.25} aria-hidden />
            </span>
            <h2 className="font-heading text-2xl font-bold">{t("title")}</h2>
          </div>

          {/* its number in a box like the rows below (label left, the ID and its copy button right), and the voucher
              beside it (under it on the phone) */}
          {many ? (
            <div className="flex w-full max-w-lg flex-col gap-2">
              <p className="text-sm font-semibold">
                {ownSalary("paidCount", { count: many.length })}
              </p>
              {many.map((m) => (
                <p
                  key={m.transactionId}
                  className="flex min-w-0 items-center justify-between gap-4 rounded-control border border-chestnut/25 py-1.5 pl-4 pr-2 text-left"
                >
                  <span className="truncate text-sm font-semibold">{titleCase(m.employee.name.toLowerCase())}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="font-heading text-lg font-bold">{m.assignedId}</span>
                    <CopyButton value={m.assignedId} />
                    {/* this employee's voucher */}
                    <Link
                      href={`/transaction/payment/salary/${m.transactionId}/voucher`}
                      aria-label={t("voucher")}
                      className={`${ICON_BUTTON} size-9`}
                    >
                      <FileText className="size-4" aria-hidden />
                    </Link>
                  </span>
                </p>
              ))}
            </div>
          ) : (
            <div className="flex w-full max-w-lg flex-col gap-3 sm:flex-row sm:items-stretch">
              <p className="flex min-w-0 flex-1 items-center justify-between gap-4 rounded-control border border-chestnut/25 py-1.5 pl-4 pr-2 text-left">
                <span className="text-sm font-semibold">{t("number")}</span>
                <span className="flex items-center gap-1">
                  <span className="font-heading text-xl font-bold">{receipt.data.assignedId}</span>
                  <CopyButton value={receipt.data.assignedId} />
                </span>
              </p>
              {!isDeposit && !isDrawing && (
                <Link
                  // a salary's voucher is a payment's, under Payment
                  href={isSalary ? `/transaction/payment/salary/${id}/voucher` : `/transaction/${flow}/${id}/voucher`}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-4 text-sm font-semibold sm:w-auto"
                >
                  <FileText className="size-4" aria-hidden /> {t("voucher")}
                </Link>
              )}
            </div>
          )}

          {/* a supplier, a loan repaid or its interest: what was paid; a customer: what came in. More than was owed:
              under it, a flow into what went towards the due and what's an advance */}
          {handed && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 pb-2 text-left">
              <p className="flex items-baseline justify-between gap-4 pb-1 pt-3">
                <span className="text-sm font-semibold">{handed.label}</span>
                <span className="font-heading text-xl font-bold">{rupees(handed.amount)}</span>
              </p>
              {handed.parts && <FlowParts parts={handed.parts} />}
            </div>
          )}

          {/* a customer's receipt: two rows, Customer and Received (a way to their balance sits beside New transaction) */}
          {fromCustomer && customerName && (
            <>
              <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
                <p className="flex items-baseline justify-between gap-4 border-b border-chestnut/15 py-3">
                  <span className="shrink-0 text-sm font-semibold">{base("customer")}</span>
                  <span className="min-w-0 break-words text-right font-semibold">{customerName}</span>
                </p>
                <p className="flex items-baseline justify-between gap-4 py-3">
                  <span className="text-sm font-semibold">{base("received")}</span>
                  <span className="font-heading text-xl font-bold">{rupees(fromCustomer.amount)}</span>
                </p>
              </div>
            </>
          )}

          {/* a deposit, withdrawal or transfer: where it moved and the amount */}
          {moved?.label && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="min-w-0 text-sm font-semibold">{moved.label}</span>
                <span className="shrink-0 font-heading text-xl font-bold">{rupees(moved.amount)}</span>
              </p>
            </div>
          )}

          {/* money drawn: where it came out of and how much, as a withdrawal's row */}
          {dr && dr.kind === "money" && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="min-w-0 text-sm font-semibold">
                  {tdr("drawnFrom", { place: dr.bank ? `${bankName(dr.bank.name)} ••${dr.bank.last4}` : tVoucher("cash") })}
                </span>
                <span className="shrink-0 font-heading text-xl font-bold">{rupees(dr.total)}</span>
              </p>
            </div>
          )}

          {/* goods drawn: only how many items (pack sizes) were taken */}
          {dr && dr.kind === "goods" && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="text-sm font-semibold">{tSale("items")}</span>
                <span className="font-heading text-xl font-bold">{new Set(dr.lines.map((l) => l.productId)).size}</span>
              </p>
            </div>
          )}

          {/* a loan given: its amount */}
          {loanGiven !== null && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="text-sm font-semibold">{particulars("loanPlain")}</span>
                <span className="font-heading text-xl font-bold">{rupees(loanGiven)}</span>
              </p>
            </div>
          )}

          {/* an expense: its head and its amount; with TDS, under it a flow into what was paid and the TDS */}
          {expense && (
            <div className={cn("tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left", expense.parts && "pb-2")}>
              <p className={cn("flex items-baseline justify-between gap-4", expense.parts ? "pb-1 pt-3" : "py-3")}>
                <span className="min-w-0 truncate text-sm font-semibold">{particulars("expensePaid", { head: expense.head.toLowerCase() })}</span>
                <span className="shrink-0 font-heading text-xl font-bold">{rupees(expense.booked)}</span>
              </p>
              {expense.parts && <FlowParts parts={expense.parts} />}
            </div>
          )}

          {/* other income: which income and its amount, as an expense's row */}
          {income && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="min-w-0 truncate text-sm font-semibold">{base("incomeReceived", { head: income.head })}</span>
                <span className="shrink-0 font-heading text-xl font-bold">{rupees(income.amount)}</span>
              </p>
            </div>
          )}

          {/* a salary or an advance: each employee paid in this save with what they were paid, then Total
              (an advance: the employee, then Advance paid) */}
          {salaryPaid && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              {(many ?? (salaryGet.saved ? [salaryGet.saved] : [])).map((m) => (
                <p key={m.transactionId} className="flex items-baseline justify-between gap-4 border-b border-chestnut/15 py-2.5">
                  <span className="min-w-0 truncate text-sm">{titleCase(m.employee.name.toLowerCase())}</span>
                  <span className="shrink-0 font-semibold">{rupees(m.amount)}</span>
                </p>
              ))}
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="text-sm font-semibold">
                  {salaryPaid.kind === "advance" ? ownSalary("advancePaid") : tVoucher("total")}
                </span>
                <span className="font-heading text-xl font-bold">{rupees(salaryPaid.amount)}</span>
              </p>
            </div>
          )}

          {/* a tax paid: which tax and the amount */}
          {taxPaid && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="min-w-0 truncate text-sm font-semibold">{particulars("taxPaid", { head: taxPaid.tax })}</span>
                <span className="shrink-0 font-heading text-xl font-bold">{rupees(taxPaid.amount)}</span>
              </p>
            </div>
          )}

          {/* a journal entry (Others): its amount, then its narration below, in a payment's row box */}
          {isOther && otherGet.saved && (
            <div className="tabular flex w-full max-w-lg flex-col rounded-control border border-chestnut/25 px-4 text-left">
              <p className="flex items-baseline justify-between gap-4 py-3">
                <span className="text-sm font-semibold">{ownOther("amount")}</span>
                <span className="font-heading text-xl font-bold">{rupees(otherGet.saved.amount)}</span>
              </p>
              {otherGet.saved.remarks && (
                <p className="flex items-baseline justify-between gap-4 border-t border-chestnut/15 py-3">
                  <span className="shrink-0 text-sm font-semibold">{ownOther("narration")}</span>
                  <span className="min-w-0 break-words text-right text-sm">{otherGet.saved.remarks}</span>
                </p>
              )}
            </div>
          )}

          {/* a customer's: their ledger's balance, then on to the next one; side by side on a wider screen, stacked on a phone */}
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            {fromCustomer && customerName && (
              <Link
                href={`/account/ledgers/${fromCustomer.receivedFromLedgerId}`}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-chestnut/50 px-4 text-sm font-semibold sm:w-auto"
              >
                <BookOpen className="size-4" aria-hidden /> {base("viewBalance", { name: customerName })}
              </Link>
            )}
            <Link
              href={NEW_TRANSACTION_HREF}
              className="flex min-h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90"
            >
              <Plus className="size-5" strokeWidth={2.5} aria-hidden /> {t("newTransaction")}
            </Link>
          </div>
        </section>
      )}
    </main>
  );
}
