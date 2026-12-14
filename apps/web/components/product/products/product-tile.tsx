"use client";

import { Pencil, Plus, SquarePen } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { RouterOutputs } from "@repo/trpc/client";

import { ADD_ON_IVORY, ICON_BUTTON } from "~/components/ui/page-styles";
import { initials, packLabel, rupees, titleCase } from "~/lib/format";
import { cn } from "~/lib/utils";

import { PackCount } from "../../transaction/shared/pack-count";
import { type PackChip, PackChips } from "./pack-chips";

export type ProductGroup = RouterOutputs["inventory"]["product"]["list"][number];
export type Pack = ProductGroup["packs"][number];

// the product's name as shown: the brand, then the optional name ("India Gate Classic")
export const productTitle = (group: Pick<ProductGroup, "brand" | "name">) =>
  titleCase([group.brand, group.name].filter(Boolean).join(" "));

// the photo for one pack size: only its own, never another pack size's; none until the admin adds one
export const packImage = (_group: unknown, pack: { imageUrl: string | null }) => pack.imageUrl;

// what the card's top half needs: a product's or a godown's product (their pack sizes with a photo each)
type TilePack = PackChip & { imageUrl: string | null };
type TileGroup = Pick<ProductGroup, "brand" | "name" | "categoryName" | "subCategoryName"> & { packs: TilePack[] };

// a product photo, whole: a wide or tall one keeps its shape inside the tinted square (never cropped); until one is
// uploaded, its brand's initials
export function ProductImage({
  group,
  imageUrl,
  className,
}: {
  group: Pick<ProductGroup, "brand">;
  imageUrl: string | null;
  className?: string;
}) {
  return (
    <div
      className={cn(
        // a soft fill behind the initials only; a photo sits on the card itself
        "grid aspect-square place-items-center overflow-hidden rounded-control",
        !imageUrl && "bg-current/6",
        className,
      )}
    >
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- photos come from R2, sized by the tile
        <img src={imageUrl} alt="" className="size-full object-contain" />
      ) : (
        <span aria-hidden className="font-heading text-4xl font-bold opacity-70">
          {initials(group.brand)}
        </span>
      )}
    </div>
  );
}

