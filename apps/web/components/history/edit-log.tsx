"use client";

import { useLocale, useTranslations } from "next-intl";

import { ByWhen } from "~/components/ui/by-when";
import { TimelineRow } from "~/components/ui/timeline";
import { useBankName } from "~/lib/bank-names";
import { rupees, titleCase } from "~/lib/format";
import type { HistoryTransaction } from "~/providers/history";

import { ChangeLine } from "./change-list";

// what the log shows of an edit: the date and the total, in this order
const SHOWN = ["date", "total"] as const;

// one row of an edit: what changed, from what to what (`group`: a heading over the rows under it)
export type Row =
  { key: string; label: string; old: string; now: string } | { key: string; group: string };

// a bank account as a payment's edit log keeps it (older logs have no name or last 4 digits)
type LoggedBank = {
  bankDetailsId: string;
  amount: number;
  mode: string | null;
  referenceNumber: string | null;
  name?: string;
  last4?: string;
};
type LoggedPaidFrom = { cash: number; banks: LoggedBank[] };

// what an edit's changes read as: its rows (each change from what to what), and when it was made, as words
function useEditRows(detailed: boolean, flow: "payment" | "receipt") {
  const t = useTranslations("history.editLog");
  const tv = useTranslations("transactions.voucher");
  // a payment's own words (Paid from)
  const tp = useTranslations("transactions.payment.voucher");
  const tf = useTranslations("transactions.loan.frequencies");
  const bankName = useBankName();
  const locale = useLocale();

  const when = (at: Date | string) =>
    new Date(at).toLocaleString(`${locale}-IN`, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    });
  // a day in words, a sum in rupees, anything empty as a dash
  const day = (v: unknown) =>
    typeof v === "string"
      ? new Date(`${v}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        })
      : "";
  const money = (v: unknown) => (typeof v === "number" ? rupees(v) : "");
  const plain = (v: unknown) =>
    typeof v === "string" && v.trim() !== "" ? v : typeof v === "number" ? String(v) : "—";
  const mode = (v: string | null | undefined) => (v ? tv(`modes.${v}` as never) : "—");

  // a payment's Paid from: cash's part, then each bank account's part, mode and reference, where they changed
  const paidFromRows = (key: string, old: LoggedPaidFrom, now: LoggedPaidFrom): Row[] => {
    const rows: Row[] = [];
    if (old.cash !== now.cash)
      rows.push({
        key: `${key}-cash`,
        label: tv("cash"),
        // (none before: nothing struck off; none left: ₹0, never a dash, which reads as minus)
        old: old.cash ? rupees(old.cash) : "",
        now: rupees(now.cash ?? 0),
      });
    const ids = [...new Set([...old.banks, ...now.banks].map((b) => b.bankDetailsId))];
    for (const id of ids) {
      const was = old.banks.find((b) => b.bankDetailsId === id);
      const is = now.banks.find((b) => b.bankDetailsId === id);
      const named = is ?? was!;
      const account = named.name
        ? `${bankName(named.name)}${named.last4 ? ` •••• ${named.last4}` : ""}`
        : tv("bank");
      if (was?.amount !== is?.amount)
        rows.push({
          key: `${key}-${id}-amount`,
          label: account,
          old: was ? rupees(was.amount) : "",
          now: rupees(is?.amount ?? 0),
        });
      // (an account in both: its mode and reference)
      if (was && is && was.mode !== is.mode)
        rows.push({
          key: `${key}-${id}-mode`,
          label: t("bankMode", { account }),
          old: mode(was.mode),
          now: mode(is.mode),
        });
      if (was && is && (was.referenceNumber ?? "") !== (is.referenceNumber ?? ""))
        rows.push({
          key: `${key}-${id}-ref`,
          label: t("bankReference", { account }),
          old: plain(was.referenceNumber),
          now: plain(is.referenceNumber),
        });
    }
    return rows.length > 0
      ? [
          { key: `${key}-group`, group: flow === "payment" ? tp("receivedIn") : tv("receivedIn") },
          ...rows,
        ]
      : [];
  };

  // packs that left (or came into) a godown before its count began, noted when it was saved: a heading, then each
  // godown left and its item with how many right (kept as "godown: item × packs")
  const beforeCountRows = (
    changes: HistoryTransaction["edits"][number]["changes"],
    key: string,
  ): Row[] =>
    (["dispatchedBeforeCount", "receivedBeforeCount"] as const).flatMap((field) => {
      const x = changes.find((y) => y.field === field);
      if (!x || !Array.isArray(x.new)) return [];
      return [
        { key: `${key}-${field}`, group: t(`fields.${field}`) },
        ...(x.new as string[]).map((said, j) => {
          const cut = said.indexOf(": ");
          return {
            key: `${key}-${field}-${j}`,
            label: cut < 0 ? said : said.slice(0, cut),
            old: "",
            now: cut < 0 ? "" : said.slice(cut + 2),
          };
        }),
      ];
    });

  // each change of an edit as its rows, in the order the payment form asks them
  const rowsOf = (changes: HistoryTransaction["edits"][number]["changes"], key: string): Row[] => {
    const c = (field: string) => changes.find((x) => x.field === field);
    if (!detailed)
      return [
        ...SHOWN.flatMap((field) => {
          const x = c(field);
          return x
            ? [
                {
                  key: `${key}-${field}`,
                  label: t(`fields.${field}`),
                  old: field === "date" ? day(x.old) : money(x.old),
                  // (none left: ₹0)
                  now: field === "date" ? day(x.new) : money(x.new) || rupees(0),
                },
              ]
            : [];
        }),
        ...beforeCountRows(changes, key),
      ];
    const rows: Row[] = [];
    const add = (field: string, show: (v: unknown) => string) => {
      const x = c(field);
      // (a loan's field under its group, "taken.dueOn": labelled as the field alone)
      if (x)
        rows.push({
          key: `${key}-${field}`,
          label: t(`fields.${field.split(".").at(-1)!}` as never),
          old: show(x.old),
          now: show(x.new),
        });
    };
    add("date", day);
    add("paidTo", (v) => (typeof v === "string" ? titleCase(v) : "—"));
    add("receivedFrom", (v) => (typeof v === "string" ? titleCase(v) : "—"));
    // an Others entry: the ledger debited and the one credited
    add("debit", (v) => (typeof v === "string" ? titleCase(v) : "—"));
    add("credit", (v) => (typeof v === "string" ? titleCase(v) : "—"));
    add("payee", (v) => (typeof v === "string" ? titleCase(v) : "—"));
    add("interestRate", (v) => (typeof v === "number" ? `${v}%` : "—"));
    add("frequency", (v) => (typeof v === "string" ? tf(v as never) : "—"));
    add("dueOn", (v) => (typeof v === "string" ? day(v) : t("none")));
    // a bank's or NBFC's loan: its EMIs and the loan's account there
    add("emiCount", (v) => (typeof v === "number" ? String(v) : "—"));
    add("emiAmount", money);
    add("loanAccountNumber", plain);
    // an Others entry: each loan it made or settled under its own heading (which loan, then its terms)
    for (const g of ["taken", "given", "repaid", "returned"] as const) {
      const before = rows.length;
      add(`${g}.loan`, plain);
      add(`${g}.loanAccountNumber`, plain);
      add(`${g}.interestRate`, (v) => (typeof v === "number" ? `${v}%` : "—"));
      add(`${g}.frequency`, (v) => (typeof v === "string" ? tf(v as never) : "—"));
      add(`${g}.dueOn`, (v) => (typeof v === "string" ? day(v) : t("none")));
      add(`${g}.emiCount`, (v) => (typeof v === "number" ? String(v) : "—"));
      add(`${g}.emiAmount`, money);
      if (rows.length > before)
        rows.splice(before, 0, { key: `${key}-${g}-group`, group: t(`loans.${g}`) });
    }
    // an Others entry: each side's party or lender details changed in its popup, under its own heading
    for (const s of ["debit", "credit"] as const) {
      const before = rows.length;
      add(`${s}Details.name`, (v) => (typeof v === "string" ? titleCase(v) : "—"));
      add(`${s}Details.shortName`, plain);
      add(`${s}Details.branch`, (v) => (typeof v === "string" ? titleCase(v) : "—"));
      add(`${s}Details.phone`, plain);
      add(`${s}Details.email`, plain);
      add(`${s}Details.pan`, plain);
      add(`${s}Details.address`, plain);
      add(`${s}Details.gstin`, plain);
      add(`${s}Details.upiId`, plain);
      if (rows.length > before)
        rows.splice(before, 0, { key: `${key}-${s}-details`, group: t(`details.${s}`) });
    }
    add("total", money);
    add("tds", money);
    add("advance", money);
    const from = c("paidFrom") ?? c("receivedIn");
    if (from)
      rows.push(
        ...paidFromRows(`${key}-from`, from.old as LoggedPaidFrom, from.new as LoggedPaidFrom),
      );
    add("cashReference", plain);
    // a deposit's or withdrawal's account and its reference
    add("depositedInto", plain);
    add("withdrawnFrom", plain);
    add("transferredFrom", plain);
    add("transferredInto", plain);
    // a drawing: where money came out of, or the goods (each pack size with how many)
    add("drawnFrom", plain);
    add("goods", plain);
    add("reference", plain);
    add("remarks", plain);
    rows.push(...beforeCountRows(changes, key));
    return rows;
  };

  return { rowsOf, when };
}

// one edit's changes: each one's name, the old one struck off and the new one beside it
function ChangeRows({ rows, detailed }: { rows: Row[]; detailed: boolean }) {
  return (
    <dl className="tabular flex flex-col gap-1 text-sm">
      {rows.map((row) =>
        "group" in row ? (
          <p key={row.key} className="mt-1 text-xs font-semibold text-chestnut/60">
            {row.group}
          </p>
        ) : (
          <div key={row.key} className="flex items-baseline justify-between gap-3">
            {/* (a payment's longer values wrap; the date and total stay on one line) */}
            <dt
              className={
                detailed ? "min-w-0 text-chestnut/70" : "min-w-0 truncate text-chestnut/70"
              }
            >
              {row.label}
            </dt>
            <dd
              className={
                detailed
                  ? "flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 text-right font-semibold"
                  : "flex shrink-0 items-baseline gap-2 font-semibold"
              }
            >
              {/* (none before, as money moved with the edit, or nothing there before: the new one alone, on the
                  label's line; never a dash, which reads as minus) */}
              {row.old !== "" && row.old !== "—" && (
                <s
                  className={
                    detailed ? "break-all font-normal opacity-60" : "font-normal opacity-60"
                  }
                >
                  {row.old}
                </s>
              )}
              <span className={detailed ? "break-all" : undefined}>{row.now}</span>
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

// under a document (not printed): its edits, newest first, as History's rows: by whom and when, then the date and the
// total when they changed, the old one struck off and the new one beside it. `detailed` (a payment or a receipt): every
// change it keeps, each bank account's mode and reference, the cash reference, remarks, payee and a loan's terms too;
// `flow` names where the money went (Paid from) or came in (Received in)
export function EditLog({
  edits,
  detailed = false,
  flow = "payment",
}: {
  edits: HistoryTransaction["edits"];
  detailed?: boolean;
  flow?: "payment" | "receipt";
}) {
  const t = useTranslations("history.editLog");
  const { rowsOf, when } = useEditRows(detailed, flow);
  if (edits.length === 0) return null;

  return (
    // at most this tall, its rows scrolling inside with the heading held at the top while they're in view
    <section
      aria-labelledby="edit-log"
      className="no-print mt-6 flex max-h-80 flex-col overflow-y-auto overscroll-contain rounded-control [scrollbar-width:thin]"
    >
      <h2
        id="edit-log"
        className="sticky top-0 z-10 bg-chestnut pb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ivory/70"
      >
        {t("title")}
      </h2>
      <ul className="on-ivory shrink-0 overflow-hidden rounded-control bg-ivory text-chestnut">
        {edits.map((e, i) => (
          <li
            key={i}
            className="flex flex-col gap-2 border-t border-chestnut/15 px-4 py-3 first:border-t-0"
          >
            {/* by whom, then when */}
            <ByWhen by={e.byName} at={when(e.at)} />
            {/* what changed: the old one struck off, then the new */}
            <ChangeRows rows={rowsOf(e.changes, String(i))} detailed={detailed} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// a receipt's History under its voucher (not printed), as a sale's: its edits newest first, each "Edited" with who did it
// under it and its day and time on the right, what it changed folded under it (a line between each change, a group's
// name over its rows); last, Received, by whom and when
export function VoucherHistory({ record }: { record: HistoryTransaction }) {
  const t = useTranslations("history.timeline");
  const th = useTranslations("history");
  const locale = useLocale();
  const { rowsOf } = useEditRows(true, "receipt");
  const edits = record.edits
    .map((e, i) => ({ e, i, rows: rowsOf(e.changes, String(i)) }))
    // (one that changed nothing shown is left out)
    .filter((x) => x.rows.some((r) => !("group" in r)))
    .sort((x, y) => new Date(y.e.at).getTime() - new Date(x.e.at).getTime());
  return (
    <section className="no-print on-ivory mt-6 flex w-full min-w-0 max-w-md flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut">
      <h2 className="text-xs font-semibold uppercase tracking-[0.08em] opacity-60">{th("title")}</h2>
      <ol className="flex flex-col">
        {edits.map(({ e, i, rows }) => (
          <TimelineRow
            key={i}
            at={new Date(e.at)}
            title={th("edited")}
            by={e.byName}
            facts={[]}
            details={
              <dl className="tabular mt-1.5 flex flex-col divide-y divide-chestnut/15 border-t border-chestnut/15 text-sm">
                {rows.map((row) =>
                  "group" in row ? (
                    <p key={row.key} className="pt-2 font-semibold">
                      {row.group}
                    </p>
                  ) : (
                    <ChangeLine
                      key={row.key}
                      row={{ key: row.key, label: row.label, old: row.old === "" || row.old === "—" ? undefined : row.old, now: row.now }}
                      className="py-2"
                    />
                  ),
                )}
              </dl>
            }
            locale={locale}
          />
        ))}
        <TimelineRow at={new Date(record.createdAt)} title={t("received")} by={record.createdByName} facts={[]} locale={locale} last />
      </ol>
    </section>
  );
}
