"use client";

import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { FieldMessage } from "~/components/ui/field-message";
import { ICON_BUTTON } from "~/components/ui/page-styles";
import { packLabel } from "~/lib/format";

import { productTitle } from "../../../product/products/product-tile";
import { fieldRow } from "../../../transaction/shared/form-basics";
import { QuantityBox } from "../../../transaction/shared/pack-parts";
import { PACK_TAG, ProductHead } from "../../../transaction/shared/product-details-card";
import type { GodownProduct } from "../../godowns/product-face";
import { COUNT_MAX } from "./count-max";

type CountPack = GodownProduct["packs"][number];

// one pack size's count, in a popup laid out as the sale's product details card: the pack chip and ✕ on top, the photo
// with the name and category | sub-category, then Place (Godown / Office and its name), then Quantity on the left and its box on the right, then Save. The box
// starts with the count saved so far; Save with it empty marks it red and says so under Save. ✕, a tap on the dim
// area or Escape closes without saving
export function CountPopup({
  group,
  pack,
  value,
  place,
  onSave,
  onClose,
}: {
  // where it's being counted: Godown / Office and its name
  group: GodownProduct;
  pack: CountPack;
  value: string;
  place: string;
  onSave: (value: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("stock.count.take");
  const tc = useTranslations("stock.count");
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;
  const [typed, setTyped] = useState(value);
  const [tried, setTried] = useState(false);
  const missing = tried && typed === "";
  // whether the current tap began on the dim area (see below)
  const downOnDim = useRef(false);

  // the page behind doesn't scroll, and Escape closes
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Save: a number typed (0 too) is kept and the popup closes; empty, the box turns red with the reason under Save
  const save = () => {
    setTried(true);
    if (typed === "") return;
    onSave(typed);
    onClose();
  };

  return createPortal(
    // the dim, blurred page; a tap on it closes. The card sits in the middle. A tap closes only when it also began on
    // the dim: on a phone, tapping the box opens the keyboard, the card shifts up, and the tap's click would otherwise
    // land on the dim where the box used to be
    <div className="fixed inset-0 z-50 animate-fade-in overflow-y-auto bg-[rgba(30,12,6,0.62)] backdrop-blur-[3px]">
      <div
        onPointerDown={(e) => (downOnDim.current = e.target === e.currentTarget)}
        onClick={(e) => {
          if (downOnDim.current && e.target === e.currentTarget) onClose();
          downOnDim.current = false;
        }}
        className="flex min-h-full items-center justify-center p-4"
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-label={name}
          className="on-ivory flex w-[min(360px,100%)] min-w-0 animate-zoom-in flex-col gap-3 rounded-control bg-ivory p-4 text-chestnut shadow-[0_12px_40px_rgba(0,0,0,0.4)]"
        >
          {/* the pack chip on top, ✕ on the right */}
          <div className="flex justify-between">
            <span className={PACK_TAG}>{packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}</span>
            <button type="button" onClick={onClose} aria-label={t("close")} className={`${ICON_BUTTON} p-2`}>
              <X className="size-5" aria-hidden />
            </button>
          </div>

          {/* the photo, the name and category | sub-category */}
          <ProductHead group={group} pack={pack} />

          {/* Place: where it's being counted, plain text */}
          <div className={`${fieldRow} border-t border-chestnut/15 pt-3`}>
            <span>{t("place")}</span>
            <span className="flex min-h-11 items-center font-semibold">{place}</span>
          </div>

          {/* Quantity on the left, its box on the right; Enter saves */}
          <form
            className={fieldRow}
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <span>{tc("quantity")}</span>
            <QuantityBox
              value={typed}
              onChange={(v) => {
                setTyped(v);
                setTried(false);
              }}
              min={0}
              max={COUNT_MAX}
              maxDigits={7}
              keepZero
              autoFocus
              label={t("countedOf", { product: name })}
              invalid={missing}
            />
          </form>

          {/* Save, always tappable; under it what's missing, once tapped */}
          <div className="mt-1 flex flex-col gap-2">
            <button
              type="button"
              onClick={save}
              className="flex min-h-12 w-full items-center justify-center rounded-control bg-chestnut font-heading text-lg font-bold text-ivory"
            >
              {t("save")}
            </button>
            {missing && <FieldMessage className="mt-0">{t("enterCount")}</FieldMessage>}
          </div>
        </section>
      </div>
    </div>,
    document.body,
  );
}
