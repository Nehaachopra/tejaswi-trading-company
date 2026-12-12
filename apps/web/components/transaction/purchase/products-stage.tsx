"use client";

import { useState } from "react";

import { packLabel, titleCase } from "~/lib/format";

import { PlainTile } from "../shared/plain-tile";
import { ProductsStage as SharedStage } from "../shared/products-stage";
import { OrderBrandPopup } from "./order-brand-popup";
import { ProductDetailsCard } from "./product-details-card";
import { usePurchaseEntry } from "./state";

// a purchase's products stage, on the shared one: every pack size that can be bought (it has a GST %), no price on the
// tiles (the supplier's cost is typed on the product details card); the admin's last tile adds a new product. An
// arrival on a purchase order lists what the order still waits for first; its items with no product yet have + Brand, which makes the
// product from the bill
export function ProductsStage() {
  const { t, ts, isAdmin, products, categories, lines, itemsTotal, setCardFor, buyable, order, orderLeft, orderFull, unlisted, next } = usePurchaseEntry();
  // the order's item its brand is being added to
  const [brandFor, setBrandFor] = useState<string | null>(null);
  const item = unlisted.find((l) => l.id === brandFor);
  return (
    <SharedStage
      products={products}
      categories={categories}
      // (nothing more of an ordered pack size than its order waits for)
      canList={(p) => buyable(p) && !orderFull(p.productId)}
      taken={new Set(lines.map((l) => l.productId))}
      onAdd={setCardFor}
      order={order}
      orderLeft={orderLeft}
      orderExtra={unlisted.map((l) => (
        <PlainTile
          key={l.id}
          phoneShort
          size={packLabel(l.packSize, l.packSizeCode, l.packCount)}
          under={`${titleCase(l.category)} | ${titleCase(l.subCategory)}`}
          strip={
            <>
              <span className="font-heading text-xl font-bold">{(l.quantity - l.received).toLocaleString("en-IN")}</span>
              <span className="text-xs opacity-70">{ts("packsWord", { n: l.quantity - l.received })}</span>
            </>
          }
          actionLabel={ts("brand")}
          onAction={() => setBrandFor(l.id)}
        />
      ))}
      newProduct={isAdmin}
      count={lines.length}
      itemsTotal={itemsTotal}
      onNext={() => void next()}
      noProducts={t("noProducts")}
      allTaken={ts("allInCart")}
      orderDone={t("noMoreFromOrder")}
    >
      <ProductDetailsCard />
      {item && (
        <OrderBrandPopup
          item={item}
          onClose={() => setBrandFor(null)}
          onAdded={(productId) => {
            setBrandFor(null);
            setCardFor(productId);
          }}
        />
      )}
    </SharedStage>
  );
}
