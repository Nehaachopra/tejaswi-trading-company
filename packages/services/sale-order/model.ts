import { z } from "zod";

import { orderEditModel } from "../order-edit/model";

import { partyAddressInputModel } from "../party/model";
import { orderDeliveryModel, orderStatusModel, sharedPurchaseOrderModel } from "../purchase-order/model";

const idModel = z.string().uuid();

// a calendar day as YYYY-MM-DD (the expected delivery)
const dayModel = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

// rupees with at most 2 decimals, within the money columns
const rupeesModel = z.number().min(0).max(9_999_999_999_999).multipleOf(0.01);

// a mobile as WhatsApp takes it: 10 digits, 6 to 9 first
const mobileModel = z.string().trim().regex(/^[6-9]\d{9}$/, "A 10-digit mobile number.");

// a party address's fields, as rules for a customer's delivery address on the order
const a = partyAddressInputModel.shape;

// someone not yet a customer: kept by name (no digits), a mobile number (so one already ours is found by it, not added
// twice) and where to deliver on the order itself; they become a customer only if the sale turns out to be on credit
export const orderCustomerInputModel = z.object({
  // as a party's address: the line and landmark optional; the town, district, state and PIN not. None: only a name and
  // phone were taken (an order taken over the phone)
  address: z
    .object({
      addressLine1: a.addressLine1,
      landmark: a.landmark,
      city: a.city,
      district: a.district,
      state: a.state,
      stateCode: a.stateCode,
      postalCode: a.postalCode,
    })
    .nullable()
    .default(null),
  name: z.string().trim().min(1).max(150).regex(/^[a-zA-Z ]*$/, "A name has only letters and spaces."),
  // optional: asked when the order is shared if left out
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, "A 10-digit mobile number.")
    .nullable()
    .default(null),
});

// a new sale order: a customer picked, or a name (and phone) given (one of the two), an optional expected delivery (on or
// after today, the order's own date), the items (each pack size once) and remarks; no discount. Its date is the day it's made, never typed
// one row of a new sale order: a product named (a brand picked), or open (no brand: the sub-category and pack size, the
// brand picked when it's sold), how many, the rate per pack before GST (none: no price agreed, settled at the sale) and
// its own discount (none without a rate)
// an open row (no brand): the sub-category and pack size
const openLineModel = z
  .object({
    subCategoryId: idModel,
    packSize: z.number().int().min(1).max(100_000),
    packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
    packCount: z.number().int().min(1).max(10_000),
  })
  .nullable()
  .default(null);

export const saleOrderLineInputModel = z
  .object({
    productId: idModel.nullable().default(null),
    open: openLineModel,
    quantity: z.number().int().min(1).max(99_999),
    rateBeforeGst: rupeesModel.max(9_999_999.99).nullable().default(null),
    discount: rupeesModel.default(0),
  })
  .refine((l) => (l.productId === null) !== (l.open === null), { message: "Pick the pack size.", path: ["productId"] })
  .refine((l) => l.discount <= l.quantity * (l.rateBeforeGst ?? 0), { message: "The discount can't be more than the item's value.", path: ["discount"] });

export type SaleOrderLineInputModel = z.infer<typeof saleOrderLineInputModel>;

// an open line's pack size as a key (each one once on an order)
export const openLineKey = (o: { subCategoryId: string; packSize: number; packSizeCode: string; packCount: number }) =>
  `${o.subCategoryId}|${o.packSize}|${o.packSizeCode}|${o.packCount}`;

export const createSaleOrderInputModel = z
  .object({
    partyId: idModel.nullable().default(null),
    customer: orderCustomerInputModel.nullable().default(null),
    expectedDeliveryDate: dayModel.nullable().default(null),
    lines: z.array(saleOrderLineInputModel).min(1, "Add an item.").max(100),
    remarks: z.string().trim().max(1000).nullable().default(null),
    // made when the form opened: a second save with it (a retry, a double tap) gets the first one's result
    saveKey: z.string().uuid().nullable().default(null),
  })
  .superRefine((o, ctx) => {
    const keys = o.lines.map((l) => l.productId ?? `open:${openLineKey(l.open!)}`);
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "Each pack size once.", path: ["lines"] });
  })
  .refine((o) => (o.partyId === null) !== (o.customer === null), { message: "Pick the customer, or give a name.", path: ["partyId"] });

export type CreateSaleOrderInputModel = z.infer<typeof createSaleOrderInputModel>;

// one row of a changed sale order: a row already on it (`lineId`: only how many are still to go out and its price
// change; its picks stay), or a new one (a product named, or open, as when made). `quantity` is what's still to go out:
// what has gone out stays on top of it
export const saleOrderEditLineInputModel = z
  .object({
    lineId: idModel.nullable().default(null),
    productId: idModel.nullable().default(null),
    open: openLineModel,
    quantity: z.number().int().min(1).max(99_999),
    rateBeforeGst: rupeesModel.max(9_999_999.99).nullable().default(null),
  })
  .refine((l) => l.lineId !== null || (l.productId === null) !== (l.open === null), { message: "Pick the pack size.", path: ["productId"] });

