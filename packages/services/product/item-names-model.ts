import { z } from "zod";

// (apart from the lookup in item-names.ts, as the website reads this shape too: no database here)
// a product's names, pack size and GST % as it is now (listed, or deleted): names it in an edit log, its row gone or not
export const itemNamesModel = z.object({
  category: z.string(),
  subCategory: z.string(),
  title: z.string(),
  packSize: z.number(),
  packSizeCode: z.enum(["KGS", "LTR", "BOX", "PCS"]),
  packCount: z.number(),
  gstRate: z.number().nullable(),
});

export type ItemNamesModel = z.infer<typeof itemNamesModel>;
