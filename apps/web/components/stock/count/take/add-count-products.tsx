"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { Sheet } from "~/components/ui/sheet";
import { useCountActions } from "~/providers/stock-count";

import { OpeningStock, quantityOk } from "../../godowns/opening-stock";
import { countError } from "./count-error";

// + Product while counting a godown: the Add godown form's product list (category and sub-category, each product with a
// box per pack size), less the pack sizes already on the godown's list; Add puts every pack size given a count on it
export function AddCountProducts({
  open,
  godownId,
  listed,
  onClose,
}: {
  open: boolean;
  godownId: string;
  // pack sizes on the list already
  listed: Set<string>;
  onClose: () => void;
}) {
  const t = useTranslations("stock.count.take");
  const { addProducts, adding } = useCountActions();
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const typed = Object.entries(quantities).filter(([, v]) => v.trim() !== "");
  const wrong = new Set(typed.filter(([, v]) => !quantityOk(v)).map(([id]) => id));
  const none = typed.length === 0;

  // closing starts it afresh next time
  const close = () => {
    setQuantities({});
    setTried(false);
    setError(null);
    onClose();
  };

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (none || wrong.size > 0) return;
    try {
      await addProducts({
        godownId,
        items: typed.map(([productId, v]) => ({ productId, quantity: Number(v) })),
      });
      close();
    } catch (err) {
      setError(t(`errors.${countError(err)}`));
    }
  }

  return (
    <Sheet popup open={open} title={t("addTitle")} closeLabel={t("close")} onClose={close}>
      <form onSubmit={(e) => void add(e)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <OpeningStock
            quantities={quantities}
            hide={listed}
            showHint={false}
            onChange={(productId, v) => {
              setError(null);
              setQuantities((q) => ({ ...q, [productId]: v }));
            }}
            wrong={tried ? wrong : new Set()}
          />
        </div>

        {/* Add, and the one line saying what's wrong under it */}
        <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
          <SubmitButton busy={adding}>{t("add")}</SubmitButton>
          {tried && none && <FieldMessage className="mt-0">{t("errors.addNone")}</FieldMessage>}
          {tried && wrong.size > 0 && (
            <FieldMessage className="mt-0">{t("errors.addQuantity")}</FieldMessage>
          )}
          {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
        </footer>
      </form>
    </Sheet>
  );
}
