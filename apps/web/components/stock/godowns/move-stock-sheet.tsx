"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { fieldClass, SubmitButton } from "~/components/ui/card-form";
import { FieldMessage } from "~/components/ui/field-message";
import { NumberInput } from "~/components/ui/number-input";
import { Sheet } from "~/components/ui/sheet";
import { toast } from "~/components/ui/toast";
import { packLabel } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useGodownActions } from "~/providers/stock";
import type { RouterOutputs } from "@repo/trpc/client";

import { productTitle } from "../../product/products/product-tile";
import { fieldRow } from "../../transaction/shared/form-basics";
import { PACK_TAG, ProductHead } from "../../transaction/shared/product-details-card";
import { PickMenu } from "../pick-menu";
import type { GodownProduct } from "./product-face";

type GodownCard = RouterOutputs["inventory"]["stock"]["byGodown"][number];
type Pack = GodownProduct["packs"][number];

// what the popup opens on: a pack size in a godown (its card's Move button)
export type MoveStart = { fromGodownId: string; productId: string };

// lengths follow stock_moves: vehicle number 15, remarks 100
const VEHICLE_MAX = 15;
const REMARKS_MAX = 100;

const box = (bad: boolean) =>
  cn("min-h-11 w-full min-w-0 px-3 text-base placeholder:text-chestnut/50", fieldClass(bad));

