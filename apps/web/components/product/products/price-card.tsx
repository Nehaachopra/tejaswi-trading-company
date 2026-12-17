"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { packLabel, rupees } from "~/lib/format";
import { FieldMessage } from "~/components/ui/field-message";
import { asField, parseAmount, unitsIn } from "~/lib/price";
import { cn } from "~/lib/utils";
import { useProductActions } from "~/providers/products";
import { ICON_BUTTON } from "~/components/ui/page-styles";

import { MoneyBox } from "../../transaction/shared/figures-table";
import { BreakupTable } from "./breakup-table";
import { categoryError } from "../categories/category-errors";
import { PackChips } from "./pack-chips";
import { PriceChart } from "./price-chart";
import { ProductHead } from "../../transaction/shared/product-details-card";
import type { ProductGroup } from "./product-tile";

const round2 = (v: number) => Math.round(v * 100) / 100;

// the profit (green) or loss (red) a unit or a pack, and under the pack's, its share of the cost
function Profit({ value, pct, loss }: { value: number; pct?: number | null; loss: boolean }) {
  return (
    <span
      className={cn(
        "tabular flex min-h-11 min-w-0 flex-col items-end justify-center whitespace-nowrap font-bold leading-tight",
        loss ? "text-danger" : "text-success",
      )}
    >
      {rupees(Math.abs(value))}
      {pct != null && <span className="text-xs font-semibold">{Math.abs(pct).toFixed(1)}%</span>}
    </span>
  );
}

