"use client";

import { IndianRupee, Pencil, Plus, QrCode, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { type BankMode } from "@repo/trpc/client";

import { BankRefField, ModeRows, refOkFor } from "../shared/bank-mode";
import { fieldRow, input, pickRow, pickRowTwo } from "../shared/form-basics";
import { PackBar } from "../shared/pack-bar";
import { PlacePicker } from "../shared/place-picker";
import { UpiQr } from "../shared/upi-qr";
import { useSaleEntry } from "./state";

// where a cash sale's money came in (cash, a bank account), as a table: Source, Received and Actions (the pen, and the QR
// code for an account by UPI). + Source, while some is still to be received, adds one in a popup; a tap on a row changes it
export function SourcesTable() {
  const e = useSaleEntry();
  const { t, tried, received, gridTotal, gridPlaces, qrItems, upiIdsOf } = e;
  const tr = useTranslations("transactions.receipt");
  const tp = useTranslations("transactions.payment.form");
  // the popup: a new source, or the one being changed; and the account whose QR code is open
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);

  const rows = gridPlaces.filter((p) => p.amount > 0);
  const left = Math.max(0, Math.round((received - gridTotal) * 100) / 100);
  const canAdd = left > 0 && rows.length < gridPlaces.length;
  const qr = qrItems.find((q) => q.key === qrFor) ?? null;

  // a source taken out: its amount and how it came in go (its reference is asked again with them)
  function clear(id: string) {
    e.setGridText(id, "");
    e.setGridMode(id, null);
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 pt-1">
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-1 border-b border-chestnut/15 text-sm">
        <li className="col-span-4 grid grid-cols-subgrid border-b border-chestnut/15 pb-1 text-xs font-semibold">
          <span className="opacity-60">{tr("source")}</span>
          <span className="pr-1 text-right opacity-60">{t("packBar.received")}</span>
          <span className="col-span-2 text-center opacity-60">{t("anyBrand.actions")}</span>
        </li>
        {rows.length === 0 && <li className="col-span-4 py-4 text-center opacity-70">{t("sources.none")}</li>}
        {rows.map((p) => {
          // (its account lost its UPI ID since it was added)
          const bad = tried && p.id !== "cash" && (p.mode === null || (p.mode === "upi" && upiIdsOf(p.id).length === 0));
          return (
            <li key={p.id} className="col-span-4 grid grid-cols-subgrid items-center py-1.5 [&+&]:border-t [&+&]:border-chestnut/15">
              <button
                type="button"
                onClick={() => setEditing({ id: p.id })}
                aria-label={`${t("change")}: ${p.name} ${p.sub ?? ""} ${rupees(p.amount)}`}
                aria-haspopup="dialog"
                aria-invalid={bad || undefined}
                className={cn("col-span-2 grid min-h-12 grid-cols-subgrid items-center rounded-control text-left transition-colors hover:bg-chestnut/[0.06]", bad && "text-danger")}
              >
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{p.name}</span>
                  {p.sub && (
                    <span className="tabular flex flex-wrap gap-x-2 text-xs opacity-70">
                      <span>{p.sub}</span>
                      {p.mode && <span>{tp(`modes.${p.mode}`)}</span>}
                    </span>
                  )}
                </span>
                <span className="tabular whitespace-nowrap pr-1 text-right font-heading text-lg font-bold">{rupees(p.amount)}</span>
              </button>
              <button type="button" onClick={() => setEditing({ id: p.id })} aria-label={`${t("change")}: ${p.name}`} title={t("change")} aria-haspopup="dialog" className={`${ICON_BUTTON} size-10`}>
                <Pencil className="size-4" aria-hidden />
              </button>
              {qrItems.some((q) => q.key === p.id) && (
                <button type="button" onClick={() => setQrFor(p.id)} aria-label={`${tp("qrCode")}: ${p.name}`} aria-haspopup="dialog" title={tp("qrCode")} className={`${ICON_BUTTON} size-10`}>
                  <QrCode className="size-4" aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* red once Next was tapped with some still to be received */}
      {canAdd && (
        <button
          type="button"
          onClick={() => setEditing({ id: null })}
          aria-haspopup="dialog"
          aria-invalid={tried || undefined}
          className={cn(ADD_ON_IVORY, "sm:w-full", tried && "border-danger text-danger")}
        >
          <Plus className="size-4" aria-hidden /> {tr("source")}
        </button>
      )}

      {editing && <SourcePopup id={editing.id} left={left} clear={clear} onClose={() => setEditing(null)} />}

      {/* an account's UPI QR code for its amount */}
      {qr && (
        <Sheet popup dismissible open title={qr.title} closeLabel={t("close")} onClose={() => setQrFor(null)}>
          <div className="overflow-y-auto px-5 py-5">
            <UpiQr upiIds={qr.upiIds} payee={qr.payee} amount={qr.amount} note={qr.note} />
          </div>
        </Sheet>
      )}
    </div>
  );
}

// a source added or changed: the place, how much came into it (never more than what's left), then for an
// account how it came in, by UPI the QR code for the amount, and its reference. Nothing is filled in to start with. Nothing changes in the table until Save
function SourcePopup({
  id,
  left,
  clear,
  onClose,
}: {
  // the one being changed; null: a new one
  id: string | null;
  // what's still to be received, as the table has it
  left: number;
  clear: (id: string) => void;
  onClose: () => void;
}) {
  const e = useSaleEntry();
  const { t, gridPlaces, refs, upiIdsOf } = e;
  const tr = useTranslations("transactions.receipt");
  const tf = useTranslations("transactions.receipt.form");
  const was = gridPlaces.find((p) => p.id === id) ?? null;
  const [placeId, setPlaceId] = useState(id);
  const [text, setText] = useState(was?.text ?? "");
  const [mode, setMode] = useState<BankMode | null>(was?.mode ?? null);
  const [ref, setRef] = useState(was?.mode && refs[was.id]?.mode === was.mode ? refs[was.id]!.text : "");
  const [refLeft, setRefLeft] = useState(false);
  // Save tapped with something missing: it shows in red
  const [tried, setTried] = useState(false);
  // why the amount was cut to what's left
  const [capped, setCapped] = useState<number | null>(null);

  // the places not in the table yet, and the one being changed
  const places = gridPlaces.filter((p) => p.id === id || p.amount === 0);
  const place = places.find((p) => p.id === placeId) ?? null;
  const isBank = !!place && place.id !== "cash";
  const most = Math.round((left + (was?.amount ?? 0)) * 100) / 100;
  const amount = Number(text) || 0;
  const noUpi = isBank && mode === "upi" && upiIdsOf(place.id).length === 0;
  const missing = !place ? t("sources.pick") : amount <= 0 ? t("missing.received") : null;

  function save() {
    setTried(true);
    if (!place || missing || (isBank && (!mode || noUpi || !refOkFor(mode, ref)))) return;
    if (id && id !== place.id) clear(id);
    e.setGridText(place.id, String(amount));
    e.setGridMode(place.id, isBank ? mode : null);
    if (isBank) e.setRefs((all) => ({ ...all, [place.id]: { mode: mode!, text: ref } }));
    onClose();
  }

  return (
    <Sheet
      popup
      open
      title={t(id ? "sources.edit" : "sources.add")}
      closeLabel={t("close")}
      onClose={onClose}
      // one in the table: a bin beside the ✕, taking it out
      actions={
        id && (
          <>
            <button
              type="button"
              onClick={() => {
                clear(id);
                onClose();
              }}
              aria-label={t("remove")}
              title={t("remove")}
              className={`${ICON_BUTTON} p-2 text-danger`}
            >
              <Trash2 className="size-5" aria-hidden />
            </button>
            <button type="button" onClick={onClose} aria-label={t("close")} className={`${ICON_BUTTON} p-2`}>
              <X className="size-5" aria-hidden />
            </button>
          </>
        )
      }
    >
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          save();
        }}
        noValidate
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* what the other sources leave to be received (the same whatever is typed here), then Received / Remaining with
            the amount typed counted in; both stay in view while the fields scroll */}
        <div className="flex shrink-0 flex-col gap-1 px-5 pt-3">
          <div className={fieldRow}>
            <span>{t("toReceiveOnly")}</span>
            <span className="tabular flex min-h-11 items-center justify-end font-heading text-xl font-bold">{rupees(most)}</span>
          </div>
          <PackBar way="money" total={e.received} added={Math.round((e.received - most + amount) * 100) / 100} totalLabel={t("toReceiveOnly")} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5 [&_input]:text-right">
          <div className={place?.sub ? pickRowTwo : pickRow}>
            <span>
              {tr("source")}
              <RequiredMark />
            </span>
            <PlacePicker
              quiet
              bare
              alignEnd
              label={tr("source")}
              places={places.map((p) => ({ id: p.id, name: p.name, sub: p.sub ?? undefined, disabled: false }))}
              value={placeId}
              invalid={tried && !place}
              // another place: everything under it starts again, empty
              onPick={(next) => {
                setPlaceId(next);
                setText("");
                setCapped(null);
                setTried(false);
                setMode(null);
                setRef("");
                setRefLeft(false);
              }}
            />
          </div>
          <label className={fieldRow}>
            <span>
              {t("packBar.received")}
              <RequiredMark />
            </span>
            <span className={cn("relative block", amount > 0 && "text-ivory")}>
              <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2" aria-hidden />
              <NumberInput
                value={text}
                onChange={(v) => {
                  setCapped(null);
                  setText(v);
                }}
                onCapped={setCapped}
                decimals={2}
                maxDigits={13}
                max={most}
                placeholder="0"
                aria-invalid={(tried && amount <= 0) || undefined}
                className={cn(
                  input(tried && amount <= 0),
                  "tabular min-h-11 pl-10 font-heading text-xl font-bold",
                  amount > 0 && "bg-chestnut text-ivory caret-ivory shadow-none",
                )}
              />
            </span>
            {capped !== null && (
              <FieldMessage tone="warning" className="mt-0">
                {tf("capLeft", { amount: rupees(capped) })}
              </FieldMessage>
            )}
          </label>
          {isBank && (
            <div className={pickRow}>
              <ModeRows
                alignEnd
                label={tf("receivedBy")}
                missing={tf("pickMode")}
                mode={mode}
                tried={tried}
                onPick={(m) => {
                  setMode(m);
                  setRef("");
                  setRefLeft(false);
                }}
              />
              {noUpi && <FieldMessage className="mt-0">{t("noUpi")}</FieldMessage>}
            </div>
          )}
          {/* by UPI, once there's an amount: the UPI ID and its QR code, right under how it came in */}
          {isBank && mode === "upi" && !noUpi && amount > 0 && (
            <UpiQr
              key={place.id}
              upiIds={upiIdsOf(place.id)}
              payee={e.banks.find((b) => b.id === place.id)?.accountHolderName ?? ""}
              amount={amount}
              idAsRow
              codeCentered
              idLabel={tf("upiId")}
            />
          )}
          {isBank && mode && !noUpi && (
            <BankRefField plain row mode={mode} text={ref} onText={setRef} left={refLeft} onLeave={() => setRefLeft(true)} tried={tried} />
          )}
        </div>
        {/* Save, always tappable; what's missing under it */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={false} keepFocus>
            {t("saveLine")}
          </SubmitButton>
          {tried && missing && <FieldMessage className="mt-0">{missing}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
