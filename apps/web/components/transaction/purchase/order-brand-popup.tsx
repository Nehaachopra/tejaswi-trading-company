"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { packLabel, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useAddOrderBrand, type usePurchaseData } from "~/providers/purchase";

import { GstPicker } from "../../product/products/gst-picker";
import { brandChars } from "../../product/products/product-details";
import { fieldRow, pickRow } from "../shared/form-basics";

type OrderItem = NonNullable<ReturnType<typeof usePurchaseData>["order"]>["lines"][number];

// goods came for an order's item with no product yet: its category, sub-category and pack size from the order, the brand
// and GST % from the bill. Add makes the product (and its category and sub-category, when they were only names on the
// order), then its product details card opens. A brand there but inactive: asked to make it active
export function OrderBrandPopup({ item, onClose, onAdded }: { item: OrderItem; onClose: () => void; onAdded: (productId: string) => void }) {
  const t = useTranslations("products.items");
  const to = useTranslations("orders");
  const { addBrand, adding } = useAddOrderBrand();
  const [brand, setBrand] = useState("");
  const [gst, setGst] = useState("");
  // Add tapped with something missing: it shows in red
  const [tried, setTried] = useState(false);
  const [askActive, setAskActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bad = { brand: brand.trim() === "", gst: gst === "" };

  async function add(makeActive: boolean) {
    setTried(true);
    setError(null);
    if (bad.brand || bad.gst || adding) return;
    const result = await addBrand({ lineId: item.id, brand: brand.trim(), gstPercent: Number(gst), makeActive });
    setAskActive(result.status === "inactive");
    if (result.status === "added") onAdded(result.productId);
    if (result.status === "failed") setError(result.message ?? to("orderBrand.failed"));
  }

  // what the order says of it, as plain text
  const facts = [
    { label: to("category"), value: titleCase(item.category) },
    { label: to("subCategory"), value: titleCase(item.subCategory) },
    { label: to("rows.pack"), value: packLabel(item.packSize, item.packSizeCode, item.packCount) },
  ];

  return (
    <>
      <Sheet popup open title={to("orderBrand.title")} closeLabel={t("close")} onClose={onClose}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add(false);
          }}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-5">
            {facts.map((f) => (
              <div key={f.label} className={fieldRow}>
                <span>{f.label}</span>
                <span className="min-w-0 px-3 text-right text-base font-semibold">{f.value}</span>
              </div>
            ))}
            <label className={fieldRow}>
              <span>
                {t("brand")}
                <RequiredMark />
              </span>
              <input
                autoFocus
                value={brand}
                placeholder={t("form.brandPlaceholder")}
                maxLength={50}
                onChange={(e) => {
                  setBrand(brandChars(e.target.value));
                  setError(null);
                }}
                aria-invalid={(tried && bad.brand) || undefined}
                className={cn("min-h-11 w-full min-w-0 px-3 text-right text-base placeholder:text-chestnut/50", fieldClass(tried && bad.brand))}
              />
            </label>
            <div className={pickRow}>
              <span>
                {t("gstLabel")}
                <RequiredMark />
              </span>
              <GstPicker value={gst} onPick={setGst} invalid={tried && bad.gst} pickEnd />
            </div>
          </div>
          {/* Add, always tappable; what's wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={adding}>{t("form.add")}</SubmitButton>
            {tried && (bad.brand || bad.gst) && <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      </Sheet>
      {/* this brand's pack size is there, but inactive */}
      <ConfirmDialog
        open={askActive}
        tone="plain"
        title={to("orderBrand.inactiveTitle")}
        body={to("orderBrand.inactive")}
        confirmLabel={to("orderBrand.makeActive")}
        cancelLabel={to("orderBrand.no")}
        busy={adding}
        onConfirm={() => void add(true)}
        onCancel={() => setAskActive(false)}
      />
    </>
  );
}