// the card's top half: pack sizes on top, then the name and sub-category, then the photo; shared by the tile and
// the zoomed price card (`short`: a shorter photo box, the photo kept whole inside it)
export function TileTop({
  group,
  pack,
  onPack,
  onChestnut = false,
  short = false,
  phoneShort = false,
  photoButton,
  onAdd,
}: {
  // the + after the pack sizes (the product's card): opens Add product for this product
  onAdd?: () => void;
  group: TileGroup;
  pack: TilePack;
  onPack: (productId: string) => void;
  onChestnut?: boolean;
  short?: boolean;
  // a shorter photo on a phone only, so a whole row of tiles fits on the screen
  phoneShort?: boolean;
  // a button floating on the photo's top-right corner
  photoButton?: React.ReactNode;
}) {
  const t = useTranslations("products.items");
  return (
    <>
      {/* pack sizes, always on top */}
      <PackChips
        packs={group.packs}
        selected={pack.productId}
        onSelect={onPack}
        label={t("packSizes")}
        onChestnut={onChestnut}
        // the + that adds a pack size stays put at the end while the chips scroll
        end={
          onAdd && (
            <button type="button" aria-label={t("addPack")} title={t("addPack")} onClick={onAdd} className={"p-2 rounded-control hover:bg-chestnut/8"}>
              <Plus className="size-5" aria-hidden />
            </button>
          )
        }
      />

      {/* the name, and the sub-category so two brands' packs are told apart */}
      <div className="min-w-0">
        <p
          className="truncate font-heading text-base font-bold leading-6"
          title={productTitle(group)}
        >
          {productTitle(group)}
        </p>
        <p
          className="truncate text-xs opacity-70"
          title={`${titleCase(group.categoryName)} | ${titleCase(group.subCategoryName)}`}
        >
          {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
        </p>
      </div>

      {/* the photo, with its button over the corner */}
      <div className="relative">
        <ProductImage
          group={group}
          imageUrl={packImage(group, pack)}
          // short: the box's own height wins over the square, and the photo fills its height (kept whole)
          className={cn(
            "w-full",
            short && "h-[110px] grid-rows-[100%] aspect-auto!",
            phoneShort && "max-sm:h-24 max-sm:grid-rows-[100%] max-sm:aspect-auto!",
          )}
        />
        {photoButton}
      </div>
    </>
  );
}

// the card's top half: pack sizes on top, then the name and sub-category, then the photo; shared by the tile and
// the zoomed price card (`short`: a shorter photo box, the photo kept whole inside it)
export function TileTopForPrice({
  group,
  pack,
  short = false,
  photoButton,
}: {
  group: ProductGroup;
  pack: Pack;
  onPack: (productId: string) => void;
  onChestnut?: boolean;
  short?: boolean;
  // a button floating on the photo's top-right corner
  photoButton?: React.ReactNode;
}) {
  return (
    <>
      {/* the name, and the sub-category so two brands' packs are told apart */}
      <div className="min-w-0">
        <p
          className="truncate font-heading text-base font-bold leading-6"
          title={productTitle(group)}
        >
          {productTitle(group)}
        </p>
        <p
          className="truncate text-xs opacity-70"
          title={`${titleCase(group.categoryName)} | ${titleCase(group.subCategoryName)}`}
        >
          {titleCase(group.categoryName)} | {titleCase(group.subCategoryName)}
        </p>
      </div>

      {/* the photo, with its button over the corner */}
      <div className="relative">
        <ProductImage
          group={group}
          imageUrl={packImage(group, pack)}
          // short: the box's own height wins over the square, and the photo fills its height (kept whole)
          className={cn("w-full", short && "h-[110px] grid-rows-[100%] aspect-auto!")}
        />
        {photoButton}
      </div>
    </>
  );
}

// one product: its pack sizes (a + fixed at the end opens Add product for it), name, photo (its pen-in-a-box opens
// Details) and the selected pack's price with a pencil beside it (opens the price card), then
// its quantity under a line
export function ProductTile({
  group,
  onDetails,
  onPrice,
  onAdd,
}: {
  // the + after its pack sizes
  onAdd: () => void;
  group: ProductGroup;
  onDetails: (productId: string) => void;
  onPrice: (productId: string) => void;
}) {
  const t = useTranslations("products.items");
  const [selected, setSelected] = useState(group.packs[0]!.productId);
  const pack = group.packs.find((p) => p.productId === selected) ?? group.packs[0]!;
  // the whole product is inactive when every pack size is
  const active = group.packs.some((p) => p.isActive);
  const name = `${productTitle(group)} ${packLabel(pack.packSize, pack.packSizeCode, pack.packCount)}`;

  return (
    // on the page's ivory card, as a godown's product card: a soft chestnut outline; inactive, dashed
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-control border p-2.5 bg-ivory text-chestnut",
        active ? "border-chestnut/20" : "border-dashed border-chestnut/40",
      )}
    >
      <TileTop
        group={group}
        pack={pack}
        onPack={setSelected}
        onAdd={onAdd}
        photoButton={
          <button
            type="button"
            onClick={() => onDetails(pack.productId)}
            aria-haspopup="dialog"
            aria-label={`${t("details")}: ${name}`}
            title={t("details")}
            className="absolute right-1.5 top-1.5 grid size-[34px] place-items-center rounded-control bg-ivory text-chestnut shadow-[0_1px_2px_rgba(60,25,10,0.08),0_3px_10px_rgba(60,25,10,0.1)] hover:bg-chestnut/8"
          >
            <SquarePen className="size-4" aria-hidden />
          </button>
        }
      />

      {/* the price (GST included) and the pencil that opens the price card; a pack size with no price yet (added from a
          purchase order) shows + Price there instead, opening the same card */}
      {pack.priceAfterGst == null ? (
        <button
          type="button"
          onClick={() => onPrice(pack.productId)}
          aria-haspopup="dialog"
          aria-label={`${t("addPrice")}: ${name}`}
          className={cn(ADD_ON_IVORY, "sm:w-full")}
        >
          <Plus className="size-4" aria-hidden />
          {t("price")}
        </button>
      ) : (
        <div className="flex items-center justify-center gap-2">
          <div className="flex flex-1 rounded-lg p-1 tabular truncate font-heading text-xl font-bold">
            {rupees(pack.priceAfterGst)}
          </div>

          <button
            type="button"
            onClick={() => onPrice(pack.productId)}
            aria-haspopup="dialog"
            aria-label={`${t("editPrice")}: ${name}`}
            title={t("editPrice")}
            className={`${ICON_BUTTON} p-2`}
          >
            <Pencil className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {/* under a line, how many of the picked pack size there are, as a godown's card shows it */}
      <div className="border-t border-chestnut/15 pt-1">
        <PackCount n={pack.quantity} label={t("quantity")} />
      </div>
    </li>
  );
}
