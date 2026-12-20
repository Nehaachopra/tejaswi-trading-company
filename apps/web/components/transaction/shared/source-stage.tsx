"use client";

import { IndianRupee, Pencil, Plus, QrCode, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { rupees } from "~/lib/format";
import { cn } from "~/lib/utils";
import { type BankMode, type UpiApp } from "@repo/trpc/client";

import { FixedBanner } from "./amount-banner";
import { BankRefField, ModeRows, refOkFor } from "./bank-mode";
import { type NewUpi, newUpiProblem, NewUpiRows } from "./new-upi-rows";
import { fieldRow, input, oneLineRow, pickRow, pickRowTwo } from "./form-basics";
import { PackBar } from "./pack-bar";
import { PlacePicker } from "./place-picker";
import type { QrItem } from "./qr-spot";
import { UpiQr } from "./upi-qr";
import type { GridPlace } from "./split-grid";

// what the Source stage needs: the amount, the places it can be in, and what a place by UPI needs (a sale: our account's
// UPI IDs; a purchase: the supplier's)
export type SourcesApi = {
  // money coming in (a sale), or going out (a purchase: never more than a place holds)
  way: "received" | "paid";
  // To receive or To pay, and how much of it has a source so far
  amountLabel: string;
  amount: number;
  placed: number;
  // Received by or Paid by, what's said when it isn't picked, and when there's no amount
  modeLabel: string;
  modeMissing: string;
  amountMissing: string;
  // cash and every account, each with its part
  places: GridPlace[];
  refOf: (id: string, mode: BankMode) => string;
  // an account's UPI QR codes, opened from its row
  qrItems: QrItem[];
  tried: boolean;
  // an account that can't take it by UPI: why (under how it came in), nothing more asked
  noUpi: (id: string) => string | null;
  // its UPI part, once there's an amount (the QR code, a purchase's UPI ID too); and whether that ID is wrong
  upiPart: (id: string, amount: number, tried: boolean) => ReactNode;
  upiBad: boolean;
  // money coming into one of our accounts by UPI where it has no UPI ID (noUpi says so): the admin types one in the
  // popup, its QR made from it, added to the account with the transaction (`taken`: another account has it; `payee`:
  // the account's holder, for the QR). Not given, or staff: noUpi's words alone
  newUpi?: { can: boolean; taken: (accountId: string, upiId: string) => boolean; payee: (accountId: string) => string };
  // only read (an edited receipt: where it came in stays as saved): no pen, no + Source, a row opens nothing
  locked?: boolean;
  put: (id: string, part: { amount: number; mode: BankMode | null; ref: string; newUpi?: { upiId: string; provider: UpiApp } | null }) => void;
  clear: (id: string) => void;
};

// the Source stage of a cash sale and a cash purchase, after Payment (only when money moves): the amount as settled there, how
// much of it has a source so far, then the table of where it came in or went from. Half the card wide on a wider screen
// (beside: next to a sale's Payment, which shows the amount already: the whole width it's given, no amount row;
// otherwise half the card, the amount on top)
export function SourceStage({ api, beside = false }: { api: SourcesApi; beside?: boolean }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-5", !beside && "sm:w-[calc(50%-1.5rem)]")}>
      {!beside && <FixedBanner noSlot label={api.amountLabel} amount={api.amount} />}
      {/* beside a sale's Payment: the treasury door beside the bar */}
      <PackBar way={barWay(api)} total={api.amount} added={api.placed} totalLabel={api.amountLabel} door={beside ? "treasury" : undefined} />
      <SourcesTable api={api} treasury={beside} />
    </div>
  );
}
const barWay = (api: SourcesApi) => (api.way === "paid" ? "paid" : "money");

