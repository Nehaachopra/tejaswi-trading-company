"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

import { NewProductCard } from "../shared/new-product-card";
import { PackCount } from "../shared/pack-count";
import { BrowseProducts } from "../shared/product-lists/browse-products";
import { PartHeading } from "../shared/product-lists/parts";
import { StageFoot } from "./stage-foot";
import { usePurchaseEntry } from "./state";

// a purchase's products (or past the order's items, on an arrival), on the shared list: every pack size that can be
// bought (it has a GST %), with how many there are now. An arrival: not what the order has (any brand's too), which comes
// from its own items. The admin's last card adds a new product
// (made when the purchase is saved)
// (`nested`: under the order's items in their stage's box, with its own heading and filters; the stage has the Cart)
export function BrowseStage({ nested = false }: { nested?: boolean }) {
  const {
    t,
    ts,
    heldNow,
    isAdmin,
    isNew,
    products,
    lines,
    buyable,
    order,
    orderLine,
    setCardFor,
    addNew,
    bringBack,
    openItem,
    browse,
    setBrowse,
    billQueue,
  } = usePurchaseEntry();
  const [adding, setAdding] = useState(false);
  // the one just added: its card opens once the form has it
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    if (made === null) return;
    openItem(made);
    setMade(null);
  }, [made, openItem]);
  const listed = products.map((g) => ({
    ...g,
    // (not a bill's item still to add: it's above, with the bill's)
    packs: g.packs.filter(
      (p) =>
        buyable(p) &&
        orderLine(p.productId) === null &&
        !billQueue.some((b) => b.productId === p.productId && !lines.some((l) => l.productId === p.productId)),
    ),
  }));
  return (
    <div className="flex flex-col gap-4">
      {nested && <PartHeading label={ts("otherProducts")} />}
      <BrowseProducts
        products={listed}
        flat={nested}
        inCart={lines.map((l) => l.productId)}
        canAdd={() => true}
        onAdd={setCardFor}
        // how many there are now; a pack size added on this form (none held yet): New
        badge={(p) =>
          isNew(p.productId) ? (
            <span className="flex w-full flex-1 items-center justify-center gap-2 rounded-lg p-1 font-heading text-xl font-bold">
              <Sparkles className="size-3.5 shrink-0" fill="currentColor" aria-hidden />
              {t("newPack")}
            </span>
          ) : (
            <PackCount n={heldNow(p.productId)} label={ts("quantity")} className="justify-center" />
          )
        }
        browse={browse}
        setBrowse={setBrowse}
        empty={t(order ? "noOthers" : "noProducts")}
        backAbove={!!order}
        extra={
          isAdmin && (
            // (one of an item the order waits for goes on that item)
            <NewProductCard
              tileClassName="min-w-0"
              open={adding}
              onOpen={() => setAdding(true)}
              onClose={() => setAdding(false)}
              products={products}
              onAdd={(p) => setMade(addNew(p))}
              onBringBack={(group, pack) => setMade(bringBack(group, pack))}
            />
          )
        }
      />
      {!nested && <StageFoot />}
    </div>
  );
}
