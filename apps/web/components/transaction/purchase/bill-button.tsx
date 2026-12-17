"use client";

import { FileText, Receipt, RefreshCw, Trash2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";
import { useAttachBill } from "~/providers/purchase";

import { fieldRow, input } from "../shared/form-basics";
import { BILL_ACCEPT, isPdf, uploadBill } from "./bill-attach";
import { BILL_NUMBER_MAX, billNumberOk } from "./state";

// a purchase's bill on its History page: Add bill (chestnut) while none is attached, View bill once one is. Add bill
// opens the popup and the file chooser at once; the photo or PDF picked shows in the popup. Under it, side by side:
// Delete (the saved bill taken off at once), Replace (the file chooser again) and Save (the bill shown kept on the
// purchase); never in its Edits log, and closed without either, the bill stays as it was. Edited after its bill was
// attached (`askUpdated`): Add updated bill beside View bill, opening the popup and the file chooser as Add bill does.
// The bill number (required) shows under the bill once it's in the popup, and saves with it.
// Without `canChange` (staff, or a cancelled purchase) only View bill, with nothing to change
export function BillButton({
  id,
  url,
  number,
  canChange,
  askUpdated,
  className,
}: {
  id: string;
  url: string | null;
  // the supplier's bill number as saved (none: Bill pending)
  number: string | null;
  canChange: boolean;
  askUpdated: boolean;
  // View bill's look (the head's other buttons)
  className: string;
}) {
  const t = useTranslations("transactions.purchase.record");
  const tp = useTranslations("transactions.purchase");
  const save = useAttachBill();
  const file = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // what the popup shows: the saved bill as it opens, then what's picked or removed, till Save
  const [draft, setDraft] = useState<string | null>(url);
  // the bill number typed (the saved one as it opens); Save with it empty: red, and why under Save
  const [typed, setTyped] = useState(number ?? "");
  const [numberMissing, setNumberMissing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // which of Delete and Save is saving: only that one shows its spinner
  const [pending, setPending] = useState<"delete" | "save" | null>(null);
  const busy = uploading || pending !== null;

  // the file chooser (from a tap, so the browser lets it open)
  const choose = () => file.current?.click();

  // the popup opened on the saved bill
  const show = () => {
    setDraft(url);
    setTyped(number ?? "");
    setNumberMissing(false);
    setFailed(null);
    setOpen(true);
  };

  // a photo or PDF picked: uploaded, shown in the popup (saved with Save)
  async function pick(f: File | undefined) {
    if (file.current) file.current.value = "";
    if (!f) return;
    setFailed(null);
    setUploading(true);
    let link: string;
    try {
      link = await uploadBill(f);
    } catch (e) {
      setUploading(false);
      return setFailed(
        tp(e instanceof Error && e.message === "tooBig" ? "billTooBig" : "billFailed"),
      );
    }
    setUploading(false);
    setDraft(link);
    // in place of a saved bill: the new one has its own number
    if (url) {
      setTyped("");
      setNumberMissing(false);
    }
  }

  // Save: the bill shown and its number kept on the purchase (nothing changed: it just closes)
  async function submit() {
    if (busy) return;
    setFailed(null);
    if (!billNumberOk(typed)) return setNumberMissing(true);
    setNumberMissing(false);
    if (draft !== url || typed !== (number ?? "")) {
      setPending("save");
      const why = await save.attach(id, draft, typed);
      setPending(null);
      if (why !== null) return setFailed(why || t("billSaveFailed"));
    }
    setOpen(false);
  }

  // Delete: the saved bill taken off the purchase at once
  async function remove() {
    if (busy) return;
    setFailed(null);
    setPending("delete");
    const why = await save.attach(id, null);
    setPending(null);
    if (why !== null) return setFailed(why || t("billSaveFailed"));
    setOpen(false);
  }

  if (!url && !canChange) return null;
  // the popup's buttons, side by side: Delete and Replace as wide as their words, Save taking the rest of the row
  const action =
    "flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-control px-4 text-sm font-semibold";
  return (
    <>
      <input
        ref={file}
        type="file"
        accept={BILL_ACCEPT}
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {url && (
        <button type="button" onClick={show} className={className}>
          <Receipt className="size-4" aria-hidden /> {t("viewBill")}
        </button>
      )}
      {/* Add bill (none yet) or Add updated bill (edited since): the popup and the file chooser at once */}
      {canChange && (!url || askUpdated) && (
        <button
          type="button"
          onClick={() => {
            show();
            choose();
          }}
          className={cn(className, "border-chestnut bg-chestnut text-ivory")}
        >
          <Upload className="size-4" aria-hidden /> {t(url ? "addUpdatedBill" : "addBill")}
        </button>
      )}

      <Sheet
        popup
        open={open}
        title={t("bill")}
        closeLabel={t("close")}
        onClose={() => setOpen(false)}
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
          {uploading ? (
            // uploading: the placeholder, waiting
            <p className="grid h-72 place-items-center rounded-control border border-dashed border-chestnut/40 text-sm">
              <span className="flex items-center gap-2">
                <Spinner className="size-4" /> {tp("billUploading")}
              </span>
            </p>
          ) : draft ? (
            // the bill: a photo whole, a PDF in its viewer (a phone that can't show one: its icon); a tap opens it
            <a
              href={draft}
              target="_blank"
              rel="noreferrer"
              aria-label={t("viewBill")}
              className="block overflow-hidden rounded-control border border-chestnut/25 bg-ivory"
            >
              {isPdf(draft) ? (
                <object
                  data={draft}
                  type="application/pdf"
                  className="pointer-events-none h-[60vh] w-full"
                >
                  <span className="grid h-72 place-items-center">
                    <span className="flex flex-col items-center gap-1 text-sm font-semibold">
                      <FileText className="size-10" aria-hidden /> PDF
                    </span>
                  </span>
                </object>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- a stored upload, already shrunk on the device
                <img src={draft} alt="" className="max-h-[60vh] w-full object-contain" />
              )}
            </a>
          ) : (
            // none yet: the placeholder, a tap opens the file chooser again
            <button
              type="button"
              onClick={choose}
              className="grid h-72 place-items-center rounded-control border border-dashed border-chestnut/40 hover:bg-chestnut/[0.04]"
            >
              <span className="flex flex-col items-center gap-2 text-sm font-semibold">
                <Upload className="size-6" aria-hidden /> {t("billPlaceholder")}
              </span>
            </button>
          )}
          {/* the bill number under the bill, once it's there: capital letters, digits, / and - only, as GST allows */}
          {canChange && draft && !uploading && (
            <label className={fieldRow}>
              <span>
                {tp("billNumber")}
                <RequiredMark />
              </span>
              <input
                value={typed}
                maxLength={BILL_NUMBER_MAX}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => {
                  setNumberMissing(false);
                  setTyped(
                    e.target.value
                      .toUpperCase()
                      .replace(/[^A-Z0-9/-]/g, "")
                      .slice(0, BILL_NUMBER_MAX),
                  );
                }}
                aria-invalid={numberMissing || undefined}
                className={cn(input(numberMissing), "tabular uppercase")}
              />
            </label>
          )}
          {/* at the bottom, once a bill is in the popup (uploaded): Delete (a saved bill), Replace and Save,
              side by side */}
          {canChange && draft && !uploading && (
            <div className="flex gap-2 border-t border-chestnut/15 pt-4">
              {url && (
                <button
                  type="button"
                  onClick={() => void remove()}
                  aria-busy={pending === "delete"}
                  className={cn(
                    action,
                    "border border-danger text-danger hover:bg-danger/[0.06] aria-busy:opacity-80",
                  )}
                >
                  {pending === "delete" ? (
                    <Spinner className="size-4" />
                  ) : (
                    <Trash2 className="size-4" aria-hidden />
                  )}{" "}
                  {t("deleteBill")}
                </button>
              )}
              <button
                type="button"
                onClick={choose}
                className={cn(
                  action,
                  "border border-chestnut text-chestnut hover:bg-chestnut/[0.06]",
                )}
              >
                <RefreshCw className="size-4" aria-hidden /> {t("replaceBill")}
              </button>
              <button
                type="button"
                // a tap brings back the words of a problem that had gone (data-recheck)
                data-recheck
                onClick={() => void submit()}
                aria-busy={pending === "save"}
                className={cn(
                  action,
                  "flex-1 bg-chestnut font-heading text-lg font-bold text-ivory aria-busy:opacity-80",
                )}
              >
                {pending === "save" && <Spinner className="size-4" />} {t("saveBill")}
              </button>
            </div>
          )}
          {/* why it didn't save (or upload), under Save */}
          {(numberMissing || failed) && (
            <FieldMessage className="mt-0">
              {numberMissing ? tp("missing.billNumber") : failed}
            </FieldMessage>
          )}
        </div>
      </Sheet>
    </>
  );
}
