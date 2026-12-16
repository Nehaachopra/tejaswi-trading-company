"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { RequiredMark } from "~/components/ui/required-mark";
import { Reveal } from "~/components/ui/reveal";
import { Sheet } from "~/components/ui/sheet";
import { packLabel, titleCase } from "~/lib/format";
import { newNameId } from "~/providers/categories";
import { useProducts } from "~/providers/products";
import type { usePurchaseData } from "~/providers/purchase";

import { BrandField } from "../../product/products/brand-field";
import { GstPicker } from "../../product/products/gst-picker";
import { hsnOk, NameAndHsn } from "../../product/products/product-fields";
import { unitsOf } from "../../product/products/pack-draft";
import { fieldRow, pickRow } from "../shared/form-basics";
import { MakeActiveAsk } from "../shared/make-active-ask";
import { inSub, sameProduct } from "../shared/new-products";
import { usePurchaseEntry } from "./state";

type OrderItem = NonNullable<ReturnType<typeof usePurchaseData>["order"]>["lines"][number];

// goods came for an order's item with no product yet: its category, sub-category and pack size from the order, the brand,
// name, HSN and GST % from the bill. Add puts the product on the form and opens its product details card; it's made (with its
// category and sub-category, when they were only names on the order) only when the purchase is saved. A brand already
// there is used; one there but inactive: asked to make it active, with the save too
export function OrderBrandPopup({
  item,
  title,
  onClose,
  onAdded,
}: {
  item: OrderItem;
  // its heading (Add brand unless given)
  title?: string;
  onClose: () => void;
  onAdded: (productId: string) => void;
}) {
  const t = useTranslations("products.items");
  const to = useTranslations("orders");
  const { products, categories, addNew, bringBack } = usePurchaseEntry();
  // every product, inactive too: whether this brand is there already
  const all = useProducts({ includeInactive: true });
  const [brand, setBrand] = useState("");
  const [gst, setGst] = useState("");
  // optional
  const [name, setName] = useState("");
  const [hsn, setHsn] = useState("");
  // Add tapped with something missing: it shows in red
  const [tried, setTried] = useState(false);
  const [askActive, setAskActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // where it goes: the item's sub-category as saved, or while it's only a name (or inactive) to be made with the save
  const category = categories.find((c) => c.name.toLowerCase() === item.category.toLowerCase());
  const sub = category?.subCategories.find((s) => s.id === item.subCategoryId);
  const size = {
    packSize: item.packSize,
    packSizeCode: item.packSizeCode,
    packCount: item.packCount,
  };
  const place = {
    categoryId: category?.id ?? newNameId(item.category.toLowerCase()),
    categoryName: item.category,
    subCategoryId: sub?.id ?? newNameId(item.subCategory.toLowerCase()),
    subCategoryName: item.subCategory,
  };

  const everyProduct = [...(all.products ?? []), ...products];
  // this brand in the item's pack size, there already: on the form (active, or added here), or only inactive
  const product = { ...place, ...size, brand, name, hsn };
  const here = sameProduct(products, product);
  const off = here ? null : sameProduct(all.products ?? [], product);
  const asksGst = brand.trim() !== "" && !here && !off;
  const bad = {
    brand: brand.trim() === "",
    gst: asksGst && gst === "",
    hsn: asksGst && !hsnOk(hsn),
  };

  function add() {
    setTried(true);
    setError(null);
    if (bad.brand || bad.gst || bad.hsn || all.loading) return;
    if (here) return onAdded(here.pack.productId);
    if (off) return setAskActive(true);
    // a category sold in one unit (kg, ltr ...) takes only that unit
    const units = unitsOf(everyProduct, place.categoryId);
    if (units.length === 1 && units[0] !== item.packSizeCode)
      return setError(to("orderBrand.unit"));
    onAdded(addNew({ ...product, gstPercent: Number(gst) }));
  }

  // what the order says of it, as plain text
  const facts = [
    { label: to("category"), value: titleCase(item.category) },
    { label: to("subCategory"), value: titleCase(item.subCategory) },
  ];

  return (
    <>
      <Sheet
        popup
        open
        title={title ?? to("orderBrand.title")}
        closeLabel={t("close")}
        onClose={onClose}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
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
            {/* the brand, as in Add product: the sub-category's brands with + Brand. Another one starts the GST % again */}
            <BrandField
              products={inSub(everyProduct, place)}
              status={all}
              value={brand}
              onChange={(b) => {
                if (b.trim().toLowerCase() !== brand.trim().toLowerCase()) setGst("");
                setBrand(b);
                setError(null);
              }}
              invalid={tried && bad.brand}
              labelClass={pickRow}
            />
            {/* once there's a brand: the order's pack size, then its name, HSN and GST % (one there already has its own HSN
                and GST %) */}
            <Reveal show={brand.trim() !== ""} gap="0.75rem">
              <div className="flex flex-col gap-3">
                <div className={fieldRow}>
                  <span>{to("rows.pack")}</span>
                  <span className="min-w-0 px-3 text-right text-base font-semibold">
                    {packLabel(item.packSize, item.packSizeCode, item.packCount)}
                  </span>
                </div>
                <NameAndHsn
                  name={name}
                  hsn={asksGst ? hsn : null}
                  onChange={(patch) => {
                    if (patch.name !== undefined) setName(patch.name);
                    if (patch.hsn !== undefined) setHsn(patch.hsn);
                  }}
                  tried={tried}
                />
                {asksGst && (
                  <div className={pickRow}>
                    <span>
                      {t("gstLabel")}
                      <RequiredMark />
                    </span>
                    <GstPicker value={gst} onPick={setGst} invalid={tried && bad.gst} pickEnd />
                  </div>
                )}
              </div>
            </Reveal>
          </div>
          {/* Add, always tappable; what's wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={all.loading}>{t("form.add")}</SubmitButton>
            {tried && (bad.brand || bad.gst || bad.hsn) && (
              <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>
            )}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      </Sheet>
      {/* this brand's pack size is there, but inactive */}
      <MakeActiveAsk
        open={askActive}
        onYes={() => off && onAdded(bringBack(off.group, off.pack))}
        onNo={() => setAskActive(false)}
      />
    </>
  );
}
