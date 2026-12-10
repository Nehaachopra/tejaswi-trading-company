// Edit product's starting values: a pack size's saved details as a draft; and the letters a brand may have
import { titleCase } from "~/lib/format";
import { asField, rateFromPackPrice, unitsIn } from "~/lib/price";

import type { Pack, ProductGroup } from "./product-tile";

type Code = Pack["packSizeCode"];

// one pack size's details as typed
export type DetailsDraft = {
  categoryId: string;
  subCategoryId: string | null;
  brand: string;
  name: string;
  packSizeCode: Code;
  packSize: string;
  // how many of that size make one pack (1 ltr × 10)
  packCount: string;
  hsn: string;
  gst: string;
  // the rate per unit (before GST) and the price with GST: either one fills in the other
  rate: string;
  price: string;
  imageUrl: string | null;
  isActive: boolean;
};

// the saved details as a draft, copied once when the drawer opens
export const draftFrom = (group: ProductGroup, pack: Pack): DetailsDraft => ({
  categoryId: group.categoryId,
  subCategoryId: group.subCategoryId,
  brand: titleCase(group.brand),
  name: group.name ? titleCase(group.name) : "",
  packSizeCode: pack.packSizeCode,
  packSize: String(pack.packSize),
  packCount: String(pack.packCount),
  hsn: pack.hsn8Digit ?? group.hsn4Digit ?? "",
  gst: pack.gstPercent == null ? "" : String(pack.gstPercent),
  rate: pack.priceAfterGst == null ? "" : asField(rateFromPackPrice(pack.priceAfterGst, unitsIn(pack), pack.gstPercent ?? 0)),
  price: pack.priceAfterGst == null ? "" : asField(pack.priceAfterGst),
  imageUrl: pack.imageUrl,
  isActive: pack.isActive,
});

// a brand: letters, digits, spaces and & . ' - (India Gate, 24 Mantra, Dr. Oetker)
export const brandChars = (v: string) => v.replace(/[^\p{L}\d &.'-]/gu, "");
