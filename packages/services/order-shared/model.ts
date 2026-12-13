import { z } from "zod";

// the shapes sale and purchase orders share

const idModel = z.string().uuid();

export const orderStatusModel = z.enum(["pending", "completed", "cancelled"]);

// an open row (no brand): the sub-category and pack size (sale and purchase orders alike)
export const openLineModel = z
  .object({
    subCategoryId: idModel,
    packSize: z.number().int().min(1).max(100_000),
    packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
    packCount: z.number().int().min(1).max(10_000),
  })
  .nullable()
  .default(null);

// an open line's pack size as a key (each one once on an order)
export const openLineKey = (o: { subCategoryId: string; packSize: number; packSizeCode: string; packCount: number }) =>
  `${o.subCategoryId}|${o.packSize}|${o.packSizeCode}|${o.packCount}`;

// a purchase (or, for a sale order, a sale) made from the order: one delivery, with its vehicle and how many of each
// item it carried
export const orderDeliveryModel = z.object({
  transactionId: idModel,
  assignedId: z.string(),
  dateTime: z.date(),
  quantity: z.number(),
  vehicleNumber: z.string().nullable(),
  // who recorded it
  byName: z.string(),
  items: z.array(z.object({ productId: idModel, quantity: z.number() })),
});

// what one change to an order was about (as the order_edit_field enum)
export const orderEditFieldModel = z.enum(["item_added", "item_removed", "quantity", "rate", "party", "expected_delivery", "discount", "remarks"]);

export type OrderEditField = z.infer<typeof orderEditFieldModel>;

// one save of an order's changes: when, by whom, and each change (an item's names its product), before and after as
// they read: a quantity, a rate or discount in rupees ("1850.00"), a day (YYYY-MM-DD), a name, remarks
export const orderEditModel = z.object({
  editId: z.string().uuid(),
  at: z.date(),
  byName: z.string(),
  changes: z.array(
    z.object({
      field: orderEditFieldModel,
      productId: z.string().uuid().nullable(),
      // a sale order row of any brand: its name (no product)
      itemName: z.string().nullable(),
      // a product's names and pack size, as it is now (listed, or deleted): to name it once its row is gone
      item: z
        .object({
          category: z.string(),
          subCategory: z.string(),
          title: z.string(),
          packSize: z.number(),
          packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
          packCount: z.number(),
          gstRate: z.number().nullable(),
        })
        .nullable(),
      from: z.string().nullable(),
      to: z.string().nullable(),
    }),
  ),
});

export type OrderEditModel = z.infer<typeof orderEditModel>;

// an order's rows as Edit last showed them: each row's id, how many were ordered and how many had moved (gone out, or
// arrived). None: not checked
export const seenLinesModel = z
  .array(z.object({ lineId: z.string().uuid(), quantity: z.number().int(), moved: z.number().int() }))
  .max(500)
  .nullable()
  .default(null);

export type SeenLinesModel = z.infer<typeof seenLinesModel>;

// our details an order's document is headed with
export const orderCompanyModel = z.object({
  name: z.string(),
  address: z.string(),
  phone: z.string(),
  email: z.string(),
  state: z.string(),
  stateCode: z.string(),
  gstin: z.string(),
  fssai: z.string(),
  jurisdiction: z.string(),
});

// who an order's document is for (its supplier or customer): their short name, phone and default address
export const orderPartyModel = z.object({
  shortName: z.string().nullable(),
  phone: z.string().nullable(),
  address: z
    .object({
      line1: z.string(),
      line2: z.string().nullable(),
      landmark: z.string().nullable(),
      city: z.string(),
      // for filling a sale order's kept address back in when it's edited
      district: z.string().nullable().default(null),
      state: z.string(),
      stateCode: z.string(),
      postalCode: z.string(),
      gstin: z.string().nullable(),
    })
    .nullable(),
});
