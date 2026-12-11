import { z } from "zod";

import { orderEditModel } from "../order-edit/model";

const idModel = z.string().uuid();

// a calendar day as YYYY-MM-DD (the order's own date, the expected delivery)
const dayModel = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

// rupees with at most 2 decimals, within the money columns
const rupeesModel = z.number().min(0).max(9_999_999_999_999).multipleOf(0.01);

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

// one row of a new purchase order, as a sale order's: a product named (a brand picked), or open (no brand: the
// sub-category and pack size, the brand picked when it arrives), how many and the rate per pack before GST (none: no
// price agreed, settled at the purchase). No discount
// a product added on the order's row (a new category, sub-category, brand or pack size): kept in the form until the order
// is saved, then made in the same save, with no selling price (as one added on a purchase). One pack size
export const orderNewProductInputModel = z
  .object({
    // an existing category and sub-category, or a new one's name (a new category needs a new sub-category)
    categoryId: idModel.optional(),
    newCategoryName: z.string().trim().min(1).max(50).optional(),
    subCategoryId: idModel.optional(),
    newSubCategoryName: z.string().trim().min(1).max(50).optional(),
    brand: z.string().trim().min(1).max(50),
    // (a new pack size of a brand with a name: that name)
    name: z.string().trim().min(1).max(50).optional(),
    packs: z
      .array(
        z.object({
          packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
          packSize: z.number().int().positive().max(100_000),
          packCount: z.number().int().positive().max(9999),
          gstPercent: z.number().min(0).max(100).multipleOf(0.01),
        }),
      )
      .length(1),
  })
  .refine((p) => (p.categoryId === undefined) !== (p.newCategoryName === undefined), { message: "Select a category.", path: ["categoryId"] })
  .refine((p) => (p.subCategoryId === undefined) !== (p.newSubCategoryName === undefined), { message: "Select a sub-category.", path: ["subCategoryId"] })
  .refine((p) => p.newCategoryName === undefined || p.newSubCategoryName !== undefined, { message: "A new category needs a new sub-category.", path: ["subCategoryId"] });

export type OrderNewProductInputModel = z.infer<typeof orderNewProductInputModel>;

// a new product's key, to tell two rows adding the same one apart: its category, sub-category, brand, name and pack size
const newKey = (p: OrderNewProductInputModel) =>
  `new:${[p.categoryId ?? p.newCategoryName, p.subCategoryId ?? p.newSubCategoryName, p.brand, p.name ?? "", p.packs[0]!.packSize, p.packs[0]!.packSizeCode, p.packs[0]!.packCount].join("|").toLowerCase()}`;

export const purchaseOrderLineInputModel = z
  .object({
    productId: idModel.nullable().default(null),
    open: openLineModel,
    // a product added on this row, made when the order is saved
    newProduct: orderNewProductInputModel.nullable().default(null),
    quantity: z.number().int().min(1).max(99_999),
    rateBeforeGst: rupeesModel.max(9_999_999.99).nullable().default(null),
  })
  .refine((l) => [l.productId, l.open, l.newProduct].filter((x) => x !== null).length === 1, { message: "Pick the pack size.", path: ["productId"] });

export type PurchaseOrderLineInputModel = z.infer<typeof purchaseOrderLineInputModel>;

// someone not yet a supplier: kept by name (letters and spaces) and a mobile number on the order; they become a
// supplier when the purchase from the order is recorded
export const orderSupplierInputModel = z.object({
  name: z.string().trim().min(1).max(150).regex(/^[a-zA-Z ]*$/, "A name has only letters and spaces."),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "A 10-digit mobile number."),
});

// a new purchase order, as a sale order: a supplier picked, or a name and phone given (one of the two), the items (each
// pack size once), an optional expected delivery and remarks; no discount. Its date is the day it's made, never typed
export const createPurchaseOrderInputModel = z
  .object({
    partyId: idModel.nullable().default(null),
    supplier: orderSupplierInputModel.nullable().default(null),
    expectedDeliveryDate: dayModel.nullable().default(null),
    lines: z.array(purchaseOrderLineInputModel).min(1, "Add an item.").max(100),
    remarks: z.string().trim().max(1000).nullable().default(null),
    // made when the form opened: a second save with it (a retry, a double tap) gets the first one's result
    saveKey: z.string().uuid().nullable().default(null),
  })
  .superRefine((o, ctx) => {
    const keys = o.lines.map((l) => l.productId ?? (l.open ? `open:${openLineKey(l.open)}` : newKey(l.newProduct!)));
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "Each pack size once.", path: ["lines"] });
  })
  .refine((o) => (o.partyId === null) !== (o.supplier === null), { message: "Pick the supplier, or give a name.", path: ["partyId"] });

export type CreatePurchaseOrderInputModel = z.infer<typeof createPurchaseOrderInputModel>;

// one row in Edit purchase order, as a sale order's: a row already on the order (its id; only how many are still to come
// and its price change), or a new one as when the order is made (a product, an open row, or one added on the row)
export const purchaseOrderEditLineInputModel = z
  .object({
    lineId: idModel.nullable().default(null),
    productId: idModel.nullable().default(null),
    open: openLineModel,
    newProduct: orderNewProductInputModel.nullable().default(null),
    quantity: z.number().int().min(1).max(99_999),
    rateBeforeGst: rupeesModel.max(9_999_999.99).nullable().default(null),
  })
  .refine(
    (l) => {
      const picks = [l.productId, l.open, l.newProduct].filter((x) => x !== null).length;
      return l.lineId !== null ? picks === 0 : picks === 1;
    },
    { message: "Pick the pack size.", path: ["productId"] },
  );

export type PurchaseOrderEditLineInputModel = z.infer<typeof purchaseOrderEditLineInputModel>;

