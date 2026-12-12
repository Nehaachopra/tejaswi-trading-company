"use client";

import { ChevronLeft, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { NumberInput } from "~/components/ui/number-input";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { RequiredMark } from "~/components/ui/required-mark";
import { Sheet } from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { packLabel, titleCase } from "~/lib/format";
import { asField, parseAmount } from "~/lib/price";
import { cn } from "~/lib/utils";
import { useProductActions, useProductOpening, useProducts } from "~/providers/products";
import { categoryInput, useCategoryCache } from "~/providers/categories";
import { useGodowns } from "~/providers/stock";

import { PickMenu } from "../../stock/pick-menu";
import { PartyActiveField } from "../../entities/party-active-field";
import { fieldRow, pickRow } from "../../transaction/shared/form-basics";
import { categoryError } from "../categories/category-errors";
import { BrandField } from "./brand-field";
import { CategoryFields } from "./category-fields";
import { costFigures, type CostDraft, CostDetails, emptyCost, settleCost } from "./cost-details";
import { GstPicker } from "./gst-picker";
import {
  CODES,
  emptyPack,
  packInput,
  packKey,
  packProblems,
  type PackDraft,
  settle,
  categoryUnits,
  wholeAbove0,
} from "./pack-draft";
import { PackCountInput } from "./pack-count-input";
import { PhotoPicker } from "./photo-picker";
import { brandChars, draftFrom } from "./product-details";
import { type ProductGroup, productTitle } from "./product-tile";
import { PriceDetails } from "./price-details";
import { newStockRow, rowWrong, StockDetails, stockInput, type StockRow } from "./stock-details";

// the parts, in order; a product added from a purchase or its order has only Product and Selling price details (its
// cost and stock come with the purchase)
type Step = "product" | "cost" | "price" | "stock" | "other";
const ALL_STEPS: Step[] = ["product", "cost", "price", "stock", "other"];

// a part's heading, as in Edit details; the line and room above the second part
const heading = "-mb-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60";
// every value sits at the right end of its box, as in the rows
const input = (bad: boolean) =>
  cn(
    "min-h-11 w-full min-w-0 px-3 text-right text-base placeholder:text-chestnut/50",
    fieldClass(bad),
  );

// a product's popup card, Add and Edit alike, in parts sliding across (as the godown popup's): Product details (the
// photo, category, sub-category, brand, name, pack size, HSN and GST %), Purchase cost details (optional: Cost and
// Cost + GST a unit, and a pack's), Selling price details (price a pack), Stock details (optional: packs per godown),
// then Other details (Active) with Save; each later part has ‹ back on top; each field a row (label left, box or
// accordion right). From a purchase or its order: only Product and Selling price details, Save on the price. Opened
// from a product's card (the + after its pack sizes), it adds one more pack size to that product (`from`): its
// category, sub-category, brand and name filled in, all still changeable, the unit the product's.
// Edit (`editing`, from the pen on a card): the same parts, filled in with the pack size as saved. Purchase cost and
// Stock details show, and its size changes, only while no transaction has moved it (godown moves are fine) and no
// sale or purchase order has it; the bin beside the title deletes it while no quantity is left
export function NewProductSheet({
  open,
  onClose,
  from,
  fromPurchase = false,
  onCreated,
  editing,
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
  // Edit product: the product and the pack size being edited
  editing?: { group: ProductGroup; pack: ProductGroup["packs"][number] };
}) {
  const t = useTranslations("products.items");
  const tg = useTranslations("stock.godowns");
  const { create, updateDetails, updatePrice, remove, refreshProducts, refreshPrices, dropPack } = useProductActions();
  const categoryCache = useCategoryCache();
  // every product, inactive too, to warn when the one being typed looks like one already listed
  const all = useProducts({ includeInactive: true }, open);
  // the godowns, for the opening stock (inactive ones too: one may still hold this pack size)
  const { godowns } = useGodowns(true);
  // Edit: the pack size as saved, and whether its cost and stock (and size) can still change
  const editPack = editing?.pack ?? null;
  const usage = useProductOpening(open && editPack ? editPack.productId : null);
  // (taken once, from a fresh answer, each time it opens: the parts shown never change while it's open)
  const [saved, setSaved] = useState<typeof usage.opening | null>(null);
  useEffect(() => {
    if (!open) return setSaved(null);
    if (editPack && !saved && usage.fresh && usage.opening) setSaved(usage.opening);
  }, [open, editPack, saved, usage.fresh, usage.opening]);
  // Edit waits for it before showing any part
  const waiting = !!editing && !saved;
  // Purchase cost and Stock details: Add (not from a purchase), or Edit while no transaction or order has it
  const withOpening = editing ? !!saved?.editable : !fromPurchase;
  const steps: Step[] = withOpening ? ALL_STEPS : ["product", "price", ...(editing ? (["other"] as const) : [])];
  // Edit: the pack size can change only while nothing has used it
  const sizeLocked = !!editing && !saved?.sizeEditable;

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
  // its cost a unit (optional), and the packs already in godowns (optional)
  const [costDraft, setCost] = useState<CostDraft>(emptyCost());
  const [stockRows, setStockRows] = useState<StockRow[]>(() => [newStockRow()]);
  // Other details: whether it's active (on unless switched off)
  const [isActive, setIsActive] = useState(true);
  // the part showing; each part's fields go red once its button was tapped
  const [step, setStep] = useState<Step>("product");
  const [tried, setTried] = useState(false);
  const [triedPrice, setTriedPrice] = useState(false);
  const [triedStock, setTriedStock] = useState(false);
  // Next tapped on Purchase cost details with stock already given and no cost
  const [triedCost, setTriedCost] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // "Create a new product?" is open (the category, sub-category or brand changed), and which of Edit's answers is
  // being saved; Edit's delete confirmation is open
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState<"all" | "one" | null>(null);
  const [confirming, setConfirming] = useState(false);

  // opened from a product to add a pack size, or editing one: the unit is the product's and can't be changed
  const fixedUnit = editPack?.packSizeCode ?? from?.packs[0]?.packSizeCode;
  // Edit: the details as saved
  const was = editing ? draftFrom(editing.group, editing.pack) : null;

  // each time it opens, start empty (or with the category, sub-category, brand and name it was opened from; Edit: with
  // everything as saved, copied once so a live refresh doesn't overwrite what's being typed)
  useEffect(() => {
    if (!open) return;
    setCategoryId(was?.categoryId ?? from?.categoryId ?? null);
    setSubCategoryId(was?.subCategoryId ?? from?.subCategoryId ?? null);
    setBrand(was?.brand ?? from?.brand ?? "");
    setName(was ? was.name : from?.name ? titleCase(from.name) : "");
    setHsn(was?.hsn ?? "");
    setImageUrl(was?.imageUrl ?? null);
    setPack(
      was
        ? settle({ ...emptyPack(0, was.packSizeCode), packSize: was.packSize, packCount: was.packCount, gstPercent: was.gst, priceAfterGst: was.price, rate: was.rate })
        : emptyPack(0, fixedUnit),
    );
    setCost(emptyCost());
    setStockRows([newStockRow()]);
    seeded.current = false;
    setStep("product");
    setTried(false);
    setTriedPrice(false);
    setTriedStock(false);
    setTriedCost(false);
    setIsActive(was?.isActive ?? true);
    setServerError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens (Edit: on a pack size)
  }, [open, editPack?.productId]);

  // Edit: the cost and the packs in each godown, copied once they've loaded
  const seeded = useRef(false);
  useEffect(() => {
    if (!open || !saved || seeded.current) return;
    seeded.current = true;
    // (only while they can change: otherwise their parts aren't shown)
    if (!saved.editable) return;
    if (saved.cost != null) setCost({ cost: asField(saved.cost), withGst: "", from: "cost" });
    if (saved.rows.length > 0)
      setStockRows(saved.rows.map((r) => ({ key: crypto.randomUUID(), godownId: r.godownId, quantity: String(r.quantity) })));
  }, [open, saved]);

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
  // the pack size typed is one a listed product already has: the same sub-category, brand and name (inactive ones
  // too), or the product it was opened from
  const typedKey = packKey(pack.packSizeCode, pack.packSize, pack.packCount);
  const listed = (all.products ?? []).filter(
    (g) => g.subCategoryId === subCategoryId && same(g.brand, brand) && same(g.name ?? "", name),
  );
  const duplicate =
    wholeAbove0(pack.packSize) &&
    wholeAbove0(pack.packCount) &&
    [...listed.flatMap((g) => g.packs), ...(sameProduct ? from.packs : [])].some(
      (p) => p.productId !== editPack?.productId && packKey(p.packSizeCode, p.packSize, p.packCount) === typedKey,
    );

  // each part right: the product's details (with its pack size, not a duplicate, the photo uploaded), then the price
  const productOk = detailsOk && !wrong.size && !wrong.gst && !duplicate && !uploading;
  const priceOk = !wrong.price;
  // the cost, worked out again from the GST % picked (and the pack size, for a unit's); opening stock needs it
  const gstNow = parseAmount(pack.gstPercent);
  const units = wholeAbove0(pack.packSize) && wholeAbove0(pack.packCount) ? Number(pack.packSize) * Number(pack.packCount) : null;
  const cost = settleCost(costDraft, gstNow);
  const costs = costFigures(cost, gstNow, units);
  const opening = stockInput(stockRows);
  const stockOk = !stockRows.some(rowWrong);
  const costMissing = opening.length > 0 && costs?.pack == null;
  // asked for and still missing: red boxes, the error under Next and the hint
  const costAsked = (triedStock || triedCost) && costMissing;

  // the two parts side by side, sliding across; the frame as tall as the one showing
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const at = steps.indexOf(step);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown || !open) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
    // (Edit: again once its parts show, after the wait)
  }, [at, open, waiting]);
  // on sliding back, the cursor goes to the ‹ row
  const back = useRef<HTMLButtonElement>(null);
  const slide = (to: Step) => {
    setStep(to);
    if (to !== "product") setTimeout(() => back.current?.focus({ preventScroll: true }), 320);
  };

  // change the pack size; rate and price fill each other in
  const update = (patch: Partial<PackDraft>) => setPack((p) => settle({ ...p, ...patch }));

  // the brands a sub-category's products already have (none for a new sub-category), in A–Z order
  const brandsOf = (sub: string) =>
    [...new Set((all.products ?? []).filter((g) => g.subCategoryId === sub).map((g) => g.brand.toLowerCase()))].sort();

  // an existing category picked: its unit is the one its products are sold in (kg, ltr ...), in every sub-category, and
  // can't be changed; a category sold in more than one unit offers only those
  const subUnits = categoryUnits(all.products ?? [], categoryId);
  const lockedUnit = fixedUnit ?? (subUnits.length === 1 ? subUnits[0] : undefined);
  const unitChoices = subUnits.length > 1 ? subUnits : CODES;
  // (picking such a category sets that unit at once)
  useEffect(() => {
    const to = lockedUnit ?? (subUnits.length > 1 && !subUnits.includes(pack.packSizeCode) ? subUnits[0] : undefined);
    if (to && to !== pack.packSizeCode) update({ packSizeCode: to });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the category's units change, or the pack is emptied
  }, [lockedUnit, subUnits.join("|"), pack.packSizeCode]);

  // opened from a product (or editing one), and the category, sub-category or brand is no longer that product's
  const base = was ?? from;
  const moved =
    !!base && (categoryId !== base.categoryId || subCategoryId !== base.subCategoryId || !same(brand, base.brand));

  // Add product: with the category, sub-category or brand changed from the product it was opened from, ask first
  // whether a new product is wanted
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    // Next: on to the next part once the product's details are right
    if (step === "product") {
      setTried(true);
      if (productOk) slide(steps[1]!);
      return;
    }
    // Purchase cost details: optional, unless stock is given; then on to Selling price details
    if (step === "cost") {
      setTriedCost(true);
      if (costMissing) return;
      return slide("price");
    }
    if (step === "price") {
      setTriedPrice(true);
      if (!productOk) return slide("product");
      if (!priceOk) return;
      // on to the next part (Stock or Other details; Save here when it's the last part)
      const next = steps[steps.indexOf("price") + 1];
      if (next) return slide(next);
    }
    // Stock details: each row whole, and a cost for it; then on to Other details
    if (step === "stock") {
      setTriedStock(true);
      if (!stockOk) return;
      // stock with no cost: back to Cost details, its boxes red
      if (costMissing) return slide("cost");
      return slide("other");
    }
    // Other details (Save): everything before right again
    if (step === "other") {
      setTriedStock(true);
      if (!productOk) return slide("product");
      if (!priceOk) return slide("price");
      if (withOpening && !stockOk) return slide("stock");
      if (withOpening && costMissing) return slide("cost");
    }
    // Edit: a product with one pack size has nothing to choose between
    if (editing) return moved && editing.group.packs.length > 1 ? setAsking(true) : void saveEdit("all");
    if (moved) return setAsking(true);
    void save();
  }

  // No / Undo changes: the category, sub-category and brand go back to the product's; everything else typed stays
  function undoMove() {
    setAsking(false);
    setCategoryId(base!.categoryId);
    setSubCategoryId(base!.subCategoryId);
    setBrand(base!.brand);
  }

  // Edit's save, all at once; a new GST % keeps the price with GST. "all": the category, sub-category, brand, name
  // and HSN go on every pack size of the product. "one": only this pack size takes them, so it leaves the others and
  // becomes a product of its own, with its stock, price and history
  async function saveEdit(scope: "all" | "one") {
    const { group, pack: p } = editing!;
    setSaving(scope);
    // the price with GST, saved only when it was changed (a pack size with no price yet needs one first)
    const price = parseAmount(pack.priceAfterGst)!;
    const newPrice = () => updatePrice.mutateAsync({ productId: p.productId, priceAfterGst: price, gstPercent: Number(pack.gstPercent) });
    try {
      if (p.priceAfterGst == null) await newPrice();
      await updateDetails.mutateAsync({
        productIds: scope === "one" ? [p.productId] : group.packs.map((x) => x.productId),
        // a new category or sub-category goes with the save, made only if it saves
        ...categoryInput(categoryId!, subCategoryId!),
        brand,
        name: name.trim() || null,
        hsn: hsn || null,
        pack: {
          productId: p.productId,
          packSizeCode: pack.packSizeCode,
          packSize: Number(pack.packSize),
          packCount: Number(pack.packCount),
          gstPercent: Number(pack.gstPercent),
          isActive,
        },
        // the photo is this pack size's own, sent only when it was changed
        image: imageUrl !== was!.imageUrl ? { productId: p.productId, imageUrl } : undefined,
        // its cost and the packs in each godown, while they can change
        opening: withOpening ? { cost: costs?.pack?.cost ?? undefined, openingStock: opening } : undefined,
      });
      if (p.priceAfterGst != null && price !== p.priceAfterGst) await newPrice();
      // made inactive: off the cards at once
      if (!isActive && p.isActive) dropPack(p.productId, false);
      toast.success(t("form.toast.saved", { name: `${titleCase(brand.trim())} ${packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount))}` }));
      refreshProducts();
      refreshPrices(p.productId);
      void categoryCache.refresh();
      setAsking(false);
      onClose();
    } catch (err) {
      setAsking(false);
      const key = categoryError(err);
      setServerError(t(`form.errors.${key === "hasProducts" ? "inactive" : key === "invalidName" ? "check" : key}`));
    } finally {
      setSaving(null);
    }
  }

  // Edit: delete, once confirmed (only with no quantity left, or with only its opening stock: no transaction or order
  // has it, and its packs go with it): off the cards and closed at once; back with a red toast if the server refuses
  // (an open order still has it, or stock arrived meanwhile)
  const canDelete = !!editPack && ((editPack.quantity === 0 && editPack.reservedQuantity === 0) || !!saved?.editable);
  const editName = editing ? `${productTitle(editing.group)} ${packLabel(editing.pack.packSize, editing.pack.packSizeCode, editing.pack.packCount)}` : "";
  function deletePack() {
    const productId = editPack!.productId;
    setConfirming(false);
    dropPack(productId, true);
    onClose();
    toast.success(t("toast.deleted", { pack: editName }));
    remove.mutate(
      { productIds: [productId] },
      {
        onSettled: refreshProducts,
        onError: (err) => {
          const key = categoryError(err);
          // (an order still needs it, by name or as the last brand for any brand: the server's own words, which say which)
          if (key === "hasProducts" && err.message) return void toast.error(err.message);
          toast.error(t(`errors.${key === "hasProducts" ? "used" : key === "invalidName" ? "failed" : key}`));
        },
      },
    );
  }

  // save the product with its pack size
  async function save() {
    try {
      const [packIn] = packInput([pack]);
      const created = await create.mutateAsync({
        fromPurchase,
        // a new category or sub-category goes with the product, made only if the product is saved
        ...categoryInput(categoryId!, subCategoryId!),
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
            // a pack's cost before GST, and the packs in each godown (neither from a purchase)
            cost: fromPurchase ? undefined : (costs?.pack?.cost ?? undefined),
            openingStock: fromPurchase ? [] : opening,
            isActive,
          },
        ],
      });
      setAsking(false);
      toast.success(t("form.toast.added", { name: productTitle(created) }));
      refreshProducts();
      void categoryCache.refresh();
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
      setAsking(false);
      const key = categoryError(err);
      setServerError(
        t(
          `form.errors.${key === "hasProducts" ? "inactive" : key === "invalidName" ? "check" : key}`,
        ),
      );
    }
  }

  // the pack's unit, as the tables name it
  const unit = t(`form.units.${pack.packSizeCode}`);
  // the pack, as the Per … column names it ("25 kg", "1 ltr × 10")
  const packName = units == null ? t("form.pack") : packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount));

  // ‹ the part before, on top of each later part (the cursor goes here on sliding in)
  const partName: Record<Step, string> = {
    product: t("productDetails"),
    price: t("form.sellingPriceDetails"),
    cost: t("form.costDetails"),
    stock: t("form.stockDetails"),
    other: t("form.otherDetails"),
  };
  const backRow = (me: Step) => {
    const to = steps[steps.indexOf(me) - 1]!;
    return (
    <button
      ref={steps[at - 1] === to ? back : undefined}
      type="button"
      onClick={() => slide(to)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      {partName[to]}
    </button>
    );
  };

  return (
    <Sheet
      popup
      open={open}
      title={editing ? editName : t("form.addTitle")}
      closeLabel={t("close")}
      onClose={onClose}
      // Edit, beside the title: the bin (only while no quantity is left), then ✕
      actions={
        editing && (
          <>
            {canDelete && (
              <button
                type="button"
                aria-label={t("deletePack", { pack: editName })}
                title={t("delete")}
                onClick={() => setConfirming(true)}
                className={cn(ICON_BUTTON, "p-2")}
              >
                <Trash2 className="size-5" aria-hidden />
              </button>
            )}
            <button type="button" aria-label={t("close")} onClick={onClose} className={cn(ICON_BUTTON, "p-2")}>
              <X className="size-5" aria-hidden />
            </button>
          </>
        )
      }
    >
      {/* Edit: until it's known whether the pack size has been used (which parts show), a spinner; then the parts */}
      {waiting ? (
        <p className="flex items-center justify-center gap-2 py-12 text-sm text-chestnut/70">
          {usage.loadFailed ? t("loadError") : <><Spinner /> {t("loading")}</>}
        </p>
      ) : (
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div
            className="overflow-clip transition-[height] duration-300 motion-reduce:transition-none"
            style={{ height }}
          >
            <div
              className="flex items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ width: `${steps.length * 100}%`, transform: `translateX(-${(at * 100) / steps.length}%)` }}
            >
              {/* Product details: the photo first */}
              <div
                ref={(el) => {
                  paneRefs.current[0] = el;
                }}
                inert={step !== "product"}
                style={{ width: `${100 / steps.length}%` }}
                className="flex min-w-0 flex-col gap-3.5 px-5 py-5 *:shrink-0"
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
                    // the brands belong to the sub-category: a new one clears the brand picked, and the pack size, GST %
                    // and price under it
                    if (patch.subCategoryId !== subCategoryId && !editing) {
                      setBrand("");
                      setPack(emptyPack(0, fixedUnit));
                      setCost(emptyCost());
                    }
                    setSubCategoryId(patch.subCategoryId);
                  }}
                  categoryInvalid={tried && bad.category}
                  subInvalid={tried && bad.subCategory}
                  labelClass={pickRow}
                  pickEnd
                />

                {/* everything after the sub-category shows once one is picked */}
                {categoryId && subCategoryId && (
                  <>
                    {/* brand: the sub-category's brands as an accordion with + Brand, then the optional name */}
                    <BrandField
                      brands={brandsOf(subCategoryId)}
                      value={brand}
                      onChange={(b) => {
                        // another brand: its pack size, GST %, price and cost start again
                        if (b.trim().toLowerCase() !== brand.trim().toLowerCase() && !editing) {
                          setPack(emptyPack(0, fixedUnit));
                          setCost(emptyCost());
                        }
                        setBrand(b);
                      }}
                      invalid={tried && bad.brand}
                      labelClass={pickRow}
                    />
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

                    {/* pack size: the size, and beside it its unit */}
                    <div className={fieldRow}>
                      <span>
                        {t("form.packSize")}
                        <RequiredMark />
                      </span>
                      {/* Edit, once it's been used: the size as plain text */}
                      {sizeLocked ? (
                        <span className="tabular flex min-h-11 items-center justify-end text-base">{packName}</span>
                      ) : (
                      <div className="flex min-w-0 items-start gap-2">
                        <NumberInput
                          aria-label={t("form.packSize")}
                          value={pack.packSize}
                          maxDigits={5}
                          placeholder="25"
                          onChange={(v) => update({ packSize: v.replace(/^0+/, "") })}
                          aria-invalid={(tried && wrong.size) || duplicate || undefined}
                          className={cn(input((tried && wrong.size) || duplicate), "tabular")}
                        />
                        {/* the unit: plain text, a little apart, when it's the product's or an existing sub-category's; a
                            dropdown for a new product */}
                        {lockedUnit ? (
                          <span className="ml-2 grid min-h-11 shrink-0 place-items-center text-base">
                            {unit}
                          </span>
                        ) : (
                          // narrow (the units are short), so the size keeps room; its list opens in place, under
                          // it, so the sheet's edge never cuts it off
                          <div className="w-[4.25rem] shrink-0">
                            <PickMenu
                              label={t("form.packUnit")}
                              current={unit}
                              options={unitChoices.map((c) => ({ id: c, name: t(`form.units.${c}`) }))}
                              picked={pack.packSizeCode}
                              onPick={(c) =>
                                update({ packSizeCode: c as PackDraft["packSizeCode"] })
                              }
                              matchWidth
                              inFlow
                              valueEnd
                              className="gap-1 px-2"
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
                      )}
                      {/* the product already has this pack size: said under the boxes */}
                      {duplicate && (
                        <FieldMessage className="mt-0">
                          {t("form.errors.duplicate", {
                            packs: packLabel(Number(pack.packSize), pack.packSizeCode, Number(pack.packCount)),
                          })}
                        </FieldMessage>
                      )}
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

                    {/* GST %, which the price and cost are split by */}
                    <div className={pickRow}>
                      <span>
                        {t("gstLabel")}
                        <RequiredMark />
                      </span>
                      <GstPicker
                        value={pack.gstPercent}
                        onPick={(gstPercent) => update({ gstPercent })}
                        invalid={tried && wrong.gst}
                        pickEnd
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Purchase cost details (optional): ‹ back on top, then Per unit | Per pack for Cost, GST and Cost + GST */}
              {steps.includes("cost") && (
                <div
                  ref={(el) => {
                    paneRefs.current[steps.indexOf("cost")] = el;
                  }}
                  inert={step !== "cost"}
                  style={{ width: `${100 / steps.length}%` }}
                  className="flex min-w-0 flex-col gap-3.5 px-5 pb-5 *:shrink-0"
                >
                  {backRow("cost")}
                  <h3 className={cn(heading, "flex gap-1 pt-2")}>
                    {t("form.costDetails")}{" "}
                    {/* (optional only while no stock is given) */}
                    {opening.length === 0 && <span className="normal-case tracking-normal">{t("form.optional")}</span>}
                  </h3>
                  <CostDetails
                    unit={unit}
                    packName={packName}
                    cost={cost}
                    gst={gstNow}
                    units={units}
                    onChange={setCost}
                    invalid={costAsked}
                    required={opening.length > 0}
                  />
                  {/* once stock was saved without a cost: why it's asked, and what to type when the true cost isn't
                      known */}
                  {costAsked && <Hint className="text-xs">{t("form.costHint")}</Hint>}
                </div>
              )}

              {/* Selling price details: ‹ back on top, then the price split a unit and a pack */}
              <div
                ref={(el) => {
                  paneRefs.current[steps.indexOf("price")] = el;
                }}
                inert={step !== "price"}
                style={{ width: `${100 / steps.length}%` }}
                className="flex min-w-0 flex-col gap-3.5 px-5 pb-5 *:shrink-0"
              >
                {backRow("price")}
                <h3 className={cn(heading, "pt-2")}>{t("form.sellingPriceDetails")}</h3>
                {/* Per unit | Per pack for Price, GST and Price + GST */}
                <PriceDetails
                  pack={pack}
                  unit={unit}
                  packName={packName}
                  units={units}
                  update={update}
                  invalid={triedPrice && wrong.price}
                  optional={fromPurchase}
                />
              </div>

              {/* Stock details (optional): ‹ back on top, then the packs in each godown and Total packs */}
              {steps.includes("stock") && (
                <div
                  ref={(el) => {
                    paneRefs.current[steps.indexOf("stock")] = el;
                  }}
                  inert={step !== "stock"}
                  style={{ width: `${100 / steps.length}%` }}
                  className="flex min-w-0 flex-col gap-3.5 px-5 pb-5 *:shrink-0"
                >
                  {backRow("stock")}
                  <h3 className={cn(heading, "flex gap-1 pt-2")}>
                    {t("form.stockDetails")} <span className="normal-case tracking-normal">{t("form.optional")}</span>
                  </h3>
                  <StockDetails
                    rows={stockRows}
                    onChange={setStockRows}
                    // each named with its kind first: "Godown Yeshwanthpur", "Office Main road"
                    godowns={(godowns ?? []).filter((g) => g.isActive || stockRows.some((r) => r.godownId === g.id)).map((g) => ({
                      id: g.id,
                      name: `${tg(g.type === "office" ? "office" : "godown")} ${titleCase(g.godownName)}`,
                    }))}
                    tried={triedStock}
                  />
                </div>
              )}

              {/* Other details: ‹ back on top, then Active with what being inactive means (as Add employee's) */}
              {steps.includes("other") && (
                <div
                  ref={(el) => {
                    paneRefs.current[steps.indexOf("other")] = el;
                  }}
                  inert={step !== "other"}
                  style={{ width: `${100 / steps.length}%` }}
                  className="flex min-w-0 flex-col gap-3.5 px-5 pb-5 *:shrink-0"
                >
                  {backRow("other")}
                  <h3 className={cn(heading, "pt-2")}>{t("form.otherDetails")}</h3>
                  <PartyActiveField on={isActive} onFlip={setIsActive} hint={t("form.activeHint")} />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Next (Save on Price details) and what to fix stay at the bottom */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={create.isPending || (saving !== null && !asking)} disabled={uploading}>
            {step === steps.at(-1) ? (editing ? t("form.saveDetails") : t("form.save")) : t("form.next")}
          </SubmitButton>
          {/* what's missing on the part showing, under the button */}
          {(step === "product" ? tried && (!detailsOk || wrong.size || wrong.gst) : step === "price" ? triedPrice && !priceOk : false) && (
            <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>
          )}
          {step === "stock" && triedStock && !stockOk && <FieldMessage className="mt-0">{t("form.errors.stockRow")}</FieldMessage>}
          {step === "cost" && costAsked && <FieldMessage className="mt-0">{t("form.errors.costNeeded")}</FieldMessage>}
          {serverError && <FieldMessage className="mt-0">{serverError}</FieldMessage>}
        </footer>
      </form>
      )}

      {/* Edit: the category, sub-category or brand was changed: this pack size becomes a new product, or every pack
          size changes, or the three go back */}
      {editing && (
        <ConfirmDialog
          open={asking}
          tone="plain"
          title={t("form.newProduct.title")}
          body={t("form.newProduct.bodyEdit", {
            pack: packLabel(editing.pack.packSize, editing.pack.packSizeCode, editing.pack.packCount),
            name: productTitle(editing.group),
          })}
          confirmLabel={t("form.newProduct.yes")}
          cancelLabel={t("form.newProduct.no")}
          busy={saving === "one"}
          onConfirm={() => void saveEdit("one")}
          extra={{ label: t("form.newProduct.all"), busy: saving === "all", onClick: () => void saveEdit("all") }}
          onCancel={undoMove}
        />
      )}
      {/* Edit: the confirmation before deleting */}
      {editing && (
        <ConfirmDialog
          open={confirming}
          title={t("deleteTitle", {
            name: productTitle(editing.group),
            pack: packLabel(editing.pack.packSize, editing.pack.packSizeCode, editing.pack.packCount),
          })}
          body={t("deleteBody")}
          confirmLabel={t("delete")}
          cancelLabel={t("cancel")}
          busy={false}
          onConfirm={deletePack}
          onCancel={() => setConfirming(false)}
        />
      )}

      {/* Add: the category, sub-category or brand was changed: Yes makes a new product, No puts them back */}
      <ConfirmDialog
        open={asking && !editing}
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
