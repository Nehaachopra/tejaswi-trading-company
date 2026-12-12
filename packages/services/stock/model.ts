import { z } from "zod";

const idModel = z.string().uuid();

const packSizeCodeModel = z.enum(["KGS", "LTR", "BOX", "PCS"]);

// one pack size inside a godown: its quantity there only (the godown view shows no reserved split)
export const godownPackModel = z.object({
  productId: idModel,
  packSizeCode: packSizeCodeModel,
  packSize: z.number().int(),
  packCount: z.number().int(),
  quantity: z.number().int(),
  imageUrl: z.string().nullable(),
});

// a product card inside a godown card: image, category, sub-category, brand, then its pack sizes
export const godownProductModel = z.object({
  key: z.string(),
  categoryName: z.string(),
  subCategoryName: z.string(),
  brand: z.string(),
  name: z.string().nullable(),
  imageUrl: z.string().nullable(),
  packs: z.array(godownPackModel),
});

// one godown card on /stock
export const godownStockModel = z.object({
  godownId: idModel,
  godownName: z.string(),
  // the main godown: returned items go into it
  isMain: z.boolean(),
  beingCounted: z.boolean(),
  // who typed its last count, while it is being counted
  countingBy: z.string().nullable(),
  // owned or rented: a tag on its card
  ownership: z.enum(["rented", "owned"]),
  // a godown or an office: offices get a tag on their card
  type: z.enum(["godown", "office"]),
  productCount: z.number().int(),
  products: z.array(godownProductModel),
});

export type GodownStockModel = z.infer<typeof godownStockModel>;

// one pack size across godowns: the total, what orders reserve, what's free, and each godown's share
export const productStockModel = z.object({
  productId: idModel,
  quantity: z.number().int(),
  reservedQuantity: z.number().int(),
  unreservedQuantity: z.number().int(),
  godowns: z.array(z.object({ godownId: idModel, godownName: z.string(), quantity: z.number().int() })),
});

export type ProductStockModel = z.infer<typeof productStockModel>;

export const productStockInputModel = z.object({ productId: idModel });

export type ProductStockInputModel = z.infer<typeof productStockInputModel>;

// moving stock between godowns; lengths follow stock_moves: vehicle number 15, remarks 100
export const moveStockInputModel = z
  .object({
    productId: idModel,
    fromGodownId: idModel,
    toGodownId: idModel,
    quantity: z.number().int().positive().max(1_000_000),
    vehicleNumber: z
      .string()
      .transform((v) => v.replace(/\s+/g, "").toUpperCase())
      .pipe(z.string().max(15).regex(/^[A-Z0-9]*$/, "A vehicle number is letters and digits."))
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
    remarks: z
      .string()
      .trim()
      .max(100)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
  })
  .refine((m) => m.fromGodownId !== m.toGodownId, { path: ["toGodownId"], message: "Pick two different godowns." });

export type MoveStockInputModel = z.input<typeof moveStockInputModel>;

export const stockMoveModel = z.object({
  id: idModel,
  productId: idModel,
  productName: z.string(),
  fromGodownId: idModel,
  fromGodownName: z.string(),
  fromGodownType: z.enum(["godown", "office"]),
  toGodownId: idModel,
  toGodownName: z.string(),
  toGodownType: z.enum(["godown", "office"]),
  quantity: z.number().int(),
  vehicleNumber: z.string().nullable(),
  remarks: z.string().nullable(),
  movedByName: z.string(),
  movedAt: z.date(),
});

export type StockMoveModel = z.infer<typeof stockMoveModel>;

// the move history, newest first; filter by a godown (in or out) or a pack size, page with `before`
export const listMovesInputModel = z
  .object({
    godownId: idModel.optional(),
    productId: idModel.optional(),
    before: z.coerce.date().optional(),
    // a month's first and last moment in India (Moves history's Month filter)
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .default({ limit: 50 });

export type ListMovesInputModel = z.infer<typeof listMovesInputModel>;

// the months Moves history can be narrowed to: each month (in India) holding a move, newest first
export const moveMonthModel = z.object({ year: z.number().int(), month: z.number().int().min(1).max(12) });

export type MoveMonthModel = z.infer<typeof moveMonthModel>;

// one change for the stock engine: a pack size in a godown goes up (+) or down (−) by whole packs.
// `reserved` says which part of the product's total it touches: an order's dispatch takes reserved
// stock, everything else (purchases, walk-in sales, returns, counts) the unreserved part
// beforeCount: packs that left (or came into) a godown before its count began, said so on the form: they may change
// it while it's being counted (the count's app quantity is taken at Submit, so it matches what the counter found)
// `forOrder`: packs leaving for an order that names no brand, out of what it held of their size (its row already holds
// that much less)
export type StockChange = { productId: string; godownId: string; delta: number; reserved?: boolean; forOrder?: boolean; beforeCount?: boolean };

// who is acting, for the move log
export type ActorModel = { id: string; name: string };
