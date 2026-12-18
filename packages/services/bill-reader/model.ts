import { z } from "zod";

// the bill to read: one just uploaded through /uploads/bill (its link, as the upload answered)
export const readBillInputModel = z.object({
  url: z.string().regex(/^\/uploads\/bills\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/),
});
export type ReadBillInputModel = z.infer<typeof readBillInputModel>;

// the supplier as printed, and the party already added that it matches (by GSTIN, then phone, then name), if any
const billSupplierModel = z.object({
  name: z.string(),
  gstin: z.string(),
  phone: z.string(),
  addressLine: z.string(),
  city: z.string(),
  postalCode: z.string(),
  partyId: z.string().nullable(),
});

// one item row: what's printed, the product it is (null: not one of ours), and for one not ours a guess of its
// sub-category, brand, name and pack size, for its Add product popup
const billItemModel = z.object({
  description: z.string(),
  productId: z.string().nullable(),
  subCategoryId: z.string().nullable(),
  // no sub-category of ours fits: the category (ours by name, or a new one) and the sub-category to add, lower case
  categoryName: z.string(),
  subCategoryName: z.string(),
  brand: z.string(),
  name: z.string(),
  packSize: z.number().nullable(),
  packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]).nullable(),
  packCount: z.number().nullable(),
  hsn: z.string(),
  gstPercent: z.number().nullable(),
  quantity: z.number().nullable(),
  rateBeforeGst: z.number().nullable(),
});

// what the bill says, each value null (or "") when it isn't printed
export const billReadModel = z.object({
  supplier: billSupplierModel,
  // the seller on the bill is our own business: no supplier is filled, and the form says so
  ours: z.boolean(),
  billNumber: z.string(),
  billDate: z.string().nullable(),
  items: z.array(billItemModel),
  freight: z.number().nullable(),
  packing: z.number().nullable(),
  loading: z.number().nullable(),
  other: z.number().nullable(),
  discount: z.number().nullable(),
  total: z.number().nullable(),
});
export type BillReadModel = z.infer<typeof billReadModel>;
export type BillItemModel = z.infer<typeof billItemModel>;
