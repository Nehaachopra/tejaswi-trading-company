import { z } from "zod";

export const packSizeCodeModel = z.enum(["KGS", "LTR", "BOX", "PCS"]);

// names are stored lowercase; the app capitalises them for display
const nameModel = z.string().trim().min(1).max(50).transform((v) => v.toLowerCase());

const rupeesModel = z.number().nonnegative().multipleOf(0.01);

const gstPercentModel = z.number().min(0).max(100).multipleOf(0.01);

export const packSizeModel = z.object({
  productId: z.string().uuid(),
  packSizeCode: packSizeCodeModel,
  packSize: z.number().int(),
  // how many of that size make one pack (1 ltr × 10); 1 for most
  packCount: z.number().int(),
  hsn8Digit: z.string().nullable(),
  quantity: z.number().int(),
  reservedQuantity: z.number().int(),
  unreservedQuantity: z.number().int(),
  // how many of its sub-category and pack size are free, every brand together, less what orders naming no brand hold:
  // it can be sold up to this too (below 0: none)
  sizeFree: z.number().int(),
  // units sold so far, less sale returns
  quantitySold: z.number().int(),
  // null until the price is set
  priceAfterGst: z.number().nullable(),
  priceBeforeGst: z.number().nullable(),
  gstPercent: z.number().nullable(),
  // null until the first purchase
  weightedAverageCost: z.number().nullable(),
  // this pack size's own photo, if it has one
  imageUrl: z.string().nullable(),
  isActive: z.boolean(),
});

export type PackSizeModel = z.infer<typeof packSizeModel>;

// one card on /product: a brand (and optional name) within a sub-category, with its pack sizes
export const productGroupModel = z.object({
  key: z.string(),
  categoryId: z.string().uuid(),
  categoryName: z.string(),
  subCategoryId: z.string().uuid(),
  subCategoryName: z.string(),
  brand: z.string(),
  name: z.string().nullable(),
  // the 4-digit HSN shared by its pack sizes; each pack size may add its own 8-digit one
  hsn4Digit: z.string().nullable(),
  // the first photo among its pack sizes, shown for any pack size without its own
  imageUrl: z.string().nullable(),
  packs: z.array(packSizeModel),
});

export type ProductGroupModel = z.infer<typeof productGroupModel>;

export const listProductsInputModel = z
  .object({
    search: z.string().trim().max(50).optional(),
    categoryId: z.string().uuid().optional(),
    subCategoryId: z.string().uuid().optional(),
    includeInactive: z.boolean().default(false),
  })
  .default({ includeInactive: false });

export type ListProductsInputModel = z.infer<typeof listProductsInputModel>;

// the category and sub-category must already exist; they are managed on their own
// a product photo: one uploaded to this app's own /uploads for now, or a full https link (a CDN later)
export const imageUrlModel = z.string().max(500).regex(/^(https:\/\/|\/uploads\/)/, "Not an image link.");

// added from a purchase order (fromPurchase): the selling price may be left for later; the GST % is always given
// the packs in each godown: each godown once, whole packs
const openingStockModel = z
  .array(z.object({ godownId: z.string().uuid(), quantity: z.number().int().min(1).max(1_000_000) }))
  .max(100)
  .default([])
  .refine((rows) => new Set(rows.map((r) => r.godownId)).size === rows.length, "Each godown can be listed once.");

// Edit product's cost (a pack, before GST) and opening stock, while no transaction has moved the pack size
export const openingInputModel = z.object({ cost: rupeesModel.max(9_999_999).optional(), openingStock: openingStockModel });

export type OpeningInputModel = z.infer<typeof openingInputModel>;

// what Edit product shows of it: whether the cost and stock can change, and the pack size (both: no transaction and no
// order has it), the cost a pack, and the packs in each godown now
export const productOpeningModel = z.object({
  editable: z.boolean(),
  sizeEditable: z.boolean(),
  cost: z.number().nullable(),
  rows: z.array(z.object({ godownId: z.string().uuid(), quantity: z.number().int() })),
});

export type ProductOpeningModel = z.infer<typeof productOpeningModel>;

export const productIdInputModel = z.object({ productId: z.string().uuid() });

export const createProductInputModel = z.object({
  fromPurchase: z.boolean().default(false),
  // an existing category and sub-category, or a new one's name: a new one is made in the same save as the product,
  // so a form left unsaved (or a save that fails) leaves nothing behind. A new category has no sub-categories yet
  categoryId: z.string().uuid().optional(),
  newCategoryName: nameModel.optional(),
  subCategoryId: z.string().uuid().optional(),
  newSubCategoryName: nameModel.optional(),
  brand: nameModel,
  name: nameModel.optional(),
  hsn4Digit: z.string().regex(/^\d{4}$/).optional(),
  hsn8Digit: z.string().regex(/^\d{8}$/).optional(),
  imageUrl: imageUrlModel.optional(),
  packs: z
    .array(
      z.object({
        packSizeCode: packSizeCodeModel,
        packSize: z.number().int().positive(),
        packCount: z.number().int().positive().max(9999).default(1),
        gstPercent: gstPercentModel,
        priceAfterGst: rupeesModel.optional(),
        // its cost a pack before GST (optional): the starting weighted average cost
        cost: rupeesModel.max(9_999_999).optional(),
        // the packs already in godowns when it's added: each godown once, whole packs; needs the cost
        openingStock: openingStockModel,
        // switched off in Other details: added, but hidden from the cards (a product from a purchase is always active)
        isActive: z.boolean().default(true),
      }),
    )
    .min(1)
    .refine(
      (packs) => new Set(packs.map((p) => `${p.packSizeCode}:${p.packSize}:${p.packCount}`)).size === packs.length,
      "Each pack size can be listed once.",
    ),
})
  .refine((p) => (p.categoryId === undefined) !== (p.newCategoryName === undefined), { message: "Select a category.", path: ["categoryId"] })
  .refine((p) => (p.subCategoryId === undefined) !== (p.newSubCategoryName === undefined), { message: "Select a sub-category.", path: ["subCategoryId"] })
  .refine((p) => p.newCategoryName === undefined || p.newSubCategoryName !== undefined, { message: "A new category needs a new sub-category.", path: ["subCategoryId"] })
  .refine((p) => p.fromPurchase || p.packs.every((pack) => pack.priceAfterGst !== undefined), {
  message: "Give the selling price.",
  path: ["packs"],
})
  // opening stock needs its cost, and a product added from a purchase or its order takes neither (both come with it)
  .refine((p) => p.packs.every((pack) => pack.openingStock.length === 0 || pack.cost !== undefined), {
    message: "Give the cost for the opening stock.",
    path: ["packs"],
  })
  .refine((p) => !p.fromPurchase || p.packs.every((pack) => pack.openingStock.length === 0 && pack.cost === undefined), {
    message: "A product added from a purchase gets its stock and cost from it.",
    path: ["packs"],
  });

