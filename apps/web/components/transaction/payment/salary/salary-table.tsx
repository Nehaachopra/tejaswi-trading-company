"use client";

import { CircleAlert, Pencil } from "lucide-react";

import { PartyEdit } from "~/components/account/party/party-sheet";
import { NumberInput } from "~/components/ui/number-input";
import { Switch } from "~/components/ui/switch";
import { rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { input } from "../../shared/form-basics";
import { useSalaryEntry, type SalaryEntryState } from "./state";

type Row = SalaryEntryState["table"][number];

// money columns carry ₹ in their heading, so the figures under them go without it
const inRupees = (label: string) => `${label} (₹)`;
const amount = (n: number) => rupees(n).replace(/^₹\s*/, "");

const nameOf = (r: Row) => r.employee.shortName ?? titleCase(r.employee.name.toLowerCase());

// a salary: every employee owed a month, all ticked to start with, each paying all its months owed; untick whom not to
// pay, change the months (oldest owed first). Each row: the name with Edit (their details changed right here), pay a
// month, the months owed, the months, the advance taken back in them, and the total; the grand total under it all.
// A table on wider screens, a card a row on the phone (each column's name left, its value right)
export function SalaryTable() {
  const {
    t,
    table,
    lines,
    value,
    available,
    setAll,
    editingId,
    setEditingId,
    refreshEmployees,
    tried,
    isEdit,
  } = useSalaryEntry();
  // what cash and the bank accounts hold together, and whether the ticked salaries come to more (the admin only:
  // staff see no balances)
  const held = Number.isFinite(available) ? available : null;
  const short = held !== null && value > held;
  if (table.length === 0) return <p className="text-sm">{t("nothingOwed")}</p>;
  const allOn = table.every((r) => r.on);
  const editingRow = table.find((r) => r.employee.employeeId === editingId);
  return (
    <div className="flex flex-col gap-3">
      {/* wider screens: the table */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm tabular">
          <thead>
            <tr className="border-b border-chestnut/20 text-xs font-semibold [&>th]:px-2 [&>th]:py-2 [&>th]:text-right">
              <th className="w-8 !text-left">
                {!isEdit && (
                  <input
                    type="checkbox"
                    checked={allOn}
                    onChange={(e) => setAll(e.target.checked)}
                    aria-label={t("table.all")}
                    className="size-4.5 accent-chestnut"
                  />
                )}
              </th>
              <th className="!text-left">{t("employee")}</th>
              <th>{inRupees(t("table.payPerMonth"))}</th>
              <th>{t("table.monthsOwed")}</th>
              <th>{t("table.months")}</th>
              <th>{inRupees(t("table.advance"))}</th>
              <th>{inRupees(t("table.total"))}</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => (
              <tr
                key={r.employee.employeeId}
                className={cn(
                  "border-b border-chestnut/10 transition-colors [&>td]:px-2 [&>td]:py-2 [&>td]:text-right",
                  r.on && "bg-chestnut/8",
                )}
              >
                <td className="!text-left">
                  <Tick row={r} />
                </td>
                <td className="!text-left">
                  <span className="font-semibold">{nameOf(r)}</span>
                  <EditButton row={r} />
                </td>
                <Dim on={r.on}>{amount(r.employee.monthlySalary)}</Dim>
                <Dim on={r.on}>{r.employee.owed.length}</Dim>
                <td className={cn(!r.on && "opacity-40")}>
                  <Months row={r} />
                </td>
                <td className={cn(!r.on && "opacity-40")}>
                  <span className="flex items-center justify-between gap-3">
                    <TakeBack row={r} />
                    <Advance row={r} />
                  </span>
                </td>
                <Dim on={r.on} strong>
                  {amount(r.total)}
                </Dim>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* wider screens: the total under the table, at its right, in the payment's row look */}
      <div className="hidden sm:ml-auto sm:block sm:w-[calc(50%-1.5rem)]">
        <TotalRows held={held} short={short} />
      </div>

      {/* the phone: a card a row */}
      <div className="flex flex-col gap-2.5 sm:hidden">
        {!isEdit && (
          <label className="flex items-center gap-2.5 text-sm font-semibold">
            <input
              type="checkbox"
              checked={allOn}
              onChange={(e) => setAll(e.target.checked)}
              className="size-4.5 accent-chestnut"
            />
            {t("table.all")}
          </label>
        )}
        {table.map((r) => (
          <div
            key={r.employee.employeeId}
            className={cn(
              "flex flex-col rounded-control px-3.5 py-2.5 text-sm tabular shadow-[0_0_5px_0] shadow-chestnut/25 transition-colors",
              r.on && "bg-chestnut/8",
            )}
          >
            <div className="flex items-center justify-between gap-3 border-b border-chestnut/15 pb-2">
              <label className="flex min-w-0 items-center gap-2.5 font-semibold">
                <Tick row={r} />
                <span className="truncate">{nameOf(r)}</span>
              </label>
              <EditButton row={r} />
            </div>
            <div className={cn("flex flex-col", !r.on && "opacity-40")}>
              <Line label={inRupees(t("table.payPerMonth"))}>
                {amount(r.employee.monthlySalary)}
              </Line>
              <Line label={t("table.monthsOwed")}>{r.employee.owed.length}</Line>
              <Line label={t("table.months")}>
                <Months row={r} />
              </Line>
              <Line label={inRupees(t("table.advance"))} beside={<TakeBack row={r} />}>
                <Advance row={r} />
              </Line>
              <Line label={inRupees(t("table.total"))} strong>
                {amount(r.total)}
              </Line>
            </div>
          </div>
        ))}
        {/* the total and what cash + bank hold: stuck just above the bottom bar while the rows scroll under it, on the card's
            ivory edge to edge, so it's always in view */}
        <div className="sticky bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-10 -mx-4 flex flex-col gap-2.5 bg-ivory px-4 pb-3 pt-2 shadow-[0_-6px_8px_-6px] shadow-chestnut/25">
          <TotalRows held={held} short={short} />
        </div>
      </div>

      {tried && lines.length === 0 && (
        <p className="text-sm text-danger">{t("missing.employees")}</p>
      )}

      {/* the employee's details changed right here; the table then shows the new pay */}
      {editingRow && (
        <PartyEdit
          rows
          partyId={editingRow.employee.partyId}
          onCancel={() => setEditingId(null)}
          onSaved={() => {
            setEditingId(null);
            refreshEmployees();
          }}
        />
      )}
    </div>
  );
}

// the total, as a payment's To pay: its name left, the figure in the chestnut box (55%, as the stage's rows); then what
// cash and the banks hold (the admin only: staff see no balances), the balance after the salaries, and in red under it
// all when they come to more than there is
function TotalRows({ held, short }: { held: number | null; short: boolean }) {
  const { t, value } = useSalaryEntry();
  return (
    <div className="tabular flex flex-col gap-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex min-h-11 min-w-0 flex-1 items-center text-sm font-semibold">
          {t("table.total")}
        </span>
        <span className="flex min-h-14 w-[55%] shrink-0 items-center justify-end break-all rounded-control bg-chestnut px-4 pt-1 font-heading text-2xl font-bold leading-none text-ivory">
          {rupees(value)}
        </span>
      </div>
      {held !== null && (
        <>
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex min-h-11 min-w-0 flex-1 items-center text-sm">
              {t("heldBar")}
            </span>
            <span className="w-[55%] shrink-0 pr-4 text-right text-base font-semibold">
              {rupees(held)}
            </span>
          </div>
          {/* what's left after the salaries, under a line: green while there's enough, red (taken off) when short */}
          <div
            className={cn(
              "flex min-w-0 items-center gap-2 border-t border-chestnut/30 pt-1",
              short ? "text-danger" : "text-success",
            )}
          >
            <span className="flex min-h-11 min-w-0 flex-1 items-center text-sm font-semibold">
              {t("heldBalance")}
            </span>
            <span className="w-[55%] shrink-0 pr-4 text-right text-base font-bold">
              {short ? "− " : ""}
              {rupees(Math.abs(Math.round((held - value) * 100) / 100))}
            </span>
          </div>
          {short && (
            <p
              role="alert"
              className="ml-auto flex w-[55%] items-start gap-1.5 text-sm font-medium text-danger"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {t("heldShort", { amount: rupees(Math.round((value - held) * 100) / 100) })}
              </span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ticked: paid in this save
function Tick({ row }: { row: Row }) {
  const { setRow, isEdit } = useSalaryEntry();
  // an edit: its one employee, paid as saved
  if (isEdit) return null;
  return (
    <input
      type="checkbox"
      checked={row.on}
      onChange={(e) => setRow(row.employee.employeeId, { on: e.target.checked })}
      aria-label={row.employee.name}
      className="size-4.5 shrink-0 accent-chestnut"
    />
  );
}

// opens (or closes) the employee's details
function EditButton({ row }: { row: Row }) {
  const { t, editingId, setEditingId } = useSalaryEntry();
  const id = row.employee.employeeId;
  return (
    <button
      type="button"
      onClick={() => setEditingId(editingId === id ? null : id)}
      aria-label={t("table.edit")}
      title={t("table.edit")}
      aria-pressed={editingId === id}
      className="ml-1.5 inline-grid size-7 shrink-0 place-items-center rounded-full align-middle hover:bg-chestnut/10 aria-pressed:bg-chestnut/15"
    >
      <Pencil className="size-3.5" aria-hidden />
    </button>
  );
}

// the months it pays: at least one, never more than are owed
function Months({ row }: { row: Row }) {
  const { setRow, isEdit } = useSalaryEntry();
  const owed = row.employee.owed.length;
  // an edit: the months as saved
  if (isEdit) return <span className="block text-right font-semibold">{row.months}</span>;
  return (
    <NumberInput
      value={row.months}
      onChange={(v) =>
        setRow(row.employee.employeeId, {
          months: v === "" ? "" : String(Math.min(Math.max(Number(v), 1), owed)),
        })
      }
      maxDigits={3}
      max={owed}
      disabled={!row.on}
      placeholder="--"
      className={cn(input(false), "ml-auto w-16 py-1.5 text-center tabular")}
    />
  );
}

// the advance they owe back, in red; its switch (TakeBack) on, it's taken back from this payment (all of it, up to what
// the months come to); off (to start with), it isn't. None owed: —
function Advance({ row }: { row: Row }) {
  return row.employee.advanceLeft <= 0 ? (
    <>—</>
  ) : (
    // taken back: a − before it, as it comes off the total
    <span className="text-danger">
      {row.take ? "− " : ""}
      {amount(row.employee.advanceLeft)}
    </span>
  );
}

// taking the advance back, as the TDS row's switch: by the Advance name (a phone's row), at the start of its cell (the
// table's), never beside the figure
function TakeBack({ row }: { row: Row }) {
  const { t, setRow, isEdit } = useSalaryEntry();
  // an edit: taken back or not as saved (the Advance cell's − says which)
  if (row.employee.advanceLeft <= 0 || isEdit) return null;
  return (
    <Switch
      small
      on={row.take}
      onFlip={(take) => setRow(row.employee.employeeId, { take })}
      label={t("table.takeBack")}
      disabled={!row.on}
    />
  );
}

// a table cell, faded when not ticked
function Dim({
  on,
  strong,
  children,
}: {
  on: boolean;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <td className={cn(!on && "opacity-40", strong && "font-heading text-base font-bold")}>
      {children}
    </td>
  );
}

// a phone row: the column's name left, its value right
function Line({
  label,
  beside,
  strong,
  children,
}: {
  label: string;
  // right by the name (the advance's take-back switch)
  beside?: React.ReactNode;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <p className="flex items-center justify-between gap-3 border-b border-chestnut/10 py-1.5 last:border-0">
      <span className="flex items-center gap-2.5 text-xs font-semibold">
        {label}
        {beside}
      </span>
      <span className={cn(strong && "font-heading text-base font-bold")}>{children}</span>
    </p>
  );
}
