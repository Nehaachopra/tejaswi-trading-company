"use client";

import { useEffect, useState } from "react";

import { emptyPack } from "../../product/products/pack-draft";
import { AddTile } from "../shared/add-tile";
import { TILE_GRID } from "../shared/cart-button";
import { NewProductCard } from "../shared/new-product-card";
import { type Browse, BrowseProducts } from "../shared/product-lists/browse-products";
import { AddOthersButton, PartHeading, StageBox } from "../shared/product-lists/parts";
import { BrowseStage } from "./browse-stage";
import { StageFoot } from "./stage-foot";
import { type BillItem, usePurchaseEntry } from "./state";

// a purchase whose bill Auto fill read, laid out as an arrival's order items: the product's card for each of the bill's
// items that is one of our products and not in the cart yet, with only its pack size and Add (no quantity; its details
// card opens with the bill's price and quantity, for the godowns), in any order. Under them the bill's items not ours yet, as dashed cards: a tap opens Add product filled
// with what the bill says, a new category, sub-category or brand each in its own popup over it; added, its card opens.
// Then Add other products, the rest under a line
export function BillStage() {
  const {
    t,
    isAdmin,
    billQueue,
    setBillProduct,
    categories,
    products,
    packOf,
    lines,
    setCardFor,
    openItem,
    addNew,
    bringBack,
  } = usePurchaseEntry();
  const inCart = (id: string | null) => id !== null && lines.some((l) => l.productId === id);
  // other products: shown once Add other products is tapped (already, with one not on the bill in the cart)
  const [othersShown, setOthersShown] = useState(() =>
    lines.some((l) => !billQueue.some((b) => b.productId === l.productId)),
  );
  const [browse, setBrowse] = useState<Browse>({ categoryId: null, subCategoryId: null, brand: null });
  // the new one in Add product, and the one just made (its card opens once the form has it)
  const [adding, setAdding] = useState<BillItem | null>(null);
  const [made, setMade] = useState<string | null>(null);
  useEffect(() => {
    if (made === null || !packOf(made)) return;
    openItem(made);
    setMade(null);
    // (once it's in the form's products)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made, products]);

  // ours, still to add: each product with only the bill's pack sizes not in the cart yet
  const onBill = new Set(billQueue.flatMap((b) => (b.productId && !inCart(b.productId) ? [b.productId] : [])));
  const billProducts = products
    .map((g) => ({ ...g, packs: g.packs.filter((p) => onBill.has(p.productId)) }))
    .filter((g) => g.packs.length > 0);
  // not ours yet (the admin's: staff can't add a product)
  const fresh = isAdmin ? billQueue.filter((b) => !b.productId) : [];

  // what Add product opens with: the item's sub-category (and so its category), brand, name, pack, HSN and GST %
  const seedOf = ({ item }: BillItem) => {
    const category = categories.find((c) => c.subCategories.some((s) => s.id === item.subCategoryId));
    return {
      categoryId: category?.id ?? null,
      subCategoryId: category ? item.subCategoryId : null,
      brand: item.brand,
      name: item.name,
      hsn: item.hsn,
      pack: {
        ...emptyPack(0, item.packSizeCode ?? "KGS"),
        packSize: item.packSize !== null ? String(item.packSize) : "",
        packCount: String(item.packCount ?? 1),
        gstPercent: item.gstPercent !== null ? String(item.gstPercent) : "",
      },
    };
  };
  const add = (id: string) => {
    if (adding) setBillProduct(adding.key, id);
    setMade(id);
  };

  return (
    <div className="flex flex-col gap-4">
      <StageBox>
        {billProducts.length > 0 && (
          <div className="flex flex-col gap-3">
            <PartHeading label={t("autoFill.onBill")} />
            <BrowseProducts
              flat
              products={billProducts}
              inCart={lines.map((l) => l.productId)}
              canAdd={() => true}
              onAdd={setCardFor}
              browse={browse}
              setBrowse={setBrowse}
              empty=""
              backAbove={false}
            />
          </div>
        )}
        {/* the bill's items not ours yet, each a dashed card with the bill's words */}
        {fresh.length > 0 && (
          <div className="flex flex-col gap-3">
            <PartHeading label={t("autoFill.newHeading")} />
            <ul className={TILE_GRID}>
              {fresh.map((b) => (
                <AddTile
                  key={b.key}
                  label={b.item.description || t("autoFill.unnamed")}
                  onClick={() => setAdding(b)}
                />
              ))}
            </ul>
          </div>
        )}
        {/* Add other products under the bill's items; once tapped, other products under a line */}
        {othersShown ? (
          <div className="mt-4 border-t border-chestnut/15 pt-4">
            <BrowseStage nested />
          </div>
        ) : (
          <AddOthersButton onClick={() => setOthersShown(true)} className="flex w-full sm:w-fit" />
        )}
      </StageBox>
      <StageFoot />
      <NewProductCard
        tile={false}
        open={adding !== null}
        onOpen={() => {}}
        onClose={() => setAdding(null)}
        seed={adding ? seedOf(adding) : undefined}
        // (no sub-category of ours fits: the category and sub-category to add, as the bill names them)
        suggest={
          adding && !adding.item.subCategoryId && adding.item.categoryName
            ? { category: adding.item.categoryName, sub: adding.item.subCategoryName }
            : undefined
        }
        products={products}
        onAdd={(p) => add(addNew(p))}
        onBringBack={(group, pack) => add(bringBack(group, pack))}
      />
    </div>
  );
}