// one product's card zoomed in over the dimmed page, to change one pack size's price. On top the pack size chips and
// ✕, the photo with brand | name and category | sub-category beside it (as the product details card), the last 5
// prices with a ₹ scale on the left, then the breakup Per unit | Per pack: Price + GST (a box in each, either fills
// in the other), the purchase price, and the profit or loss that price makes (green or red).
// Save price; a price below cost asks first. The ✕, a tap on the dim area or Escape closes it unsaved
export function PriceCard({
  group,
  packId,
  onPack,
  onClose,
}: {
  group: ProductGroup;
  packId: string;
  onPack: (productId: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("products.items");
  const { updatePrice, refreshList, refreshPrices } = useProductActions();
  const pack = group.packs.find((p) => p.productId === packId) ?? group.packs[0]!;
  const gst = pack.gstPercent ?? 0;
  const unit = t(`form.units.${pack.packSizeCode}`);
  const packName = packLabel(pack.packSize, pack.packSizeCode, pack.packCount);
  const units = unitsIn(pack);

  // the draft: a pack's price with GST, filled in from the saved price on open and on another pack size; a unit's
  // price with GST is held as typed while it's being typed (null: worked out from the pack's)
  const [price, setPrice] = useState("");
  const [unitTyped, setUnitTyped] = useState<string | null>(null);
  // Save tapped with no new price: the boxes red, the reason under Save
  const [tried, setTried] = useState(false);
  useEffect(() => {
    const saved = pack.priceAfterGst;
    setPrice(saved == null ? "" : asField(saved));
    setUnitTyped(null);
    setTried(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another pack size is shown
  }, [pack.productId]);
  // asking before saving a price below cost
  const [askLoss, setAskLoss] = useState(false);

  // the page behind doesn't scroll, and Escape closes (not while the below-cost question is open)
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !askLoss && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, askLoss]);

  // either box fills in the other: a pack's price = a unit's × the units in it
  const typePack = (v: string) => {
    setPrice(v);
    setUnitTyped(null);
  };
  const typeUnit = (v: string) => {
    setUnitTyped(v);
    const n = parseAmount(v);
    setPrice(n == null ? "" : asField(round2(n * units)));
  };

  // the profit on the typed price: its before-GST part against the average cost a pack, in rupees and as a share;
  // a unit's figures are a pack's shared out over its units
  const typed = parseAmount(price);
  const cost = pack.weightedAverageCost;
  const before = typed == null ? null : typed / (1 + gst / 100);
  const profit = before != null && cost != null ? round2(before - cost) : null;
  const profitPct = profit != null && cost ? (profit / cost) * 100 : null;
  const loss = profit != null && profit < 0;
  const perUnit = (v: number | null) => (v == null ? null : round2(v / units));
  // what stops Save: no price, or the one already saved
  const problem = typed == null || typed <= 0 ? "priceNeeded" : typed === pack.priceAfterGst ? "samePrice" : null;

  // save the new price; it applies to new sales only and becomes the next point on the graph
  async function save() {
    if (problem || updatePrice.isPending) return;
    try {
      await updatePrice.mutateAsync({
        productId: pack.productId,
        priceAfterGst: typed!,
        gstPercent: gst,
      });
      toast.success(
        t("toast.priceSaved", {
          pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
          price: rupees(typed!),
        }),
      );
      refreshList();
      refreshPrices(pack.productId);
      setAskLoss(false);
      onClose();
    } catch (err) {
      setAskLoss(false);
      // (a price refused: its own words; nothing else about a category can come back here)
      const key = categoryError(err);
      toast.error(t(`errors.${key === "invalidName" ? "priceInvalid" : key === "hasProducts" ? "failed" : key}`));
    }
  }

  return (
    // the dim, blurred page; a tap on it closes
    <div
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 grid animate-fade-in grid-cols-[minmax(0,1fr)] place-items-center overflow-y-auto bg-[rgba(30,12,6,0.62)] p-4 backdrop-blur-[3px]"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={`${t("editPrice")}: ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`}
        className="on-ivory flex w-full max-w-md animate-zoom-in flex-col gap-2 rounded-control bg-ivory p-4 text-chestnut shadow-[0_12px_40px_rgba(0,0,0,0.4)]"
      >
        {/* the pack size being priced, alone on top, and ✕ */}
        <div className="flex justify-between">
          <PackChips
            packs={[pack]}
            selected={pack.productId}
            onSelect={onPack}
            label={t("packSizes")}
            onChestnut={false}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className={`${ICON_BUTTON} p-2`}
          >
            <X className="size-5" aria-hidden />
          </button>
        </div>

        {/* the photo on the left, brand | name and category | sub-category beside it (as the product details card) */}
        <ProductHead group={group} pack={pack} />

        {/* the last 5 saved prices */}
        <PriceChart productId={pack.productId} />

        <div className="mt-2 flex flex-col gap-3">
          {/* the breakup: Per unit | Per pack; Price + GST a box in both, then the purchase price and the profit (or
              loss) that price makes, green or red, with its share of the cost */}
          <BreakupTable
            unitHeading={t("form.costPerUnit", { unit })}
            packHeading={t("form.costPerUnit", { unit: packName })}
            rows={[
              {
                key: "price",
                label: t("priceWithGst"),
                unit: (
                  <MoneyBox
                    value={unitTyped ?? (typed == null ? "" : asField(round2(typed / units)))}
                    maxDigits={6}
                    label={`${t("priceWithGst")} (${t("form.costPerUnit", { unit })})`}
                    invalid={tried && !!problem}
                    onChange={typeUnit}
                  />
                ),
                pack: (
                  <MoneyBox
                    value={price}
                    maxDigits={7}
                    label={`${t("priceWithGst")} (${t("form.costPerUnit", { unit: packName })})`}
                    invalid={tried && !!problem}
                    onChange={typePack}
                    autoFocus
                  />
                ),
              },
              { key: "cost", label: t("purchasePrice"), unit: perUnit(cost), pack: cost },
              {
                key: "profit",
                lineAbove: true,
                label: loss ? t("loss") : t("profit"),
                unit: profit == null ? null : <Profit value={perUnit(profit)!} loss={loss} />,
                pack: profit == null ? null : <Profit value={profit} pct={profitPct} loss={loss} />,
              },
            ]}
          />

          {/* Save price: below cost, it asks first; with no new price, the boxes go red and the reason shows under it */}
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                setTried(true);
                if (problem) return;
                if (loss) setAskLoss(true);
                else void save();
              }}
              aria-busy={updatePrice.isPending}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-control bg-chestnut font-heading text-lg font-bold text-ivory transition-opacity aria-busy:opacity-80"
            >
              {updatePrice.isPending && <Spinner />}
              {t("savePrice")}
            </button>
            {tried && problem && <FieldMessage>{t(`form.errors.${problem}`)}</FieldMessage>}
          </div>
        </div>
      </section>

      {/* a price below cost: asked once more before it's saved */}
      <ConfirmDialog
        open={askLoss}
        title={t("belowCostTitle")}
        body={t("belowCostBody", {
          price: typed == null ? "–" : rupees(typed),
          cost: cost == null ? "–" : rupees(cost),
        })}
        confirmLabel={t("saveAnyway")}
        cancelLabel={t("cancel")}
        busy={updatePrice.isPending}
        onConfirm={() => void save()}
        onCancel={() => setAskLoss(false)}
      />
    </div>
  );
}