export type CreateProductInputModel = z.input<typeof createProductInputModel>;

export const updatePriceInputModel = z.object({
  productId: z.string().uuid(),
  priceAfterGst: rupeesModel,
  // GST is set per pack size and may change with the price
  gstPercent: gstPercentModel.optional(),
});

export type UpdatePriceInputModel = z.infer<typeof updatePriceInputModel>;

// "recent": the last 5 price changes, however far apart
export const historyRangeModel = z.enum(["3m", "fy", "all", "recent"]);

export const priceHistoryInputModel = z.object({
  productId: z.string().uuid(),
  range: historyRangeModel.default("fy"),
});

export type PriceHistoryInputModel = z.input<typeof priceHistoryInputModel>;

export const priceHistoryModel = z.object({
  // selling price steps, oldest first; the first point may predate the range so the line starts at its edge
  prices: z.array(
    z.object({
      // ISO strings: there is no transformer, so a Date would reach the browser as a string anyway
      at: z.string(),
      priceAfterGst: z.number(),
      gstPercent: z.number(),
      changedByName: z.string(),
    }),
  ),
  costs: z.array(z.object({ at: z.string(), weightedAverageCost: z.number() })),
});

export type PriceHistoryModel = z.infer<typeof priceHistoryModel>;

// one pack size's last 5 purchases, for the purchase order's cost chart
export const costHistoryInputModel = z.object({ productId: z.string().uuid() });

export type CostHistoryInputModel = z.input<typeof costHistoryInputModel>;

export const costHistoryModel = z.object({
  // oldest first: the purchase's invoice date and what one pack cost with GST (after its discount)
  costs: z.array(z.object({ at: z.string(), costAfterGst: z.number() })),
});

export type CostHistoryModel = z.infer<typeof costHistoryModel>;

// a product is all the pack sizes of one brand (and name) in one sub-category; these change all of them,
// or just the pack sizes listed
const productIdsModel = z.array(z.string().uuid()).min(1);

// brand, name, where it sits and its HSN, for every pack size of the product; with one pack size's own
// unit, size, GST % and active switch
export const updateDetailsInputModel = z.object({
  productIds: productIdsModel,
  // as Add product: an existing one's id or a new one's name, made in this save
  categoryId: z.string().uuid().optional(),
  newCategoryName: nameModel.optional(),
  subCategoryId: z.string().uuid().optional(),
  newSubCategoryName: nameModel.optional(),
  brand: nameModel,
  name: nameModel.nullable(),
  // 4 digits (shared by the pack sizes) or 8 (this pack size's own; its first 4 are shared)
  hsn: z.string().regex(/^(\d{4}|\d{8})$/).nullable(),
  pack: z.object({
    productId: z.string().uuid(),
    packSizeCode: packSizeCodeModel,
    packSize: z.number().int().positive().max(99999),
    packCount: z.number().int().positive().max(9999),
    // a new GST % keeps the price with GST and works the rest out again
    gstPercent: gstPercentModel,
    isActive: z.boolean(),
  }),
  // one pack size's photo, changed along with the details; null removes it
  image: z.object({ productId: z.string().uuid(), imageUrl: imageUrlModel.nullable() }).optional(),
  // this pack size's cost and opening stock (only while no transaction has moved it)
  opening: openingInputModel.optional(),
})
  .refine((p) => (p.categoryId === undefined) !== (p.newCategoryName === undefined), { message: "Select a category.", path: ["categoryId"] })
  .refine((p) => (p.subCategoryId === undefined) !== (p.newSubCategoryName === undefined), { message: "Select a sub-category.", path: ["subCategoryId"] })
  .refine((p) => p.newCategoryName === undefined || p.newSubCategoryName !== undefined, { message: "A new category needs a new sub-category.", path: ["subCategoryId"] })
  .refine((p) => p.opening === undefined || p.opening.openingStock.length === 0 || p.opening.cost !== undefined, { message: "Please enter the cost.", path: ["opening"] });

export type UpdateDetailsInputModel = z.infer<typeof updateDetailsInputModel>;

export const setProductsActiveInputModel = z.object({ productIds: productIdsModel, isActive: z.boolean() });

export type SetProductsActiveInputModel = z.infer<typeof setProductsActiveInputModel>;

// only pack sizes nothing refers to (no stock, order, purchase, sale or stock count) can be deleted
export const deleteProductsInputModel = z.object({ productIds: productIdsModel });

export type DeleteProductsInputModel = z.infer<typeof deleteProductsInputModel>;

// who is acting, for the price change log
export type ActorModel = { id: string; name: string };