// a pending purchase order changed, as a sale order is: its rows (a row left out stops: it keeps only what has arrived,
// and goes when nothing has), and which order. The supplier, expected day and remarks stay
export const updatePurchaseOrderInputModel = z
  .object({
    id: idModel,
    lines: z.array(purchaseOrderEditLineInputModel).max(100),
  })
  .superRefine((o, ctx) => {
    const ids = o.lines.flatMap((l) => (l.lineId ? [l.lineId] : []));
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Each row once.", path: ["lines"] });
    const news = o.lines.flatMap((l) => (l.newProduct ? [newKey(l.newProduct)] : []));
    if (new Set(news).size !== news.length) ctx.addIssue({ code: "custom", message: "Each pack size once.", path: ["lines"] });
  });

export type UpdatePurchaseOrderInputModel = z.infer<typeof updatePurchaseOrderInputModel>;

export const purchaseOrderIdInputModel = z.object({ id: idModel });

export type PurchaseOrderIdInputModel = z.infer<typeof purchaseOrderIdInputModel>;

export const orderStatusModel = z.enum(["pending", "completed", "cancelled"]);

// the list: by status, supplier and the days ordered (from and to, either open), newest first
export const listPurchaseOrdersInputModel = z
  .object({
    status: orderStatusModel.optional(),
    partyId: idModel.optional(),
    from: dayModel.optional(),
    to: dayModel.optional(),
  })
  .default({});

export type ListPurchaseOrdersInputModel = z.infer<typeof listPurchaseOrdersInputModel>;

// one item as saved: the pack size as it reads, the figures, and how many have arrived through purchases so far
export const purchaseOrderLineModel = z.object({
  // the row's own id
  id: idModel,
  // none on an open line (no brand): its sub-category and pack size stand for it
  productId: idModel.nullable(),
  // an open line's sub-category (none on a named product's line)
  subCategoryId: idModel.nullable(),
  // its category's and sub-category's names, shown over the title
  category: z.string(),
  subCategory: z.string(),
  // the brand and name; an open line's sub-category name
  title: z.string(),
  packSize: z.number(),
  packCount: z.number(),
  packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
  quantity: z.number(),
  received: z.number(),
  // none: no price agreed (settled at the purchase)
  rateBeforeGst: z.number().nullable(),
  discount: z.number(),
  // this line's share of the whole-order discount
  orderDiscountShare: z.number(),
  gstRate: z.number(),
  gstAmount: z.number(),
  // after both discounts, with GST; none without a price
  total: z.number().nullable(),
});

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

export const purchaseOrderSummaryModel = z.object({
  id: idModel,
  orderId: z.string(),
  orderDate: z.string(),
  expectedDeliveryDate: z.string().nullable(),
  status: orderStatusModel,
  // the supplier (none: someone kept by name on the order, `name` theirs)
  party: z.object({ id: idModel.nullable(), name: z.string() }),
  // the supplier's phone, and the town of their default address
  phone: z.string().nullable(),
  city: z.string().nullable(),
  itemCount: z.number(),
  // a pending order's products with something still to come (none on a completed or cancelled one)
  remainingCount: z.number(),
  // none while an item has no price: only the items are shown
  totalAmount: z.number().nullable(),
  // every item fully arrived
  quantity: z.number(),
  received: z.number(),
});

export type PurchaseOrderSummaryModel = z.infer<typeof purchaseOrderSummaryModel>;

export const purchaseOrderModel = purchaseOrderSummaryModel.omit({ city: true }).extend({
  lines: z.array(purchaseOrderLineModel),
  // before the order discount and GST, after each item's own discount
  subtotal: z.number(),
  orderDiscount: z.number(),
  // CGST + SGST from a supplier in our state, IGST from outside it (none known until the supplier has an address)
  gst: z.object({ cgst: z.number(), sgst: z.number(), igst: z.number(), total: z.number() }),
  remarks: z.string().nullable(),
  orderedByName: z.string(),
  deliveries: z.array(orderDeliveryModel),
  // each save of a change to it, oldest first
  edits: z.array(orderEditModel),
  // when it was made, and when it was cancelled (if it was)
  createdAt: z.date(),
  cancelledAt: z.date().nullable(),
  // who cancelled it (none for one cancelled before this was kept)
  cancelledByName: z.string().nullable(),
});

export type PurchaseOrderModel = z.infer<typeof purchaseOrderModel>;

// the key for an order's link, to share it with its supplier on WhatsApp
export const purchaseOrderShareKeyModel = z.object({ key: z.string() });

// the supplier's WhatsApp number, typed when the order is shared and kept on the supplier (a mobile: 10 digits, 6 to 9
// first)
export const supplierPhoneInputModel = z.object({ id: idModel, phone: z.string().trim().regex(/^[6-9]\d{9}$/, "A 10-digit mobile number.") });

export type SupplierPhoneInputModel = z.infer<typeof supplierPhoneInputModel>;

// an order opened from a shared link: its id and the key from that link
export const sharedPurchaseOrderInputModel = z.object({ id: idModel, key: z.string().max(64) });

// the order as a document (the admin's view, and the supplier's from a shared link): the order, our details it's headed
// with, and the supplier's phone and default address
export const sharedPurchaseOrderModel = z.object({
  order: purchaseOrderModel,
  company: z.object({
    name: z.string(),
    address: z.string(),
    phone: z.string(),
    email: z.string(),
    state: z.string(),
    stateCode: z.string(),
    gstin: z.string(),
    fssai: z.string(),
    jurisdiction: z.string(),
  }),
  supplier: z.object({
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
  }),
});

export type SharedPurchaseOrderModel = z.infer<typeof sharedPurchaseOrderModel>;
