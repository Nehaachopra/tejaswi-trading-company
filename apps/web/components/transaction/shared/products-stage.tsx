"use client";

import { ChevronRight, Plus, ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { FilterMenu } from "~/components/ui/filter-menu";
import { titleCase } from "~/lib/format";
import { Spinner } from "~/components/ui/icons/spinner";
import { cn } from "~/lib/utils";

import { type Pack, type ProductGroup, TileTop } from "../../product/products/product-tile";
import { TILE_GRID } from "./cart-button";
import { STICKY_FOOT } from "./entry-frame";
import { CartTotalRow } from "./cart-cards";

// a part's small heading on the card
const heading = "text-xs font-semibold uppercase tracking-[0.08em] opacity-60";

type Category = { id: string; name: string; subCategories: { id: string; name: string }[] };

// a drawing's products stage: the category and sub-category filters (only
// those with something to list), the tiles of every pack size that can be listed and isn't in the cart, scrolled up
// and down, where Add opens the product details card; in Next's place one
// button, Items | Total and Cart, that goes on to the Cart card. (A sale's and a purchase's are in product-lists)
export function ProductsStage({
  products,
  categories,
  canList,
  taken,
  onAdd,
  badge,
  canAdd = () => true,
  count,
  itemsTotal,
  onNext,
  noProducts,
  allTaken,
  children,
}: {
  products: ProductGroup[];
  categories: Category[];
  // a pack size that can be listed at all (a sale: priced with free stock; a purchase: has a GST %)
  canList: (pack: Pack) => boolean;
  // the pack sizes already in the cart (not listed again)
  taken: Set<string>;
  onAdd: (productId: string) => void;
  // what a tile shows on chestnut under its photo (a sale's price); none: nothing
  badge?: (pack: Pack) => ReactNode;
  // whether a tile has Add (a sale's ordered pack with no stock: no)
  canAdd?: (pack: Pack) => boolean;
  count: number;
  itemsTotal: number;
  onNext: () => void;
  // the empty notes: nothing to list at all, and everything listable already in the cart
  noProducts: string;
  allTaken: string;
  // the product details card
  children?: ReactNode;
}) {
  const t = useTranslations("transactions.sale");

  // the filters: only the categories (and sub-categories) with a pack size to list
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [subCategoryId, setSubCategoryId] = useState<string | null>(null);
  const has = (catId: string, subId?: string) =>
    products.some((g) => g.categoryId === catId && (!subId || g.subCategoryId === subId) && g.packs.some(canList));
  const shownCategories = categories.filter((c) => has(c.id));
  const category = shownCategories.find((c) => c.id === categoryId);
  const subs = (category?.subCategories ?? []).filter((s) => has(category!.id, s.id));

  // the products with a pack size to list that isn't in the cart
  const rest = products
    .filter((g) => (!categoryId || g.categoryId === categoryId) && (!subCategoryId || g.subCategoryId === subCategoryId))
    .map((g) => ({ ...g, packs: g.packs.filter((p) => !taken.has(p.productId) && canList(p)) }))
    .filter((g) => g.packs.length > 0);
  const anyListed = products.some((g) => g.packs.some(canList));

  // the filters: category, then its sub-categories; an open list is over the products
  const filters = (
    <div className="sticky top-16 z-20 -mx-1 flex items-center gap-2 overflow-x-auto bg-ivory px-1 py-2 [scrollbar-width:none]">
      <FilterMenu
        surface="ivory"
        label={t("category")}
        allLabel={t("allCategories")}
        value={categoryId}
        options={shownCategories.map((c) => ({ key: c.id, label: titleCase(c.name) }))}
        onPick={(id) => {
          setCategoryId(id);
          setSubCategoryId(null);
        }}
      />
      <FilterMenu
        surface="ivory"
        label={t("subCategory")}
        allLabel={t("allSubCategories")}
        value={subCategoryId}
        options={subs.map((s) => ({ key: s.id, label: titleCase(s.name) }))}
        onPick={setSubCategoryId}
        disabled={subs.length === 0}
      />
    </div>
  );

  // the products, in rows of two (three wider)
  const restGrid =
    rest.length === 0 ? (
      <p className="py-6 text-center text-sm opacity-70">
        {!anyListed ? noProducts : categoryId ? t("noMatch") : allTaken}
      </p>
    ) : (
      <ul className={TILE_GRID}>
        {rest.map((g) => (
          <Tile key={g.key} group={g} badge={badge} canAdd={canAdd} onAdd={onAdd} />
        ))}
      </ul>
    );

  return (
    <div className="flex flex-col gap-4">
      <h3 className={cn(heading, "-mb-2 min-w-0 truncate")}>{t("products")}</h3>
      {filters}

      {/* the products, as tall as they come (the page scrolls) */}
      {restGrid}

      <div className={STICKY_FOOT}>
        <ToCartButton count={count} itemsTotal={itemsTotal} onNext={onNext} />
      </div>

      {/* the product details card, over the page, for the pack size being added or changed */}
      {children}
    </div>
  );
}

// in Next's place, one button: Items | Total and Cart; a tap goes on to the Cart card (`busy`: something is being
// read before it does)
export function ToCartButton({ count, itemsTotal, onNext, busy = false }: { count: number; itemsTotal: number; onNext: () => void; busy?: boolean }) {
  const t = useTranslations("transactions.sale");
  return (
    <button
      type="button"
      data-recheck
      onClick={onNext}
      className="mt-2 flex w-full items-center justify-between overflow-hidden rounded-control bg-chestnut px-2 text-ivory shadow-[0_0_5px_0] shadow-chestnut/40 transition-colors hover:shadow-chestnut/60"
    >
      <CartTotalRow count={count} itemsTotal={itemsTotal} />
      <span className="flex shrink-0 items-center gap-3 px-2">
        {busy ? <Spinner className="size-5" /> : <ShoppingCart className="size-5 shrink-0" aria-hidden />}
        {t("cart")}
        <ChevronRight className="size-4 shrink-0" aria-hidden />
      </span>
    </button>
  );
}

// a product with pack sizes to list: its chips, name and photo (shorter on a phone); under the photo, on chestnut, what
// the transaction shows there (a sale's price, how many packs are left or free: "12 packs");
// then Add, which opens the product details card for the pack size picked (none: "No stock"). One with no pack size to
// add is greyed out
export function Tile({
  group,
  badge,
  canAdd,
  onAdd,
  offLabel,
  phoneShort = true,
}: {
  // said in place of Add when a pack size can't be added ("No stock" unless given)
  offLabel?: string;
  // a shorter photo and tighter edges on a phone; false: the same card on every screen (a sale's)
  phoneShort?: boolean;
  group: ProductGroup;
  badge?: (pack: Pack) => ReactNode;
  canAdd: (pack: Pack) => boolean;
  onAdd: (productId: string) => void;
}) {
  const t = useTranslations("transactions.sale");
  // the first pack size that can be added
  const first = group.packs.find(canAdd) ?? group.packs[0]!;
  const [picked, setPicked] = useState(first.productId);
  const pack = group.packs.find((p) => p.productId === picked) ?? first;
  // none of them can be added: greyed out
  const none = !group.packs.some(canAdd);
  const strip = badge?.(pack);
  return (
    <li className={cn("flex min-w-0 flex-col gap-2 rounded-control border border-chestnut/15 p-3.5", phoneShort && "max-sm:p-2.5", none && "opacity-55")}>
      <TileTop group={group} pack={pack} onPack={setPicked} phoneShort={phoneShort} />
      <div className="mt-auto flex flex-col items-center justify-center gap-2">
        {strip != null && (
          <div className="tabular flex w-full items-baseline justify-center gap-1 truncate">{strip}</div>
        )}
        {canAdd(pack) ? (
          <button
            type="button"
            onClick={() => onAdd(pack.productId)}
            className="flex w-full items-center justify-center gap-2 rounded-control border border-chestnut/35 p-2 text-xs font-semibold hover:bg-chestnut/[0.06]"
          >
            <Plus className="size-4.5" aria-hidden /> {t("add")}
          </button>
        ) : (
          <span className="flex min-h-9 items-center text-xs font-semibold opacity-70">{offLabel ?? t("noStock")}</span>
        )}
      </div>
    </li>
  );
}
