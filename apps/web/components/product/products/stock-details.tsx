"use client";

import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { NumberInput } from "~/components/ui/number-input";
import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { cn } from "~/lib/utils";

import { PickMenu } from "../../stock/pick-menu";
import { input as fieldInput } from "../../transaction/shared/form-basics";

// whole packs in one godown, at most
const MAX_PACKS = 1_000_000;

// one row as typed: the godown picked and how many packs are in it
export type StockRow = { key: string; godownId: string | null; quantity: string };
export const newStockRow = (): StockRow => ({
  key: crypto.randomUUID(),
  godownId: null,
  quantity: "",
});

// a row left empty counts for nothing; one half filled (a godown with no packs, or packs with no godown) is wrong
const filled = (r: StockRow) => r.godownId !== null || r.quantity !== "";
export const rowWrong = (r: StockRow) =>
  filled(r) && (r.godownId === null || !(Number(r.quantity) > 0));
// the rows given in full, as the API takes them
export const stockInput = (rows: StockRow[]) =>
  rows
    .filter((r) => r.godownId !== null && Number(r.quantity) > 0)
    .map((r) => ({ godownId: r.godownId!, quantity: Number(r.quantity) }));

// Stock details: a row per godown (the godown's dropdown, how many packs, the bin), + Godown once each row's godown is
// picked (while godowns are left), then Total packs. All optional: no row filled is no stock
export function StockDetails({
  rows,
  onChange,
  godowns,
  tried,
}: {
  rows: StockRow[];
  onChange: (rows: StockRow[]) => void;
  godowns: { id: string; name: string }[];
  // Save was tapped: a half-filled row goes red
  tried: boolean;
}) {
  const t = useTranslations("products.items");
  const set = (key: string, patch: Partial<StockRow>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const total = stockInput(rows).reduce((a, r) => a + r.quantity, 0);
  const used = new Set(rows.map((r) => r.godownId));

  return (
    <div className="flex flex-col gap-3.5">
      {/* Godown | Quantity, a line under the headings (none until a row is added) */}
      {rows.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)_7.5rem_2.25rem] items-start gap-x-2 gap-y-3 text-sm">
          <span className="text-xs font-semibold opacity-60">{t("form.godown")}</span>
          <span className="text-right text-xs font-semibold opacity-60">{t("quantity")}</span>
          <span />
          <div className="col-span-full -my-1 border-t border-chestnut/15" />

          {rows.map((r) => {
            const bad = tried && rowWrong(r);
            // each godown once: the ones other rows took aren't offered
            const options = godowns.filter((g) => g.id === r.godownId || !used.has(g.id));
            return (
              <div key={r.key} className="contents">
                <PickMenu<string | null>
                  label={t("form.godown")}
                  current={godowns.find((g) => g.id === r.godownId)?.name ?? t("form.pickGodown")}
                  options={options}
                  picked={r.godownId}
                  onPick={(id) => set(r.key, { godownId: id })}
                  invalid={bad && r.godownId === null}
                  inFlow
                  matchWidth
                />
                <NumberInput
                  value={r.quantity}
                  maxDigits={7}
                  max={MAX_PACKS}
                  placeholder="0"
                  onChange={(v) => set(r.key, { quantity: v.replace(/^0+/, "") })}
                  aria-label={`${t("quantity")}: ${godowns.find((g) => g.id === r.godownId)?.name ?? ""}`}
                  aria-invalid={(bad && !(Number(r.quantity) > 0)) || undefined}
                  className={cn(fieldInput(bad && !(Number(r.quantity) > 0)), "tabular text-right")}
                />
                {/* the bin: the row goes, even the only one (+ Godown brings a first row back) */}
                <button
                  type="button"
                  onClick={() => onChange(rows.filter((x) => x.key !== r.key))}
                  aria-label={t("form.removeGodown")}
                  title={t("form.removeGodown")}
                  className={cn(ICON_BUTTON, "size-11 text-danger")}
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* + Godown, once every row's godown is picked, while a godown is left to pick */}
      {godowns.length > rows.length && rows.every((r) => r.godownId !== null) && (
        <button
          type="button"
          onClick={() => onChange([...rows, newStockRow()])}
          className={ADD_ON_IVORY}
        >
          <Plus className="size-4" aria-hidden /> {t("form.addGodown")}
        </button>
      )}

      {/* how many packs in all, under a line (once there's a row) */}
      {rows.length > 0 && (
        <div className="tabular flex items-baseline justify-between gap-3 border-t border-chestnut/15 pt-2.5 text-sm">
          <span>{t("form.totalPacks")}</span>
          <span className="text-base font-bold">{total.toLocaleString("en-IN")}</span>
        </div>
      )}
    </div>
  );
}
