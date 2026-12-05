"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { needsCountLogin, useCountLogin } from "~/providers/count-login";
import { useResolveCount } from "~/providers/stock-count";

import { ProductImage, productTitle } from "../../product/products/product-tile";
import { fieldRow, REMARKS_MAX } from "../../transaction/shared/form-basics";
import { QuantityBox } from "../../transaction/shared/pack-parts";
import { PickMenu } from "../pick-menu";
import { type CountLine, linePack } from "./count-product";
import { CountLoginSheet } from "./login/count-login-sheet";

type Reason = "physical_damage" | "theft" | "sale_not_recorded" | "purchase_not_recorded" | "other";

// the reasons that can explain each side: a shortage, an excess
const SHORT: Reason[] = ["physical_damage", "theft", "sale_not_recorded", "other"];
const OVER: Reason[] = ["purchase_not_recorded", "other"];

// resolving one mismatch (the admin), as a popup: the product as a sale's product details card shows it, then a Basis |
// Quantity table (App, Counted, Difference), then the rows Reason (only those that fit a shortage or an excess),
// Quantity (damage, theft or other: how many of what's left, all of it until lowered) and Remark (optional).
// Each part is resolved on its own, in any order, until all of it is. Damage, theft or
// other resolve it at once; a sale or purchase not recorded goes on to record it, which resolves it when saved
export function ResolveSheet({ line, onClose }: { line: CountLine | null; onClose: () => void }) {
  const t = useTranslations("stock.count");
  const router = useRouter();
  const { resolve, resolving, refresh } = useResolveCount();
  // resolving needs the stock count login: asked first when nobody is signed in to it on this device
  const { counter, loading: checking } = useCountLogin();
  const [reason, setReason] = useState<Reason | null>(null);
  const [remarks, setRemarks] = useState("");
  // damage, theft or other: how many of what's left (all of it until lowered)
  const [qty, setQty] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // each time it opens, start empty (Quantity: all that's left)
  const left = line?.left ?? 0;
  useEffect(() => {
    setReason(null);
    setRemarks("");
    setQty(left > 0 ? String(left) : "");
    setTried(false);
    setError(null);
  }, [line?.id, left]);

  const diff = line ? line.countedQuantity - line.systemQuantity : 0;
  const reasons = diff < 0 ? SHORT : OVER;

  // a sale or purchase asks its own quantity; the others say how many they explain here
  const asksQty = !!reason && reason !== "sale_not_recorded" && reason !== "purchase_not_recorded";
  const qtyN = Number(qty) || 0;
  const qtyMissing = asksQty && (qtyN < 1 || qtyN > (line?.left ?? 0));
  const bad = { reason: tried && !reason, quantity: tried && qtyMissing };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!line || !reason || qtyMissing) return;
    try {
      const done = await resolve({
        id: line.id,
        reason,
        quantity: asksQty ? qtyN : null,
        remarks: remarks.trim() || null,
      });
      refresh();
      onClose();
      // a sale or purchase not recorded: on to record it, which resolves this line when saved
      if (done.recordNext) router.push(`/transaction/${done.recordNext}?countLine=${line.id}`);
      else toast.success(t("resolvedToast"));
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      setError(
        t(
          `errors.${code === undefined ? "network" : needsCountLogin(err) ? "login" : code === "CONFLICT" ? "counting" : code === "PRECONDITION_FAILED" ? "precondition" : "failed"}`,
        ),
      );
      refresh();
    }
  }

  const pack = line ? linePack(line) : null;
  const title = line ? productTitle({ brand: line.brand ?? "", name: line.name }) : "";
  const kind = line
    ? [line.categoryName, line.subCategoryName]
        .filter(Boolean)
        .map((v) => titleCase(v!))
        .join(" | ")
    : "";

  return (
    <>
      <CountLoginSheet open={!!line && !checking && !counter} onClose={onClose} />
      <Sheet
        popup
        open={!!line && !!counter}
        title={t("resolveTitle")}
        closeLabel={t("close")}
        onClose={onClose}
      >
        {line && (
          <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
              {/* the product as a sale's product details card shows it: the pack chip,
                then the photo on the left with the name and category | sub-category beside it, level with its top */}
              <div className="flex min-w-0 flex-col gap-2">
                {pack && (
                  <span className="tabular inline-flex min-h-8 w-fit items-center rounded-control border border-chestnut bg-chestnut px-2.5 text-xs font-semibold text-ivory">
                    {pack}
                  </span>
                )}
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
                  <ProductImage
                    group={{ brand: line.brand ?? "" }}
                    imageUrl={line.imageUrl}
                    className="size-24 shrink-0 [&_span]:text-2xl"
                  />
                  <div className="min-w-0">
                    <p className="break-words font-heading text-base font-bold leading-6">
                      {title}
                    </p>
                    <p className="truncate text-xs opacity-70">{kind}</p>
                  </div>
                </div>
              </div>

              {/* the figures as a table, Basis | Quantity, headed as the product details card's: App, Counted, then under a
                line the Difference (green at 0, red otherwise) */}
              <div className="tabular grid grid-cols-[minmax(4.5rem,1fr)_8rem] items-center gap-x-3 gap-y-3 text-sm">
                <span className="text-xs font-semibold opacity-60">{t("basis")}</span>
                <span className="text-right text-xs font-semibold opacity-60">{t("quantity")}</span>
                <div className="col-span-full -my-1 border-t border-chestnut/15" />
                <span>{t("app")}</span>
                <span className="text-right font-heading text-lg font-bold">
                  {line.systemQuantity.toLocaleString("en-IN")}
                </span>
                <span>{t("counted")}</span>
                <span className="text-right font-heading text-lg font-bold">
                  {line.countedQuantity.toLocaleString("en-IN")}
                </span>
                <div className="col-span-full -my-1 border-t border-chestnut/15" />
                <span>{t("difference")}</span>
                <span
                  className={cn(
                    "text-right font-heading text-lg font-bold",
                    diff === 0 ? "text-success" : "text-danger",
                  )}
                >
                  {diff > 0 ? "+" : diff < 0 ? "−" : ""}
                  {Math.abs(diff).toLocaleString("en-IN")}
                </span>
                {/* some cleared already (a sale or purchase): what's left to resolve */}
                {line.left !== Math.abs(diff) && (
                  <>
                    <span>{t("left")}</span>
                    <span className="text-right font-heading text-lg font-bold">
                      {line.left.toLocaleString("en-IN")}
                    </span>
                  </>
                )}
              </div>

              {/* why it differs: only the reasons that fit (the list opens in place) */}
              <div className={fieldRow}>
                <span>{t("reason")}</span>
                <PickMenu
                  label={t("reason")}
                  current={reason ? t(`reasons.${reason}`) : t("pickReason")}
                  options={reasons.map((r) => ({ id: r, name: t(`reasons.${r}`) }))}
                  picked={reason}
                  inFlow
                  onPick={(r) => {
                    setError(null);
                    setReason(r);
                  }}
                  invalid={bad.reason}
                />
                {bad.reason && <FieldMessage className="mt-0">{t("errors.reason")}</FieldMessage>}
              </div>

              {/* damage, theft or other: how many of what's left it explains (the rest stays to resolve another way);
                not asked when only 1 is left (it's that 1) */}
              {asksQty && line.left > 1 && (
                <div className={fieldRow}>
                  <span>
                    {t("quantity")}
                    <RequiredMark />
                  </span>
                  <QuantityBox
                    value={qty}
                    max={line.left}
                    maxDigits={7}
                    label={t("quantity")}
                    invalid={bad.quantity}
                    onChange={setQty}
                  />
                </div>
              )}

              {/* a remark, optional */}
              <label className={fieldRow}>
                <span>{t("remark")}</span>
                <input
                  value={remarks}
                  maxLength={REMARKS_MAX}
                  onChange={(e) => setRemarks(e.target.value)}
                  className={cn("min-h-11 w-full min-w-0 px-3 text-base", fieldClass(false))}
                />
              </label>
            </div>

            {/* Resolve, and the one line saying what's wrong under it */}
            <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
              <SubmitButton busy={resolving}>
                {reason === "sale_not_recorded"
                  ? t("toSale")
                  : reason === "purchase_not_recorded"
                    ? t("toPurchase")
                    : t("resolve")}
              </SubmitButton>
              {(bad.reason || bad.quantity) && !error && (
                <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>
              )}
              {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
            </footer>
          </form>
        )}
      </Sheet>
    </>
  );
}
