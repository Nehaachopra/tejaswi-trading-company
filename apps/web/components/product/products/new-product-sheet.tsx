"use client";

import { ChevronLeft, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { packLabel, titleCase } from "~/lib/format";
import { parseAmount } from "~/lib/price";
import { cn } from "~/lib/utils";
import { useProductActions, useProducts } from "~/providers/products";
import { useNewCategories } from "~/providers/categories";

import { PickMenu } from "../../stock/pick-menu";
import { PlainRows } from "../../transaction/shared/amount-table";
import { fieldRow, pickRow } from "../../transaction/shared/form-basics";
import { categoryError } from "../categories/category-errors";
import { CategoryFields } from "./category-fields";
import { GstPicker } from "./gst-picker";
import {
  CODES,
  emptyPack,
  packInput,
  packKey,
  packProblems,
  type PackDraft,
  settle,
  wholeAbove0,
} from "./pack-draft";
import { PackCountInput } from "./pack-count-input";
import { PhotoPicker } from "./photo-picker";
import { brandChars } from "./product-details";
import { type ProductGroup, productTitle } from "./product-tile";
import { similarProducts } from "./similar";
import { RatePriceFields } from "./rate-price-fields";

// a part's heading, as in Edit details; the line and room above the second part
const heading = "-mb-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60";
// every value sits at the right end of its box, as in the rows
const input = (bad: boolean) =>
  cn(
    "min-h-11 w-full min-w-0 px-3 text-right text-base placeholder:text-chestnut/50",
    fieldClass(bad),
  );

const round2 = (v: number) => Math.round(v * 100) / 100;

// a new product with one pack size, as a popup card in two parts sliding across (as the godown popup's): Product
// details (the photo, category, sub-category, brand, name, pack size and HSN) with Next, then Price details (‹ back on
// top) with Save; each field a row (label left, box or accordion right). Opened from a product's card (the + after its pack sizes), it adds one more pack size to that product
// (`from`): its category, sub-category, brand and name are filled in, all still changeable, and the unit is the
// product's and can't be changed
export function NewProductSheet({
  open,
  onClose,
  from,
  fromPurchase = false,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  // opened from a purchase order: the selling price may be left empty for later
  fromPurchase?: boolean;
  // told the new pack size once it's saved (a purchase order then puts it on the order)
  onCreated?: (productId: string) => void;
  from?: {
    categoryId: string;
    subCategoryId: string;
    brand: string;
    name: string | null;
    packs: ProductGroup["packs"];
  };
}) {
  const t = useTranslations("products.items");
  const { create, refreshProducts } = useProductActions();
  const resolveCategories = useNewCategories();
  // every product, inactive too, to warn when the one being typed looks like one already listed
  const all = useProducts({ includeInactive: true }, open);

  // the product
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subCategoryId, setSubCategoryId] = useState<string | null>(null);
  const [brand, setBrand] = useState("");
  const [name, setName] = useState("");
  const [hsn, setHsn] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // its pack size
  const [pack, setPack] = useState<PackDraft>(emptyPack(0));
  // the part showing: Product details, then Price details; each part's fields go red once its button was tapped
  const [step, setStep] = useState<"product" | "price">("product");
  const [tried, setTried] = useState(false);
  const [triedPrice, setTriedPrice] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // "Create a new product?" is open (Add product with the category, sub-category or brand changed)
  const [asking, setAsking] = useState(false);

  // opened from a product to add a pack size: the unit is that product's and can't be changed
  const fixedUnit = from?.packs[0]?.packSizeCode;

  // each time it opens, start empty (or with the category, sub-category, brand and name it was opened from)
  useEffect(() => {
    if (!open) return;
    setCategoryId(from?.categoryId ?? null);
    setSubCategoryId(from?.subCategoryId ?? null);
    setBrand(from?.brand ?? "");
    setName(from?.name ? titleCase(from.name) : "");
    setHsn("");
    setImageUrl(null);
    setPack(emptyPack(0, fixedUnit));
    setStep("product");
    setTried(false);
    setTriedPrice(false);
    setServerError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens
  }, [open]);

  // what's missing or wrong: the product's details, and the pack size's
  const bad = {
    category: !categoryId,
    subCategory: !subCategoryId,
    brand: brand.trim() === "" || brand.trim().length > 50,
    name: name.trim().length > 50,
    hsn: hsn !== "" && !/^(\d{4}|\d{8})$/.test(hsn),
  };
  const detailsOk = !Object.values(bad).some(Boolean);
  // from a purchase order an empty selling price is fine
  const problems = packProblems(pack);
  const wrong =
    fromPurchase && pack.priceAfterGst.trim() === "" ? { ...problems, price: false } : problems;
  // while the details are still the product it was opened from, a pack size that product already has is a duplicate
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const sameProduct =
    !!from &&
    categoryId === from.categoryId &&
    subCategoryId === from.subCategoryId &&
    same(brand, from.brand) &&
    same(name, from.name ?? "");
  const duplicate =
    sameProduct &&
    wholeAbove0(pack.packSize) &&
    from.packs.some(
      (p) =>
        packKey(p.packSizeCode, p.packSize, p.packCount) ===
        packKey(pack.packSizeCode, pack.packSize, pack.packCount),
    );

  // each part right: the product's details (with its pack size, not a duplicate, the photo uploaded), then the price
  const productOk = detailsOk && !wrong.size && !duplicate && !uploading;
  const priceOk = !wrong.gst && !wrong.price;

  // the two parts side by side, sliding across; the frame as tall as the one showing
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const at = step === "product" ? 0 : 1;
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown || !open) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [at, open]);
  // on sliding back, the cursor goes to the ‹ row
  const back = useRef<HTMLButtonElement>(null);
  const slide = (to: "product" | "price") => {
    setStep(to);
    if (to === "price") setTimeout(() => back.current?.focus({ preventScroll: true }), 320);
  };

  // change the pack size; rate and price fill each other in
  const update = (patch: Partial<PackDraft>) => setPack((p) => settle({ ...p, ...patch }));

  // products already listed that look like this one (not while it's still the product it was opened from)
  const similar = sameProduct
    ? []
    : similarProducts(all.products ?? [], { brand, name, categoryId });

  // opened from a product, and the category, sub-category or brand is no longer that product's
  const moved =
    !!from &&
    (categoryId !== from.categoryId ||
      subCategoryId !== from.subCategoryId ||
      !same(brand, from.brand));

  // Add product: with the category, sub-category or brand changed from the product it was opened from, ask first
  // whether a new product is wanted
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    // Next: on to Price details once the product's details are right
    if (step === "product") {
      setTried(true);
      if (productOk) slide("price");
      return;
    }
    setTriedPrice(true);
    if (!productOk) return slide("product");
    if (!priceOk) return;
    if (moved) return setAsking(true);
    void save();
  }

  // No: the category, sub-category and brand go back to the product's; everything else typed stays
  function undoMove() {
    setAsking(false);
    setCategoryId(from!.categoryId);
    setSubCategoryId(from!.subCategoryId);
    setBrand(from!.brand);
  }

  // save the product with its pack size
  async function save() {
    // a new category or sub-category typed is made first; removed again if the product's save fails
    let newOnes: Awaited<ReturnType<typeof resolveCategories>> | null = null;
    try {
      newOnes = await resolveCategories(categoryId!, subCategoryId!);
      const [packIn] = packInput([pack]);
      const created = await create.mutateAsync({
        fromPurchase,
        categoryId: newOnes.categoryId,
        subCategoryId: newOnes.subCategoryId,
        brand,
        name: name.trim() || undefined,
        // the first 4 digits are the product's; all 8, when typed, go on the pack size
        hsn4Digit: hsn ? hsn.slice(0, 4) : undefined,
        hsn8Digit: hsn.length === 8 ? hsn : undefined,
        imageUrl: imageUrl ?? undefined,
        // no selling price typed (from a purchase order): left for later
        packs: [
          {
            ...packIn!,
            priceAfterGst: pack.priceAfterGst.trim() === "" ? undefined : packIn!.priceAfterGst,
          },
        ],
      });
      setAsking(false);
      toast.success(t("form.toast.added", { name: productTitle(created) }));
      refreshProducts();
      // the pack size just made: the one with this size and unit
      const made = created.packs.find(
        (p) =>
          p.packSizeCode === pack.packSizeCode &&
          p.packSize === Number(pack.packSize) &&
          p.packCount === Number(pack.packCount),
      );
      if (made) onCreated?.(made.productId);
      onClose();
    } catch (err) {
      await newOnes?.undo();
      setAsking(false);
      const key = categoryError(err);
      setServerError(
        t(
          `form.errors.${key === "hasProducts" ? "inactive" : key === "invalidName" ? "check" : key}`,
        ),
      );
    }
  }

  // price details: the typed price with GST, split by the GST % picked
  const unit = t(`form.units.${pack.packSizeCode}`);
  const price = parseAmount(pack.priceAfterGst);
  const gst = parseAmount(pack.gstPercent);
  const before = price != null && gst != null ? round2(price / (1 + gst / 100)) : null;
  const priceRows = [
    { key: "before", label: t("priceBeforeGst"), amount: before },
    {
      key: "gst",
      label: gst == null ? t("gst") : t("gstAmount", { gst }),
      amount: price != null && before != null ? round2(price - before) : null,
      plus: true,
    },
    { key: "total", label: t("priceWithGst"), amount: price, tone: "total" as const },
  ];

  return (
    <Sheet popup open={open} title={t("form.addTitle")} closeLabel={t("close")} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div
            className="overflow-clip transition-[height] duration-300 motion-reduce:transition-none"
            style={{ height }}
          >
            <div
              className="flex w-[200%] items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ transform: `translateX(-${at * 50}%)` }}
            >
              {/* Product details: the photo first */}
              <div
                ref={(el) => {
                  paneRefs.current[0] = el;
                }}
                inert={step !== "product"}
                className="flex w-1/2 min-w-0 flex-col gap-3.5 px-5 py-5 *:shrink-0"
              >
                <h3 className={heading}>{t("productDetails")}</h3>
                <PhotoPicker
                  variant="big"
                  value={imageUrl}
                  onChange={setImageUrl}
                  onBusy={setUploading}
                />

                {/* category, then its sub-categories (+ New) */}
                <CategoryFields
                  categoryId={categoryId}
                  subCategoryId={subCategoryId}
                  onChange={(patch) => {
                    if (patch.categoryId !== undefined) setCategoryId(patch.categoryId);
                    setSubCategoryId(patch.subCategoryId);
                  }}
                  categoryInvalid={tried && bad.category}
                  subInvalid={tried && bad.subCategory}
                  labelClass={pickRow}
                  pickEnd
                />

                {/* everything after the category shows once one is picked */}
                {categoryId && (
                  <>
                    {/* brand, then the optional name */}
                    <label className={fieldRow}>
                      <span>
                        {t("brand")}
                        <RequiredMark />
                      </span>
                      <input
                        value={brand}
                        placeholder={t("form.brandPlaceholder")}
                        maxLength={50}
                        onChange={(e) => setBrand(brandChars(e.target.value))}
                        aria-invalid={(tried && bad.brand) || undefined}
                        className={input(tried && bad.brand)}
                      />
                    </label>
                    <label className={fieldRow}>
                      <span className="gap-1">
                        {t("name")} <span className="text-xs opacity-60">{t("form.optional")}</span>
                      </span>
                      <input
                        value={name}
                        maxLength={50}
                        onChange={(e) => setName(brandChars(e.target.value))}
                        className={input(tried && bad.name)}
                      />
                    </label>

                    {/* products already listed that look like this one: a warning, so the same product isn't added twice (it
              doesn't stop the save) */}
                    {similar.length > 0 && (
                      <div
                        role="status"
                        className="flex flex-col gap-1.5 rounded-control bg-amber-500/10 px-3 py-2.5 text-sm text-amber-800"
                      >
                        <p className="flex items-start gap-2 font-semibold">
                          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                          {t("form.similar")}
                        </p>
                        <ul className="flex flex-col gap-1 pl-6">
                          {similar.map((g) => (
                            <li
                              key={g.key}
                              className="flex flex-wrap items-baseline justify-between gap-x-3"
                            >
                              <span className="font-medium">{productTitle(g)}</span>
                              {/* its sub-category, then its pack sizes as chips */}
                              <span className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span className="opacity-80">{titleCase(g.subCategoryName)}</span>
                                {g.packs.map((p) => (
                                  <span
                                    key={p.productId}
                                    className="rounded-full border border-amber-800/30 px-1.5 py-px"
                                  >
                                    {packLabel(p.packSize, p.packSizeCode, p.packCount)}
                                  </span>
                                ))}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* pack size: the size, and beside it its unit */}
                    <div className={fieldRow}>
                      <span>
                        {t("form.packSize")}
                        <RequiredMark />
                      </span>
                      <div className="flex min-w-0 gap-2">
                        <NumberInput
                          aria-label={t("form.packSize")}
                          value={pack.packSize}
                          maxDigits={5}
                          placeholder="25"
                          onChange={(v) => update({ packSize: v.replace(/^0+/, "") })}
                          aria-invalid={(tried && wrong.size) || duplicate || undefined}
                          className={cn(input((tried && wrong.size) || duplicate), "tabular")}
                        />
                        {/* the unit: plain text, a little apart, when it's the product's; a dropdown for a new product */}
                        {fixedUnit ? (
                          <span className="ml-2 grid min-h-11 shrink-0 place-items-center text-base">
                            {unit}
                          </span>
                        ) : (
                          <div className="w-24 shrink-0">
                            <PickMenu
                              label={t("form.packUnit")}
                              current={unit}
                              options={CODES.map((c) => ({ id: c, name: t(`form.units.${c}`) }))}
                              picked={pack.packSizeCode}
                              onPick={(c) =>
                                update({ packSizeCode: c as PackDraft["packSizeCode"] })
                              }
                              matchWidth
                              valueEnd
                            />
                          </div>
                        )}
                        {/* × how many of that size make one pack */}
                        <PackCountInput
                          value={pack.packCount}
                          onChange={(packCount) => update({ packCount })}
                          invalid={(tried && wrong.size) || duplicate}
                        />
                      </div>
                    </div>

                    {/* HSN */}
                    <label className={fieldRow}>
                      <span>{t("hsn")}</span>
                      <input
                        value={hsn}
                        inputMode="numeric"
                        maxLength={8}
                        placeholder="1006"
                        onChange={(e) => setHsn(e.target.value.replace(/\D/g, "").slice(0, 8))}
                        aria-invalid={(tried && bad.hsn) || undefined}
                        className={cn(input(tried && bad.hsn), "tabular")}
                      />
                    </label>
                  </>
                )}
              </div>

              {/* Price details: ‹ back on top, then GST %, rate and price (either fills in the other), then the split */}
              <div
                ref={(el) => {
                  paneRefs.current[1] = el;
                }}
                inert={step !== "price"}
                className="flex w-1/2 min-w-0 flex-col gap-3.5 px-5 pb-5 *:shrink-0"
              >
                <button
                  ref={back}
                  type="button"
                  onClick={() => slide("product")}
                  className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
                >
                  <ChevronLeft className="size-5 shrink-0" aria-hidden />
                  {t("productDetails")}
                </button>
                <h3 className={cn(heading, "pt-2")}>{t("priceDetails")}</h3>
                <div className={pickRow}>
                  <span>
                    {t("gstLabel")}
                    <RequiredMark />
                  </span>
                  <GstPicker
                    value={pack.gstPercent}
                    onPick={(gstPercent) => update({ gstPercent })}
                    invalid={triedPrice && wrong.gst}
                    pickEnd
                  />
                </div>
                <RatePriceFields
                  unit={unit}
                  rate={pack.rate}
                  price={pack.priceAfterGst}
                  onRate={(rate) => update({ rate, from: "rate" })}
                  onPrice={(priceAfterGst) => update({ priceAfterGst, from: "price" })}
                  priceInvalid={triedPrice && wrong.price}
                  optional={fromPurchase}
                  rows
                  placeholders={{ rate: "55.24", price: "1,450" }}
                />
                <PlainRows rows={priceRows} />
              </div>
            </div>
          </div>
        </div>

        {/* Next (Save on Price details) and what to fix stay at the bottom */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          {step === "product" && duplicate && (
            <FieldMessage className="mt-0">
              {t("form.errors.duplicate", {
                packs: packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount)),
              })}
            </FieldMessage>
          )}
          <SubmitButton busy={create.isPending} disabled={uploading}>
            {step === "product" ? t("form.next") : t("form.save")}
          </SubmitButton>
          {/* what's missing on the part showing, under the button */}
          {(step === "product" ? tried && !detailsOk : triedPrice && !priceOk) && (
            <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>
          )}
          {serverError && <FieldMessage className="mt-0">{serverError}</FieldMessage>}
        </footer>
      </form>

      {/* the category, sub-category or brand was changed: Yes makes a new product, No puts them back */}
      <ConfirmDialog
        open={asking}
        tone="plain"
        title={t("form.newProduct.title")}
        body={t("form.newProduct.body", { name: from ? productTitle(from) : "" })}
        confirmLabel={t("form.newProduct.yes")}
        cancelLabel={t("form.newProduct.no")}
        busy={create.isPending}
        onConfirm={() => void save()}
        onCancel={undoMove}
      />
    </Sheet>
  );
}