// a pending sale order changed: its rows (a row left out stops: it keeps only what has gone out, and goes when nothing
// has), and which order. The customer, expected day and remarks stay
export const updateSaleOrderInputModel = z
  .object({
    id: idModel,
    lines: z.array(saleOrderEditLineInputModel).max(100),
  })
  .superRefine((o, ctx) => {
    const ids = o.lines.flatMap((l) => (l.lineId ? [l.lineId] : []));
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Each row once.", path: ["lines"] });
  });

export type UpdateSaleOrderInputModel = z.infer<typeof updateSaleOrderInputModel>;

export const saleOrderIdInputModel = z.object({ id: idModel });

export type SaleOrderIdInputModel = z.infer<typeof saleOrderIdInputModel>;

// one item as saved: the pack size as it reads and the figures
export const saleOrderLineModel = z.object({
  // the row's own id (an edit names the rows it keeps by it)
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
  // none: no price agreed (settled at the sale)
  rateBeforeGst: z.number().nullable(),
  discount: z.number(),
  // this line's share of the whole-order discount
  orderDiscountShare: z.number(),
  gstRate: z.number(),
  gstAmount: z.number(),
  // with GST, less its share of the order discount; none without a price
  total: z.number().nullable(),
  // how many have gone out through sales made from the order
  delivered: z.number(),
  // how many it holds back from stock now (what it waits for beyond this is short); none on an open line
  held: z.number(),
});

// who it's for: a customer (their party) or a name kept on the order, with the phone known for either
export const saleOrderCustomerModel = z.object({ partyId: idModel.nullable(), name: z.string(), phone: z.string().nullable() });

// the list: by status, customer and the days ordered (from and to, either open), newest first
export const listSaleOrdersInputModel = z
  .object({
    status: orderStatusModel.optional(),
    partyId: idModel.optional(),
    from: dayModel.optional(),
    to: dayModel.optional(),
  })
  .default({});

export type ListSaleOrdersInputModel = z.infer<typeof listSaleOrdersInputModel>;

// one order in the list: its number, status, who it's for, when it was ordered and how many products
export const saleOrderSummaryModel = z.object({
  id: idModel,
  orderId: z.string(),
  orderDate: z.string(),
  expectedDeliveryDate: z.string().nullable(),
  status: orderStatusModel,
  customer: saleOrderCustomerModel,
  // the town: the customer's default address, or the one kept on the order for a name
  city: z.string().nullable(),
  itemCount: z.number(),
  // a pending order's products with something still to go out (none on a completed or cancelled one)
  remainingCount: z.number(),
  // none while an item has no price: only the items are shown
  totalAmount: z.number().nullable(),
});

export type SaleOrderSummaryModel = z.infer<typeof saleOrderSummaryModel>;

export const saleOrderModel = z.object({
  id: idModel,
  orderId: z.string(),
  orderDate: z.string(),
  expectedDeliveryDate: z.string().nullable(),
  status: orderStatusModel,
  customer: saleOrderCustomerModel,
  // where to deliver, as kept on the order for a name (none for a customer: theirs is their own)
  deliveryAddress: z
    .object({
      addressLine1: z.string(),
      landmark: z.string(),
      city: z.string(),
      district: z.string(),
      state: z.string(),
      stateCode: z.string(),
      postalCode: z.string(),
    })
    .nullable(),
  itemCount: z.number(),
  // none while an item has no price: only the items are shown (no subtotal, discount, GST or total)
  totalAmount: z.number().nullable(),
  lines: z.array(saleOrderLineModel),
  // before the order discount and GST
  subtotal: z.number(),
  orderDiscount: z.number(),
  gstAmount: z.number(),
  remarks: z.string().nullable(),
  orderedByName: z.string(),
  // the sales made from the order, each one dispatch
  deliveries: z.array(orderDeliveryModel),
  // when it was made, and when it was cancelled (if it was)
  // each save of a change to it, oldest first
  edits: z.array(orderEditModel),
  createdAt: z.date(),
  cancelledAt: z.date().nullable(),
});

export type SaleOrderModel = z.infer<typeof saleOrderModel>;

// the order as a document (ours, and the customer's from a shared link): the order, our details it's headed with, and
// the customer's short name, phone and default address (none for a name kept on the order)
export const sharedSaleOrderModel = z.object({
  order: saleOrderModel,
  company: sharedPurchaseOrderModel.shape.company,
  customer: sharedPurchaseOrderModel.shape.supplier,
});

export type SharedSaleOrderModel = z.infer<typeof sharedSaleOrderModel>;

// the customer's WhatsApp number, typed when the order is shared: kept on the customer (or on the order, for a name)
export const customerPhoneInputModel = z.object({ id: idModel, phone: mobileModel });

export type CustomerPhoneInputModel = z.infer<typeof customerPhoneInputModel>;

// an order opened from a shared link: its id and the key from that link
export const sharedSaleOrderInputModel = z.object({ id: idModel, key: z.string().max(64) });
