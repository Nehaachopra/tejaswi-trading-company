"use client";

import { ArrowRight, CircleAlert, CircleCheck } from "lucide-react";
import Link from "~/components/ui/app-link";
import { useTranslations } from "next-intl";

import { CopyButton } from "~/components/ui/copy-button";
import { Spinner } from "~/components/ui/icons/spinner";
import { PAGE } from "~/components/ui/page-styles";
import { useBankName } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { type EditableContraKind } from "~/providers/contra-edit";
import { useSavedDeposit, useSavedTransfer, useSavedWithdrawal } from "~/providers/saved";
import { useSuccessSound } from "~/components/ui/success-sound";

// /history/[id]/edit/done for a deposit, a withdrawal or a transfer, as an edited payment's: Edit successful, its
// transaction ID with its copy button, its row as on a new one's success card (Deposited into: SBI ••1234), and back to
// it in History
export function ContraEditSuccess({ kind, id }: { kind: EditableContraKind; id: string }) {
  // a save went through: the success sound as the card opens
  useSuccessSound();
  const te = useTranslations("history.contra.edit");
  const deposit = useTranslations("transactions.deposit.success");
  const withdrawal = useTranslations("transactions.withdrawal.success");
  const transfer = useTranslations("transactions.transfer.success");
  const bankName = useBankName();
  const deposited = useSavedDeposit(id, kind === "deposit");
  const withdrawn = useSavedWithdrawal(id, kind === "withdrawal");
  const transferred = useSavedTransfer(id, kind === "transfer");
  const read = kind === "deposit" ? deposited : kind === "withdrawal" ? withdrawn : transferred;
  const c = read.saved;
  const accountOf = (b: { name: string; last4: string } | null) => (b ? `${bankName(b.name)} ••${b.last4}` : "");
  // its row, as on a new one's success card
  const row = !c
    ? ""
    : kind === "deposit"
      ? deposit("depositedInto", { account: accountOf(c.to) })
      : kind === "withdrawal"
        ? withdrawal("withdrawnFrom", { account: accountOf(c.from) })
        : transfer("transferred", { from: accountOf(c.from), to: accountOf(c.to) });

  return (
    <main className={`${PAGE} pb-28`}>
      <h1 className="sr-only">{te(`done.${kind}`)}</h1>

      {read.loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {te("loading")}
        </p>
      ) : read.loadFailed || !c ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {te("loadFailed")}
        </p>
      ) : (
        <section role="status" className="on-ivory flex flex-col items-center gap-6 rounded-control bg-ivory p-6 text-center text-chestnut sm:p-8">
          {/* it worked */}
          <div className="flex flex-col items-center gap-3">
            <span className="success-check grid size-20 place-items-center rounded-full bg-success/15">
              <CircleCheck className="size-12 text-success" strokeWidth={2.25} aria-hidden />
            </span>
            <h2 className="font-heading text-2xl font-bold">{te(`done.${kind}`)}</h2>
          </div>

          {/* its transaction ID, then its row as on a new one's success card, each in its box */}
          <p className="flex w-full max-w-lg items-center justify-between gap-4 rounded-control border border-chestnut/25 py-1.5 pl-4 pr-2 text-left">
            <span className="text-sm font-semibold">{te("number")}</span>
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate font-heading text-xl font-bold">{c.assignedId}</span>
              <CopyButton value={c.assignedId} />
            </span>
          </p>
          <p className="tabular flex w-full max-w-lg items-baseline justify-between gap-4 rounded-control border border-chestnut/25 px-4 py-3 text-left">
            <span className="min-w-0 text-sm font-semibold">
              {row}
            </span>
            <span className="shrink-0 font-heading text-xl font-bold">{rupees(c.amount)}</span>
          </p>

          {/* back to it in History */}
          <Link
            href={`/history/${id}`}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory transition-colors hover:bg-chestnut/90 sm:w-auto"
          >
            {te(`view.${kind}`)} <ArrowRight className="size-5" strokeWidth={2.5} aria-hidden />
          </Link>
        </section>
      )}
    </main>
  );
}