// move one pack size out of a godown, as a popup: the product as sale's product details card shows it (its pack chip,
// then the photo with the name and category | sub-category), then rows, label left and value right: From, To (each
// place named Godown or Office first), what's available, the quantity (never past what's available), the vehicle
// number and remarks
export function MoveStockSheet({
  start,
  cards,
  onClose,
}: {
  start: MoveStart | null;
  cards: GodownCard[];
  onClose: () => void;
}) {
  const t = useTranslations("stock.move");
  const tg = useTranslations("stock.godowns");
  const { move, refreshMoved, refreshStock } = useGodownActions();

  const [toId, setToId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [remarks, setRemarks] = useState("");
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState<{ group: GodownProduct; pack: Pack } | null>(null);

  // each time it opens, start empty
  useEffect(() => {
    if (!start) return;
    setToId(null);
    setQuantity("");
    setVehicle("");
    setRemarks("");
    setTried(false);
    setError(null);
    setSeen(null);
  }, [start]);

  // the pack size and where it's moving from, found in the latest stock (it updates live)
  const from = cards.find((c) => c.godownId === start?.fromGodownId);
  const liveGroup = from?.products.find((g) =>
    g.packs.some((p) => p.productId === start?.productId),
  );
  const livePack = liveGroup?.packs.find((p) => p.productId === start?.productId);
  useEffect(() => {
    if (liveGroup && livePack) setSeen({ group: liveGroup, pack: livePack });
  }, [liveGroup, livePack]);
  // if another device moves the last of it out, the popup stays, showing none left
  const group = liveGroup ?? seen?.group;
  const pack = livePack ?? (seen ? { ...seen.pack, quantity: 0 } : undefined);
  const locked = !!from?.beingCounted;
  // where it can go: any other godown not being counted
  const receivers = cards.filter((c) => c.godownId !== from?.godownId && !c.beingCounted);
  const to = receivers.find((c) => c.godownId === toId);
  // a place's name with what it is first ("Godown Peenya", "Office Hebbal")
  const placeName = (c: GodownCard) => `${c.type === "office" ? tg("office") : tg("godown")} ${c.godownName}`;

  // what's missing or wrong (the quantity is cut at what's available as it's typed; it can still be over when someone
  // else moves some out meanwhile)
  const qty = /^\d+$/.test(quantity) ? Number(quantity) : 0;
  const over = !!pack && qty > pack.quantity;
  const bad = { to: !to, quantity: qty < 1 || over };
  const show = (field: keyof typeof bad) => tried && bad[field];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (!from || !group || !pack) return;
    // why it can't move at all, said under Save
    if (receivers.length === 0) return setError(t("noOther"));
    if (locked) return setError(t("errors.counting"));
    if (pack.quantity === 0) return setError(t("errors.none", { from: from.godownName }));
    if (bad.to || bad.quantity) return;
    try {
      await move.mutateAsync({
        productId: pack.productId,
        fromGodownId: from.godownId,
        toGodownId: to!.godownId,
        quantity: qty,
        vehicleNumber: vehicle,
        remarks,
      });
      toast.success(
        tg("toast.moved", {
          quantity: qty.toLocaleString("en-IN"),
          pack: `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`,
          to: to!.godownName,
        }),
      );
      refreshMoved();
      onClose();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      setError(
        t(
          `errors.${code === undefined ? "network" : code === "PRECONDITION_FAILED" ? "stock" : code === "CONFLICT" ? "counting" : "failed"}`,
        ),
      );
      refreshStock();
    }
  }

  return (
    <Sheet popup open={!!start} title={t("title")} closeLabel={t("close")} onClose={onClose}>
      {from && group && pack && (
        <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
            {/* the product, as sale's product details card shows it: the pack chip, then the photo, name and category */}
            <div className="flex min-w-0 flex-col gap-2">
              <span className={PACK_TAG}>{packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}</span>
              <ProductHead group={group} pack={pack} />
            </div>

            {/* From: the godown it was opened on */}
            <div className={fieldRow}>
              <span>{t("from")}</span>
              <span className="flex min-h-11 min-w-0 items-center text-base font-medium">
                <span className="truncate">{placeName(from)}</span>
              </span>
            </div>

            {/* To: any other godown or office not being counted */}
            <div className={fieldRow}>
              <span>{t("to")}</span>
              <PickMenu
                label={t("to")}
                current={to ? placeName(to) : t("pick")}
                options={receivers.map((c) => ({ id: c.godownId, name: placeName(c) }))}
                picked={toId}
                // (the list opens in place, pushing the rows below down, so the popup's edge never cuts it off)
                inFlow
                onPick={(id) => {
                  setError(null);
                  setToId(id);
                }}
                invalid={show("to")}
              />
              {show("to") && <FieldMessage className="mt-0">{t("errors.pickTo")}</FieldMessage>}
            </div>

            {/* what's available in From */}
            <div className={fieldRow}>
              <span>{t("available")}</span>
              <span className="tabular flex min-h-11 items-center text-base font-medium">
                {pack.quantity.toLocaleString("en-IN")}
              </span>
            </div>

            {/* how many to move (cut at what's available as it's typed) */}
            <label className={fieldRow}>
              <span>{t("quantity")}</span>
              <NumberInput
                value={quantity}
                maxDigits={7}
                onChange={(v) => {
                  setError(null);
                  setQuantity(v === "" ? "" : String(Math.min(Number(v), pack.quantity)));
                }}
                aria-invalid={show("quantity") || over || undefined}
                className={cn(box(show("quantity") || over), "tabular")}
              />
              {over ? (
                <FieldMessage className="mt-0">
                  {t("errors.tooMany", {
                    from: from.godownName,
                    count: pack.quantity.toLocaleString("en-IN"),
                  })}
                </FieldMessage>
              ) : (
                show("quantity") && (
                  <FieldMessage className="mt-0">{t("errors.quantity")}</FieldMessage>
                )
              )}
            </label>

            {/* vehicle number and remarks, both optional, as rows */}
            <label className={fieldRow}>
              <span>{t("vehicle")}</span>
              <input
                value={vehicle}
                maxLength={VEHICLE_MAX}
                autoCapitalize="characters"
                onChange={(e) => setVehicle(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
                placeholder="KA01AB1234"
                className={cn(box(false), "uppercase")}
              />
            </label>
            <label className={fieldRow}>
              <span>{t("remarks")}</span>
              <input
                value={remarks}
                maxLength={REMARKS_MAX}
                onChange={(e) => setRemarks(e.target.value)}
                className={box(false)}
              />
            </label>
          </div>

          {/* Move stock, and the one line saying what's wrong under it */}
          <footer className="flex shrink-0 flex-col gap-3 border-t border-chestnut/15 px-5 py-4">
            <SubmitButton busy={move.isPending}>{t("save")}</SubmitButton>
            {tried && (bad.to || bad.quantity) && !over && !error && (
              <FieldMessage className="mt-0">{t("errors.fill")}</FieldMessage>
            )}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </footer>
        </form>
      )}
    </Sheet>
  );
}
