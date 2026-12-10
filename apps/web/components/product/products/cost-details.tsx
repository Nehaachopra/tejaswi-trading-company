"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { RequiredMark } from "~/components/ui/required-mark";
import { asField, parseAmount } from "~/lib/price";

import { MoneyBox } from "../../transaction/shared/figures-table";
import { BreakupTable } from "./breakup-table";

const round2 = (v: number) => Math.round(v * 100) / 100;

// the cost as typed: before GST and with GST, a pack each; `from` is the one typed last, so a new GST % works the
// other out again
export type CostDraft = { cost: string; withGst: string; from: "cost" | "withGst" };
export const emptyCost = (): CostDraft => ({ cost: "", withGst: "", from: "cost" });

// after any change: whichever of the two wasn't typed last, from the GST %
export function settleCost(c: CostDraft, gst: number | null): CostDraft {
  if (gst == null) return c;
  if (c.from === "cost") {
    const v = parseAmount(c.cost);
    return { ...c, withGst: v == null ? "" : asField(round2(v * (1 + gst / 100))) };
  }
  const v = parseAmount(c.withGst);
  return { ...c, cost: v == null ? "" : asField(round2(v / (1 + gst / 100))) };
}

// a pack's cost and a unit's (the pack ÷ the units in it: size × count), before GST, its GST and with GST; null until
// typed (a unit's until the pack size is whole)
export function costFigures(c: CostDraft, gst: number | null, units: number | null) {
  const cost = parseAmount(c.cost);
  const withGst = parseAmount(c.withGst);
  if (cost == null || withGst == null || gst == null) return null;
  const unitCost = units == null ? null : round2(cost / units);
  const unitWithGst = units == null ? null : round2(withGst / units);
  return {
    pack: { cost, gst: round2(withGst - cost), withGst },
    unit: unitCost == null || unitWithGst == null ? null : { cost: unitCost, gst: round2(unitWithGst - unitCost), withGst: unitWithGst },
  };
}

// Purchase cost details: Per unit | Per pack, a row each for Cost, GST and Cost + GST. Cost and Cost + GST are boxes in
// both columns (any fills in the rest); the GST is worked out. The draft keeps the pack's; a unit's is held here while
// typed, so it stays as typed
export function CostDetails({
  unit,
  packName,
  cost,
  gst,
  units,
  onChange,
  invalid,
  required = false,
}: {
  // the unit's name (kg, ltr ...), and the pack's ("25 kg", "1 ltr × 10")
  unit: string;
  packName: string;
  cost: CostDraft;
  gst: number | null;
  // the units in one pack, once the pack size is whole
  units: number | null;
  onChange: (c: CostDraft) => void;
  // needed (stock was entered) and not typed
  invalid: boolean;
  // stock is given: the cost is needed, its rows starred
  required?: boolean;
}) {
  const t = useTranslations("products.items");
  const f = costFigures(cost, gst, units);
  // a unit's cost or cost + GST as typed (null: worked out from the pack's)
  const [unitTyped, setUnitTyped] = useState<{ row: "cost" | "withGst"; value: string } | null>(null);
  // a unit's figure typed → the pack's (× the units in it)
  const toPack = (v: string) => {
    const n = parseAmount(v);
    return n == null || units == null ? "" : asField(round2(n * units));
  };
  const typeUnit = (row: "cost" | "withGst", v: string) => {
    setUnitTyped({ row, value: v });
    onChange(settleCost({ ...cost, [row]: toPack(v), from: row }, gst));
  };
  // (a new pack size works the pack's out again from a unit's typed; the cost started again forgets it)
  useEffect(() => {
    if (unitTyped) onChange(settleCost({ ...cost, [unitTyped.row]: toPack(unitTyped.value), from: unitTyped.row }, gst));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the pack size changes
  }, [units]);
  useEffect(() => {
    if (cost.cost === "" && cost.withGst === "") setUnitTyped(null);
  }, [cost.cost, cost.withGst]);
  // a unit's box: as typed, or worked out
  const unitValue = (row: "cost" | "withGst", v: number | null | undefined) =>
    unitTyped?.row === row ? unitTyped.value : v == null ? "" : asField(v);
  const packHeading = t("form.costPerUnit", { unit: packName });
  return (
    <BreakupTable
      unitHeading={t("form.costPerUnit", { unit })}
      packHeading={packHeading}
      rows={[
        // Cost: before GST, a box a pack
        {
          key: "cost",
          label: (
            <span>
              {t("form.costRow")}
              {required && <RequiredMark />}
            </span>
          ),
          unit: (
            <MoneyBox
              value={unitValue("cost", f?.unit?.cost)}
              maxDigits={6}
              label={`${t("form.costRow")} (${t("form.costPerUnit", { unit })})`}
              invalid={invalid}
              onChange={(v) => typeUnit("cost", v)}
            />
          ),
          pack: (
            <MoneyBox
              value={cost.cost}
              maxDigits={7}
              label={`${t("form.costRow")} (${packHeading})`}
              invalid={invalid}
              onChange={(v) => {
                setUnitTyped(null);
                onChange(settleCost({ ...cost, cost: v, from: "cost" }, gst));
              }}
            />
          ),
        },
        // GST: worked out
        { key: "gst", label: gst == null ? t("gst") : t("gstAmount", { gst }), unit: f?.unit?.gst ?? null, pack: f?.pack.gst ?? null },
        // Cost + GST, under a line: a box a pack
        {
          key: "withGst",
          label: (
            <span>
              {t("form.costWithGst")}
              {required && <RequiredMark />}
            </span>
          ),
          lineAbove: true,
          unit: (
            <MoneyBox
              value={unitValue("withGst", f?.unit?.withGst)}
              maxDigits={6}
              label={`${t("form.costWithGst")} (${t("form.costPerUnit", { unit })})`}
              invalid={invalid}
              onChange={(v) => typeUnit("withGst", v)}
            />
          ),
          pack: (
            <MoneyBox
              value={cost.withGst}
              maxDigits={7}
              label={`${t("form.costWithGst")} (${packHeading})`}
              invalid={invalid}
              onChange={(v) => {
                setUnitTyped(null);
                onChange(settleCost({ ...cost, withGst: v, from: "withGst" }, gst));
              }}
            />
          ),
        },
      ]}
    />
  );
}