// where the money came in or went from (cash, a bank account), as a table: Source, Received or Paid, and Actions (the pen,
// and the QR code for an account by UPI). + Source, while some is left, adds one in a popup; a tap on a row changes it
// treasury: the popup's bar gets the door too, as the stage's has it (a sale)
function SourcesTable({ api, treasury }: { api: SourcesApi; treasury: boolean }) {
  const t = useTranslations("transactions.sale");
  const { tried, places, qrItems } = api;
  const tr = useTranslations("transactions.receipt");
  const tp = useTranslations("transactions.payment.form");
  // the popup: a new source, or the one being changed; and the account whose QR code is open
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);

  const rows = places.filter((p) => p.amount > 0);
  const left = Math.max(0, Math.round((api.amount - api.placed) * 100) / 100);
  const canAdd = !api.locked && left > 0 && rows.length < places.length;
  const qr = qrItems.find((q) => q.key === qrFor) ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-3 pt-1">
      <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-1 border-b border-chestnut/15 text-sm">
        <li className="col-span-4 grid grid-cols-subgrid border-b border-chestnut/15 pb-1 text-xs font-semibold">
          <span className="opacity-60">{tr("source")}</span>
          <span className="pr-1 text-right opacity-60">{t(`packBar.${api.way}`)}</span>
          <span className="col-span-2 text-center opacity-60">{t("anyBrand.actions")}</span>
        </li>
        {rows.length === 0 && <li className="col-span-4 py-4 text-center opacity-70">{t(api.way === "paid" ? "sources.nonePaid" : "sources.none")}</li>}
        {rows.map((p) => {
          // (its account lost its UPI ID since it was added, or the supplier's was made wrong)
          const bad = tried && p.id !== "cash" && (p.mode === null || (p.mode === "upi" && (!!api.noUpi(p.id) || api.upiBad)));
          return (
            <li key={p.id} className="col-span-4 grid grid-cols-subgrid items-center py-1.5 [&+&]:border-t [&+&]:border-chestnut/15">
              <button
                type="button"
                onClick={() => setEditing({ id: p.id })}
                disabled={api.locked}
                aria-label={`${t("change")}: ${p.name} ${p.sub ?? ""} ${rupees(p.amount)}`}
                aria-haspopup="dialog"
                aria-invalid={bad || undefined}
                className={cn("col-span-2 grid min-h-12 grid-cols-subgrid items-center rounded-control text-left transition-colors", !api.locked && "hover:bg-chestnut/[0.06]", bad && "text-danger")}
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
              {api.locked ? <span /> : <button type="button" onClick={() => setEditing({ id: p.id })} aria-label={`${t("change")}: ${p.name}`} title={t("change")} aria-haspopup="dialog" className={`${ICON_BUTTON} size-10`}>
                <Pencil className="size-4" aria-hidden />
              </button>}
              {qrItems.some((q) => q.key === p.id) && (
                <button type="button" onClick={() => setQrFor(p.id)} aria-label={`${tp("qrCode")}: ${p.name}`} aria-haspopup="dialog" title={tp("qrCode")} className={`${ICON_BUTTON} size-10`}>
                  <QrCode className="size-4" aria-hidden />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* red once Next was tapped with some still left */}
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

      {editing && <SourcePopup api={api} id={editing.id} left={left} treasury={treasury} onClose={() => setEditing(null)} />}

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

// a source added or changed: the place (with what it holds, the admin's), how much came into it or goes from it (never more
// than what's left, nor than it holds when it's paid from), then for an account how, by UPI the QR code for the amount, and
// its reference. Nothing is filled in to start with. Nothing changes in the table until Save
function SourcePopup({
  api,
  id,
  left,
  treasury,
  onClose,
}: {
  api: SourcesApi;
  // the one being changed; null: a new one
  id: string | null;
  // what's left, as the table has it
  left: number;
  // the door beside the bar, as on the stage
  treasury: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("transactions.sale");
  const tr = useTranslations("transactions.receipt");
  const tf = useTranslations("transactions.receipt.form");
  const tp = useTranslations("transactions.payment.form");
  const paying = api.way === "paid";
  const was = api.places.find((p) => p.id === id) ?? null;
  const [placeId, setPlaceId] = useState(id);
  const [text, setText] = useState(was?.text ?? "");
  const [mode, setMode] = useState<BankMode | null>(was?.mode ?? null);
  const [ref, setRef] = useState(was?.mode ? api.refOf(was.id, was.mode) : "");
  const [refLeft, setRefLeft] = useState(false);
  // Save tapped with something missing: it shows in red
  const [tried, setTried] = useState(false);
  // why the amount was cut: to what's left, or to what the place holds
  const [capped, setCapped] = useState<number | null>(null);
  // a UPI ID typed for an account that has none (the admin's)
  const [upi, setUpi] = useState<NewUpi>({ upiId: "", app: null });

  // the places not in the table yet, and the one being changed
  const places = api.places.filter((p) => p.id === id || p.amount === 0);
  const place = places.find((p) => p.id === placeId) ?? null;
  const isBank = !!place && place.id !== "cash";
  const most = Math.round((left + (was?.amount ?? 0)) * 100) / 100;
  // paid from: never more than the place holds (not known to staff: the server checks)
  const held = paying ? (place?.held ?? null) : null;
  const limit = paying ? (place?.limit ?? null) : null;
  const cap = Math.min(most, held === null ? most : Math.max(0, held), limit === null ? most : Math.max(0, limit));
  const amount = Number(text) || 0;
  const lacksUpi = isBank && mode === "upi" ? api.noUpi(place.id) : null;
  // no UPI ID on the account: the admin types one here (then nothing is said against it); staff are told why
  const typingUpi = lacksUpi !== null && !!api.newUpi?.can;
  const noUpi = typingUpi ? null : lacksUpi;
  // (optional: one added in its card is already checked there)
  const typedUpi = typingUpi && place && newUpiProblem(upi, (u) => api.newUpi!.taken(place.id, u)) === null ? upi.upiId.trim() : null;
  const missing = !place ? t("sources.pick") : amount <= 0 ? api.amountMissing : null;

  function save() {
    setTried(true);
    if (!place || missing || (isBank && (!mode || noUpi || (mode === "upi" && api.upiBad) || !refOkFor(mode, ref)))) return;
    if (id && id !== place.id) api.clear(id);
    api.put(place.id, {
      amount,
      mode: isBank ? mode : null,
      ref: isBank ? ref : "",
      newUpi: typedUpi && upi.app ? { upiId: typedUpi, provider: upi.app } : null,
    });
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
                api.clear(id);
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
        {/* what the other sources leave (the same whatever is typed here), then Received (or Paid) / Remaining with
            the amount typed counted in; both stay in view while the fields scroll */}
        <div className="flex shrink-0 flex-col gap-1 px-5 pt-3">
          <FixedBanner noSlot plain label={api.amountLabel} amount={most} />
          <PackBar way={barWay(api)} total={api.amount} added={Math.round((api.amount - most + amount) * 100) / 100} totalLabel={api.amountLabel} door={treasury ? "treasury" : undefined} />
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
              places={places.map((p) => ({ id: p.id, name: p.name, sub: p.sub ?? undefined, hint: paying && p.held !== null ? rupees(p.held) : undefined, disabled: paying && p.held !== null && p.held <= 0 }))}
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
                setUpi({ upiId: "", app: null });
              }}
            />
          </div>
          {/* what it holds (the admin's) */}
          {held !== null && (
            <div className={oneLineRow}>
              <span>{tp("balance")}</span>
              <span className="tabular flex min-h-12 items-center justify-end px-3.5 text-base font-semibold">{rupees(held)}</span>
            </div>
          )}
          <label className={fieldRow}>
            <span>
              {t(`packBar.${api.way}`)}
              <RequiredMark />
            </span>
            <span className={cn("relative block", amount > 0 && "text-ivory")}>
              <IndianRupee className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2" aria-hidden />
              <NumberInput
                value={text}
                onChange={(v) => {
                  setCapped(null);
                  setText(v);
                  // back to no amount: Received by (or Paid by) and everything under it starts again
                  if (!(Number(v) > 0)) {
                    setMode(null);
                    setRef("");
                    setRefLeft(false);
                    setUpi({ upiId: "", app: null });
                  }
                }}
                onCapped={setCapped}
                decimals={2}
                maxDigits={13}
                max={cap}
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
                {paying ? tp(cap < most ? "capOnly" : "capLeft", { amount: rupees(capped) }) : tf("capLeft", { amount: rupees(capped) })}
              </FieldMessage>
            )}
          </label>
          {/* Received by (or Paid by): only once an amount is typed */}
          {isBank && amount > 0 && (
            <div className={pickRow}>
              <ModeRows
                alignEnd
                label={api.modeLabel}
                missing={api.modeMissing}
                mode={mode}
                tried={tried}
                onPick={(m) => {
                  setMode(m);
                  setRef("");
                  setRefLeft(false);
                  setUpi({ upiId: "", app: null });
                }}
              />
              {noUpi && <FieldMessage className="mt-0">{noUpi}</FieldMessage>}
            </div>
          )}
          {/* by UPI into an account with no UPI ID: the admin adds its app and ID in a card, then (with an amount) its QR code */}
          {typingUpi && place && <NewUpiRows value={upi} onChange={setUpi} taken={(u) => api.newUpi!.taken(place.id, u)} />}
          {typedUpi && amount > 0 && place && (
            <UpiQr key={typedUpi} upiIds={[typedUpi]} payee={api.newUpi!.payee(place.id)} amount={amount} hideId codeCentered />
          )}
          {/* by UPI, once there's an amount: the UPI ID and its QR code, right under how it came in */}
          {isBank && mode === "upi" && !noUpi && !typingUpi && amount > 0 && api.upiPart(place.id, amount, tried)}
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
