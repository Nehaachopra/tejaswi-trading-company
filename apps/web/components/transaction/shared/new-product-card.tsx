"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";
import { isNewName, newName, useCategories } from "~/providers/categories";
import { useProducts } from "~/providers/products";

import { emptyPack, packProblems, wholeAbove0 } from "../../product/products/pack-draft";
import { fieldProblems, type ProductDraft, ProductFields } from "../../product/products/product-fields";
import type { Pack, ProductGroup } from "../../product/products/product-tile";
import { AddTile } from "./add-tile";
import { MakeActiveAsk } from "./make-active-ask";
import { type NewProduct, sameProduct } from "./new-products";

const empty = (): ProductDraft => ({ categoryId: null, subCategoryId: null, brand: "", name: "", hsn: "", pack: emptyPack(0) });

// a purchase's last product card: a dashed + New product. It opens the Products page's Add product popup with its
// Product details only, and no photo. Add product gives it to the form, which makes it in its own save, with no selling
// price yet; its line card opens next to type the cost and quantity
export function NewProductCard({
  open,
  onOpen,
  onClose,
  products,
  onAdd,
  onBringBack,
  tileClassName,
  seed,
  suggest,
  tile = true,
}: {
  // a bill's category and sub-category to add, by name: their + popups open in turn with them
  suggest?: { category: string; sub: string };
  // what the popup opens filled with (a purchase bill's item from Auto fill); none: empty
  seed?: Partial<ProductDraft>;
  // the dashed card that opens it (none: opened from elsewhere)
  tile?: boolean;
  // the tile's size where the row sets one
  tileClassName?: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  // the form's products, those added on it and not saved yet too
  products: ProductGroup[];
  onAdd: (product: NewProduct) => void;
  // one there already but inactive: to be made active with the form's save
  onBringBack: (group: ProductGroup, pack: Pack) => void;
}) {
  const t = useTranslations("products.items");
  const to = useTranslations("orders");
  const categories = useCategories(true);
  // every product, inactive too, and those added on the form
  const saved = useProducts({ includeInactive: true }, open);
  const all = [...(saved.products ?? []), ...products.filter((g) => isNewName(g.key))];

  const [draft, setDraft] = useState(empty);
  const [tried, setTried] = useState(false);
  const [askActive, setAskActive] = useState(false);
  // a fresh set of fields each time it opens (so a bill's names are offered again for the next one)
  const [opening, setOpening] = useState(0);

  // each time it opens: empty, or with what it was given
  useEffect(() => {
    if (!open) return;
    setDraft({ ...empty(), ...seed });
    setOpening((n) => n + 1);
    setTried(false);
    setAskActive(false);
    // (only as it opens: the seed is what it opens with)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // the product as the form takes it, its category and sub-category by name too
  const { categoryId, subCategoryId, brand, name, hsn, pack } = draft;
  const category = categories.categories?.find((c) => c.id === categoryId);
  const product: NewProduct = {
    categoryId: categoryId ?? "",
    categoryName: category?.name ?? newName(categoryId ?? ""),
    subCategoryId: subCategoryId ?? "",
    subCategoryName: category?.subCategories.find((s) => s.id === subCategoryId)?.name ?? newName(subCategoryId ?? ""),
    brand,
    name,
    hsn,
    packSizeCode: pack.packSizeCode,
    packSize: Number(pack.packSize),
    packCount: Number(pack.packCount),
    gstPercent: Number(pack.gstPercent),
  };

  // what's missing; one there already is said under its pack size, one there but inactive is asked about on Add
  const wrong = packProblems(pack);
  const ok = !Object.values(fieldProblems(draft)).some(Boolean) && !wrong.size && !wrong.gst;
  const typed = !!subCategoryId && brand.trim() !== "" && wholeAbove0(pack.packSize) && wholeAbove0(pack.packCount);
  const duplicate = typed && sameProduct(products, product) !== null;
  const inactive = typed && !duplicate ? sameProduct(all, product) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!ok || duplicate || saved.loading) return;
    if (inactive) return setAskActive(true);
    onClose();
    onAdd(product);
  }

  return (
    <>
      {/* the dashed card after the last product */}
      {tile && <AddTile label={to("newProduct")} onClick={onOpen} className={tileClassName} />}

      <Sheet popup open={open} title={t("form.addTitle")} closeLabel={t("close")} onClose={onClose}>
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overflow-x-hidden px-5 py-5 *:shrink-0">
            <h3 className="-mb-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60">{t("productDetails")}</h3>
            <ProductFields
              key={opening}
              suggest={suggest}
              value={draft}
              onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
              products={all}
              status={saved}
              duplicate={duplicate}
              tried={tried}
            />
          </div>
          {/* Add product, always tappable; what's missing under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={tried && ok && saved.loading}>{t("form.addTitle")}</SubmitButton>
            {tried && !ok && <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>}
          </footer>
        </form>
      </Sheet>
      <MakeActiveAsk
        open={open && askActive && inactive !== null}
        onYes={() => {
          if (!inactive) return;
          onClose();
          onBringBack(inactive.group, inactive.pack);
        }}
        onNo={() => setAskActive(false)}
      />
    </>
  );
}
