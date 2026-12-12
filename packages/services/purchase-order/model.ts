import { z } from "zod";

import { seenLinesModel } from "../order-edit/seen";
import { orderEditModel } from "../order-edit/model";

const idModel = z.string().uuid();

// a calendar day as YYYY-MM-DD (the order's own date, the expected delivery)
const dayModel = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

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

// an item not stocked yet: its category (one already there, or a new one's name), its sub-category's name and the pack
// size. Nothing is made for it: the names stay on the order till the goods arrive
const newItemModel = z
  .object({
    categoryId: idModel.nullable().default(null),
    categoryName: z.string().trim().min(1).max(50),
    subCategoryName: z.string().trim().min(1).max(50),
    packSize: z.number().int().min(1).max(100_000),
    packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
    packCount: z.number().int().min(1).max(9999),
  })
  .nullable()
  .default(null);

// one row of a purchase order: the sub-category and pack size (saved ones, or a new item's names) and how many. No
// brand and no price: both come with the supplier's bill
const itemFields = { open: openLineModel, newItem: newItemModel, quantity: z.number().int().min(1).max(99_999) };
const onePick = (l: { open: unknown; newItem: unknown }) => (l.open === null) !== (l.newItem === null);

export const purchaseOrderLineInputModel = z
  .object(itemFields)
  .refine(onePick, { message: "Please select the pack size.", path: ["open"] });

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
  .refine((o) => (o.partyId === null) !== (o.supplier === null), { message: "Pick the supplier, or give a name.", path: ["partyId"] });

export type CreatePurchaseOrderInputModel = z.infer<typeof createPurchaseOrderInputModel>;

// one row in Edit purchase order: a row already on the order (its id; only how many are still to come), or a new one as
// when the order is made
export const purchaseOrderEditLineInputModel = z
  .object({ lineId: idModel.nullable().default(null), ...itemFields })
  .refine((l) => (l.lineId !== null ? l.open === null && l.newItem === null : onePick(l)), {
    message: "Please select the pack size.",
    path: ["open"],
  });

export type PurchaseOrderEditLineInputModel = z.infer<typeof purchaseOrderEditLineInputModel>;

// a pending purchase order changed, as a sale order is: its rows (a row left out stops: it keeps only what has arrived,
// and goes when nothing has), and which order. The supplier, expected day and remarks stay
export const updatePurchaseOrderInputModel = z
  .object({
    id: idModel,
    lines: z.array(purchaseOrderEditLineInputModel).max(100),
    seen: seenLinesModel,
  })
  .superRefine((o, ctx) => {
    const ids = o.lines.flatMap((l) => (l.lineId ? [l.lineId] : []));
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Each row once.", path: ["lines"] });
  });

export type UpdatePurchaseOrderInputModel = z.infer<typeof updatePurchaseOrderInputModel>;

// the items pending orders wait for that have no product yet: offered in a new order's dropdowns, so the same name isn't
// added twice. A category or sub-category with no id is only a name so far
export const waitingItemModel = z.object({
  categoryId: idModel.nullable(),
  categoryName: z.string(),
  subCategoryId: idModel.nullable(),
  subCategoryName: z.string(),
  packSize: z.number(),
  packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
  packCount: z.number(),
});

export type WaitingItemModel = z.infer<typeof waitingItemModel>;

// goods that arrived for an order's item with no product: the brand and GST % from the bill. `makeActive`: that brand's
// pack size is there but inactive, and is switched back on
export const addOrderBrandInputModel = z.object({
  lineId: idModel,
  brand: z.string().trim().min(1, "Please enter the brand.").max(50),
  gstPercent: z.number().min(0).max(100).multipleOf(0.01),
  makeActive: z.boolean().default(false),
});

export type AddOrderBrandInputModel = z.infer<typeof addOrderBrandInputModel>;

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
  // an open line's sub-category (none on a named product's line, nor on an item whose sub-category is only a name yet)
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
