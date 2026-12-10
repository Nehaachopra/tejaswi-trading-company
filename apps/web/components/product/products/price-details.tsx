"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { RequiredMark } from "~/components/ui/required-mark";
import { asField, parseAmount } from "~/lib/price";

import { MoneyBox } from "../../transaction/shared/figures-table";
import { BreakupTable } from "./breakup-table";
import type { PackDraft } from "./pack-draft";

const round2 = (v: number) => Math.round(v * 100) / 100;

// Price details' table, as Cost details': Per unit | Per pack, a row each for Price, GST and Price + GST. Price and
// Price + GST are boxes in both columns (any fills in the rest); the GST is worked out. The pack keeps the rate (a
// unit, before GST) and the pack's price with GST; the pack's price before GST and a unit's with GST are held here
// while typed, so they stay as typed
export function PriceDetails({
  pack,
  unit,
  packName,
  units,
  update,
  invalid,
  optional = false,
}: {
  pack: PackDraft;
  // the unit's name (kg, ltr ...), and the pack's ("25 kg", "1 ltr × 10")
  unit: string;
  packName: string;
  // the units in one pack, once the pack size is whole
  units: number | null;
  update: (patch: Partial<PackDraft>) => void;
  // the pack's price is needed and not typed
  invalid: boolean;
  // the price may be left empty (a product added from a purchase order): no star
  optional?: boolean;
}) {
  const t = useTranslations("products.items");
  const gst = parseAmount(pack.gstPercent);
  const rate = parseAmount(pack.rate);
  const price = parseAmount(pack.priceAfterGst);

  // the pack's price before GST as typed (null: worked out from the price with GST)
  const [packTyped, setPackTyped] = useState<string | null>(null);
  // the pack's price before GST: as typed, or the price with GST less its GST
  const packBefore = packTyped != null ? parseAmount(packTyped) : price != null && gst != null ? round2(price / (1 + gst / 100)) : null;
  // the rate from it, as the pack keeps it
  const rateFrom = (v: string) => {
    const n = parseAmount(v);
    return n == null || units == null ? "" : asField(round2(n / units));
  };
  // a unit's price with GST as typed (null: worked out), and the rate from it
  const [unitTyped, setUnitTyped] = useState<string | null>(null);
  const rateFromUnit = (v: string) => {
    const n = parseAmount(v);
    return n == null || gst == null ? "" : asField(round2(n / (1 + gst / 100)));
  };
  // (a new pack size or GST % works the rate out again from whichever price was typed before GST, or a unit's with it)
  useEffect(() => {
    if (packTyped != null) update({ rate: rateFrom(packTyped), from: "rate" });
    else if (unitTyped != null) update({ rate: rateFromUnit(unitTyped), from: "rate" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the pack size or GST % changes
  }, [units, gst]);

  // typing one box forgets what the others held as typed
  const typed = (pack: string | null, unit: string | null) => {
    setPackTyped(pack);
    setUnitTyped(unit);
  };
  // (the pack started again, by another brand or sub-category: nothing is held as typed)
  useEffect(() => {
    if (pack.rate === "" && pack.priceAfterGst === "") typed(null, null);
  }, [pack.rate, pack.priceAfterGst]);

  const unitWithGst = units != null && price != null ? round2(price / units) : null;

  return (
    <BreakupTable
      unitHeading={t("form.costPerUnit", { unit })}
      packHeading={t("form.costPerUnit", { unit: packName })}
      rows={[
        // Price: before GST, a box a unit (the rate) and a box a pack
        {
          key: "price",
          label: (
            <span>
              {t("form.priceRow")}
              {!optional && <RequiredMark />}
            </span>
          ),
          unit: (
            <MoneyBox
              value={pack.rate}
              maxDigits={6}
              label={`${t("form.priceRow")} (${t("form.costPerUnit", { unit })})`}
              invalid={invalid}
              onChange={(v) => {
                typed(null, null);
                update({ rate: v, from: "rate" });
              }}
            />
          ),
          pack: (
            <MoneyBox
              value={packTyped ?? (packBefore == null ? "" : asField(packBefore))}
              maxDigits={7}
              label={`${t("form.priceRow")} (${t("form.costPerUnit", { unit: packName })})`}
              invalid={invalid}
              onChange={(v) => {
                typed(v, null);
                const n = parseAmount(v);
                // the price with GST from it, exact to the paisa
                update({
                  rate: rateFrom(v),
                  priceAfterGst: n == null || gst == null ? "" : asField(round2(n * (1 + gst / 100))),
                  from: "price",
                });
              }}
            />
          ),
        },
        // GST: worked out
        {
          key: "gst",
          label: gst == null ? t("gst") : t("gstAmount", { gst }),
          unit: unitWithGst != null && rate != null ? round2(unitWithGst - rate) : null,
          pack: price != null && packBefore != null ? round2(price - packBefore) : null,
        },
        // Price + GST, under a line: a box a unit and a box a pack
        {
          key: "withGst",
          label: (
            <span>
              {t("priceWithGst")}
              {!optional && <RequiredMark />}
            </span>
          ),
          lineAbove: true,
          unit: (
            <MoneyBox
              value={unitTyped ?? (unitWithGst == null ? "" : asField(unitWithGst))}
              maxDigits={6}
              label={`${t("priceWithGst")} (${t("form.costPerUnit", { unit })})`}
              invalid={invalid}
              onChange={(v) => {
                typed(null, v);
                update({ rate: rateFromUnit(v), from: "rate" });
              }}
            />
          ),
          pack: (
            <MoneyBox
              value={pack.priceAfterGst}
              maxDigits={7}
              label={`${t("priceWithGst")} (${t("form.costPerUnit", { unit: packName })})`}
              invalid={invalid}
              onChange={(v) => {
                typed(null, null);
                update({ priceAfterGst: v, from: "price" });
              }}
            />
          ),
        },
      ]}
    />
  );
}
