"use client";

import { ChevronLeft, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { ConfirmDialog } from "~/components/ui/confirm-dialog";
import { FieldMessage } from "~/components/ui/field-message";
import { Hint } from "~/components/ui/hint";
import { Sheet } from "~/components/ui/sheet";
import { Switch } from "~/components/ui/switch";
import { toast } from "~/components/ui/toast";
import { packLabel, titleCase } from "~/lib/format";
import { parseAmount } from "~/lib/price";
import { cn } from "~/lib/utils";
import { useProductActions } from "~/providers/products";
import { useNewCategories } from "~/providers/categories";

import { RequiredMark } from "~/components/ui/required-mark";

import { PlainRows } from "../../transaction/shared/amount-table";
import { fieldRow, pickRow } from "../../transaction/shared/form-basics";
import { categoryError } from "../categories/category-errors";
import { GstPicker } from "./gst-picker";
import {
  type DetailsDraft,
  draftFrom,
  draftOk,
  draftProblems,
  ProductDetails,
  settleDraft,
} from "./product-details";
import { RatePriceFields } from "./rate-price-fields";
import { type ProductGroup, productTitle } from "./product-tile";

// a part's heading, as the payment's Breakup is headed
const heading = "-mb-1 text-xs font-semibold uppercase tracking-[0.08em] opacity-60";
// the line and room above the second and third parts
const part = "mt-2.5 border-t border-chestnut/15 pt-[18px]";

const round2 = (v: number) => Math.round(v * 100) / 100;

// the popup's parts, in order
const STEPS = ["product", "price", "other"] as const;
type Step = (typeof STEPS)[number];

// one pack size's Edit popup, opened from the pen on its card's photo, in three parts sliding across (as Add product's
// two): Product details (all changeable) with Next, Price details (rate and price changeable) with Next, then Other
// details (Quantity details read only, and Active) with Save details; each later part with ‹ back on top. The bin
// (only with no quantity left) and ✕ sit beside the title
export function ProductSheet({
  group,
  packId,
  onClose,
}: {
  group: ProductGroup | null;
  packId: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("products.items");
  const {
    updateDetails: update,
    updatePrice,
    remove,
    refreshProducts,
    refreshPrices,
    dropPack,
  } = useProductActions();
  const resolveCategories = useNewCategories();
  // the delete confirmation is open
  const [confirming, setConfirming] = useState(false);
  // "Create a new product?" is open (Save details with the category, sub-category or brand changed), and which of
  // its answers is being saved
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState<"all" | "one">("all");
  // the details, then the price, are being saved
  const [busy, setBusy] = useState(false);
  const pack = group?.packs.find((p) => p.productId === packId) ?? null;

  const [draft, setDraft] = useState<DetailsDraft | null>(null);
  // the part showing: Product details, Price details, then Other details; each part's fields go red once its button
  // was tapped
  const [step, setStep] = useState<Step>("product");
  const [tried, setTried] = useState(false);
  const [triedOther, setTriedOther] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const activeLabel = useId();

  // the three parts side by side, sliding across; the frame as tall as the one showing
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const at = STEPS.indexOf(step);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const shown = paneRefs.current[at];
    if (!shown) return;
    const fit = () => setHeight(shown.offsetHeight);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(shown);
    return () => watch.disconnect();
  }, [at, packId]);
  // on sliding on, the cursor goes to the ‹ row of the part shown
  const backRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const slide = (to: Step) => {
    setStep(to);
    const i = STEPS.indexOf(to);
    if (i > 0) setTimeout(() => backRefs.current[i]?.focus({ preventScroll: true }), 320);
  };
  const [error, setError] = useState<string | null>(null);

  // copy the saved details once when it opens (or opens on another pack size): a live refresh while it's open
  // doesn't overwrite what's being typed
  useEffect(() => {
    if (!group || !pack) return setDraft(null);
    setDraft(draftFrom(group, pack));
    setStep("product");
    setTried(false);
    setTriedOther(false);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it opens on a pack size
  }, [pack?.productId]);

  if (!group || !pack || !draft)
    return (
      <Sheet open={false} title="" closeLabel="" onClose={onClose}>
        {null}
      </Sheet>
    );

  const change = (patch: Partial<DetailsDraft>) => {
    setError(null);
    setDraft((d) => (d ? settleDraft(d, patch) : d));
  };

  // a ‹ row back to the part before
  const backRow = (i: number) => (
    <button
      ref={(el) => {
        backRefs.current[i] = el;
      }}
      type="button"
      onClick={() => slide(STEPS[i - 1]!)}
      className="flex min-h-12 w-full items-center gap-1.5 border-b border-chestnut/15 text-left text-sm font-semibold"
    >
      <ChevronLeft className="size-5 shrink-0" aria-hidden />
      {STEPS[i - 1] === "product" ? t("productDetails") : t("priceDetails")}
    </button>
  );

  // each part right: the product's details, then the price
  const problems = draftProblems(draft);
  const productOk =
    !problems.subCategoryId && !problems.brand && !problems.packSize && !problems.hsn;
  const otherOk = !problems.gst && !problems.price;

  // the category, sub-category or brand is no longer the saved one
  const saved = draftFrom(group, pack);
  const moved =
    draft.categoryId !== saved.categoryId ||
    draft.subCategoryId !== saved.subCategoryId ||
    draft.brand.trim().toLowerCase() !== saved.brand.trim().toLowerCase();

  // Save details: with the category, sub-category or brand changed, ask first whether a new product is wanted
  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!draft) return;
    // Next: on to Price details once the product's details are right, then on to Other details once the price is
    if (step === "product") {
      setTried(true);
      if (productOk && !photoBusy) slide("price");
      return;
    }
    if (step === "price") {
      setTriedOther(true);
      if (otherOk) slide("other");
      return;
    }
    // Save details: an earlier part gone wrong since slides back to it
    if (!productOk) return slide("product");
    if (!otherOk) return slide("price");
    if (!draftOk(draft) || photoBusy) return;
    // a product with one pack size has nothing to choose between
    if (moved && group!.packs.length > 1) return setAsking(true);
    void saveDetails("all");
  }

  // Undo changes: the category, sub-category and brand go back to the saved ones; everything else typed stays
  function undoMove() {
    setAsking(false);
    change({
      categoryId: saved.categoryId,
      subCategoryId: saved.subCategoryId,
      brand: saved.brand,
    });
  }

  // save everything at once; a new GST % keeps the price with GST. "all": the category, sub-category, brand and HSN
  // go on every pack size of the product. "one": only this pack size takes them, so it leaves the others and becomes
  // a product of its own, with its stock, price and history
  async function saveDetails(scope: "all" | "one") {
    if (!draft) return;
    setSaving(scope);
    setBusy(true);
    // the price with GST, saved only when it was changed
    const price = parseAmount(draft.price)!;
    const newPrice = () =>
      updatePrice.mutateAsync({
        productId: pack!.productId,
        priceAfterGst: price,
        gstPercent: Number(draft.gst),
      });
    // a new category or sub-category typed is made first; removed again if the save fails
    let newOnes: Awaited<ReturnType<typeof resolveCategories>> | null = null;
    try {
      newOnes = await resolveCategories(draft.categoryId, draft.subCategoryId!);
      // a pack size with no price yet needs one before its details can be saved
      if (pack!.priceAfterGst == null) await newPrice();
      await update.mutateAsync({
        productIds: scope === "one" ? [pack!.productId] : group!.packs.map((p) => p.productId),
        categoryId: newOnes.categoryId,
        subCategoryId: newOnes.subCategoryId,
        brand: draft.brand,
        name: draft.name.trim() || null,
        hsn: draft.hsn || null,
        pack: {
          productId: pack!.productId,
          packSizeCode: draft.packSizeCode,
          packSize: Number(draft.packSize),
          packCount: Number(draft.packCount),
          gstPercent: Number(draft.gst),
          isActive: draft.isActive,
        },
        // the photo is this pack size's own, sent only when it was changed
        image:
          draft.imageUrl !== saved.imageUrl
            ? { productId: pack!.productId, imageUrl: draft.imageUrl }
            : undefined,
      });
      if (pack!.priceAfterGst != null && price !== pack!.priceAfterGst) await newPrice();
      // made inactive: off the cards at once
      if (!draft.isActive && pack!.isActive) dropPack(pack!.productId, false);
      toast.success(
        t("form.toast.saved", {
          name: `${titleCase(draft.brand.trim())} ${packLabel(Number(draft.packSize), draft.packSizeCode, Number(draft.packCount))}`,
        }),
      );
      refreshProducts();
      refreshPrices(pack!.productId);
      setAsking(false);
      onClose();
    } catch (err) {
      await newOnes?.undo();
      setAsking(false);
      const key = categoryError(err);
      setError(
        t(
          `form.errors.${key === "hasProducts" ? "inactive" : key === "invalidName" ? "check" : key}`,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  // only a pack size with no quantity left (none in stock, none reserved) can be deleted
  const canDelete = pack.quantity === 0 && pack.reservedQuantity === 0;
  const name: string = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  // delete, once confirmed: off the cards and the sheet closed at once; back with a red toast if the server refuses
  // (an open order still has it, or stock arrived meanwhile)
  function deletePack() {
    const productId = pack!.productId;
    setConfirming(false);
    dropPack(productId, true);
    onClose();
    toast.success(t("toast.deleted", { pack: name }));
    remove.mutate(
      { productIds: [productId] },
      {
        onSettled: refreshProducts,
        onError: (err) => {
          const key = categoryError(err);
          toast.error(
            t(`errors.${key === "hasProducts" ? "used" : key === "invalidName" ? "failed" : key}`),
          );
        },
      },
    );
  }

  // price details: the typed price with GST, split by the GST % typed above
  const price = parseAmount(draft.price);
  const gst = Number(draft.gst) || 0;
  const before = price == null ? null : round2(price / (1 + gst / 100));
  const priceRows = [
    { key: "before", label: t("priceBeforeGst"), amount: before },
    {
      key: "gst",
      label: t("gstAmount", { gst }),
      amount: price == null || before == null ? null : round2(price - before),
      plus: true,
    },
    { key: "total", label: t("priceWithGst"), amount: price, tone: "total" as const },
  ];

  // quantity details: free and reserved, adding up to the quantity held
  const count = (n: number) => n.toLocaleString("en-IN");
  const quantityRows = [
    { key: "free", label: t("available"), amount: 0, text: count(pack.unreservedQuantity) },
    { key: "reserved", label: t("reserved"), amount: 0, text: count(pack.reservedQuantity) },
    {
      key: "total",
      label: t("quantity"),
      amount: 0,
      text: count(pack.quantity),
      tone: "total" as const,
    },
  ];

  return (
    <Sheet
      popup
      open
      title={`${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`}
      closeLabel={t("close")}
      onClose={onClose}
      // beside the title: the bin (only while no quantity is left), then ✕; plain chestnut icons, no borders
      actions={
        <>
          {canDelete && (
            <button
              type="button"
              aria-label={t("deletePack", { pack: name })}
              title={t("delete")}
              onClick={() => setConfirming(true)}
              className="grid shrink-0 place-items-center rounded-control p-2 hover:bg-chestnut/8"
            >
              <Trash2 className="size-5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            aria-label={t("close")}
            onClick={onClose}
            className="grid shrink-0 place-items-center rounded-control p-2 hover:bg-chestnut/8"
          >
            <X className="size-5" aria-hidden />
          </button>
        </>
      }
    >
      <form onSubmit={save} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div
            className="overflow-clip transition-[height] duration-300 motion-reduce:transition-none"
            style={{ height }}
          >
            <div
              className="flex w-[300%] items-start transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ transform: `translateX(-${(at * 100) / 3}%)` }}
            >
              {/* Product details: all changeable */}
              <div
                ref={(el) => {
                  paneRefs.current[0] = el;
                }}
                inert={step !== "product"}
                className="flex w-1/3 min-w-0 flex-col gap-5 px-5 py-5 [&>*]:shrink-0"
              >
                <h3 className={heading}>{t("productDetails")}</h3>
                <ProductDetails
                  draft={draft}
                  onChange={change}
                  onPhotoBusy={setPhotoBusy}
                  tried={tried}
                />
              </div>

              {/* Price details: ‹ back on top; GST %, rate and price (either filling in the other), then the split */}
              <div
                ref={(el) => {
                  paneRefs.current[1] = el;
                }}
                inert={step !== "price"}
                className="flex w-1/3 min-w-0 flex-col gap-5 px-5 pb-5 [&>*]:shrink-0"
              >
                {backRow(1)}
                <h3 className={heading}>{t("priceDetails")}</h3>
                <div className={pickRow}>
                  <span>
                    {t("gstLabel")}
                    <RequiredMark />
                  </span>
                  <GstPicker
                    value={draft.gst}
                    onPick={(gst) => change({ gst })}
                    invalid={triedOther && problems.gst}
                    pickEnd
                  />
                </div>
                <RatePriceFields
                  unit={t(`form.units.${draft.packSizeCode}`)}
                  rate={draft.rate}
                  price={draft.price}
                  onRate={(rate) => change({ rate })}
                  onPrice={(price) => change({ price })}
                  priceInvalid={triedOther && problems.price}
                  rows
                />
                <PlainRows rows={priceRows} />
              </div>

              {/* Other details: ‹ back on top; the quantity (read only), then Active with its hint */}
              <div
                ref={(el) => {
                  paneRefs.current[2] = el;
                }}
                inert={step !== "other"}
                className="flex w-1/3 min-w-0 flex-col gap-5 px-5 pb-5 [&>*]:shrink-0"
              >
                {backRow(2)}
                <h3 className={heading}>{t("quantityDetails")}</h3>
                <PlainRows rows={quantityRows} />

                {/* Active, as the godown popup's: off hides it from the cards (saved with Save details) */}
                <div className={cn(fieldRow, part)}>
                  <span id={activeLabel}>{t("form.active")}</span>
                  <span className="flex min-h-11 items-center">
                    <Switch
                      on={draft.isActive}
                      onFlip={(isActive) => change({ isActive })}
                      labelledBy={activeLabel}
                    />
                  </span>
                  <Hint className="text-xs">{t("form.activeHint")}</Hint>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Next (Save details on Other details), then what's missing on the part showing */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={busy} disabled={photoBusy}>
            {step === "other" ? t("form.saveDetails") : t("form.next")}
          </SubmitButton>
          {(step === "product"
            ? tried && !productOk
            : step === "price" && triedOther && !otherOk) && (
            <FieldMessage className="mt-0">{t("form.errors.fill")}</FieldMessage>
          )}
          {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
        </footer>
      </form>

      {/* the confirmation before deleting */}
      <ConfirmDialog
        open={confirming}
        title={t("deleteTitle", {
          name: productTitle(group),
          pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
        })}
        body={t("deleteBody")}
        confirmLabel={t("delete")}
        cancelLabel={t("cancel")}
        busy={false}
        onConfirm={deletePack}
        onCancel={() => setConfirming(false)}
      />

      {/* the category, sub-category or brand was changed: this pack size becomes a new product, or every pack size
          changes, or the three go back */}
      <ConfirmDialog
        open={asking}
        tone="plain"
        title={t("form.newProduct.title")}
        body={t("form.newProduct.bodyEdit", {
          pack: packLabel(pack.packSize, pack.packSizeCode, pack.packCount),
          name: productTitle(group),
        })}
        confirmLabel={t("form.newProduct.yes")}
        cancelLabel={t("form.newProduct.no")}
        busy={busy && saving === "one"}
        onConfirm={() => void saveDetails("one")}
        extra={{
          label: t("form.newProduct.all"),
          busy: busy && saving === "all",
          onClick: () => void saveDetails("all"),
        }}
        onCancel={undoMove}
      />
    </Sheet>
  );
}
