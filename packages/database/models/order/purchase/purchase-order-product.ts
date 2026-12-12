// purchase-order-products.ts

import { sql } from "drizzle-orm";
import { integer, pgTable, uuid, text, check, index, uniqueIndex, varchar } from "drizzle-orm/pg-core";

import { money, percent, timestamps } from "../../../utils/common/column-type";
import { purchaseOrdersTable } from "./purchase-order";
import { unitQuantityCodeEnum } from "../../product/product";

export const purchaseOrderProductsTable = pgTable(
  "purchase_order_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    purchaseOrderId: uuid("purchase_order_id")
      .notNull()
      .references(() => purchaseOrdersTable.id, {
        onDelete: "restrict",
      }),

    // only on an older order's line that named a brand. No link to products: a deleted pack size moves to
    // deleted_products, and this keeps pointing to it there. None on an open line: only the sub-category and pack size
    // below; the brand is picked (or added) when it arrives
    productId: uuid("product_id"),

    // an open line's category and sub-category (each its name as when ordered, and its id once there is one) and pack
    // size; none when a product is named. A new category or sub-category is only its name here till the goods arrive:
    // it's made with their product, and every order waiting for that name gets its id then
    categoryId: uuid("category_id"),

    categoryName: varchar("category_name", { length: 50 }),

    subCategoryId: uuid("sub_category_id"),

    subCategoryName: varchar("sub_category_name", { length: 50 }),

    packSizeCode: unitQuantityCodeEnum("pack_size_code"),

    packSize: integer("pack_size"),

    packCount: integer("pack_count"),

    quantityOrdered: integer("quantity_ordered").notNull(),

    // how many have come on the order's purchases that still stand (an open row: any brand of its pack size, beyond
    // what a named row of that product took). Kept up to date by every purchase on the order and its cancel
    receivedQuantity: integer("received_quantity").notNull().default(0),

    // the agreed rate per pack before GST (worked out from the price with GST); none when no price was agreed (it's
    // settled when the purchase is made)
    rateBeforeGst: money("rate_before_gst"),

    // this line's own discount, in rupees, for the whole quantity
    discountAmount: money("discount_amount").default("0.00").notNull(),

    // the product's GST %, as when ordered (an open line's: the highest of its brands, 0 when there's none yet)
    gstRate: percent("gst_rate").notNull(),

    gstAmount: money("gst_amount").notNull().default("0.00"),

    remarks: text("remarks"),

    ...timestamps,
  },
  (table) => [
    // an order lists each product once
    uniqueIndex("purchase_order_products_order_product_unique").on(
      table.purchaseOrderId,
      table.productId,
    ),

    index("purchase_order_products_order_id_idx").on(table.purchaseOrderId),

    index("purchase_order_product_id_idx").on(table.productId),

    // a product named, or (an open line) the sub-category, saved or (with its category) only by name, and the whole pack
    // size
    check(
      "purchase_order_products_product_or_open",
      sql`${table.productId} IS NOT NULL OR (
        (${table.subCategoryId} IS NOT NULL OR ${table.categoryName} IS NOT NULL) AND ${table.subCategoryName} IS NOT NULL AND ${table.packSizeCode} IS NOT NULL
        AND ${table.packSize} IS NOT NULL AND ${table.packCount} IS NOT NULL
      )`,
    ),

    check("purchase_order_products_received_quantity_non_negative", sql`${table.receivedQuantity} >= 0`),

    check(
      "purchase_order_products_quantity_ordered_positive",
      sql`${table.quantityOrdered} > 0`,
    ),

    check(
      "purchase_order_products_purchase_price_non_negative",
      sql`${table.rateBeforeGst} >= 0`,
    ),

    check(
      "purchase_order_products_discount_amount_valid",
      sql`${table.discountAmount} <= ${table.quantityOrdered} * ${table.rateBeforeGst}`,
    ),

    check("purchase_order_products_gst_amount_non_negative", sql`${table.gstAmount} >= 0`),

    check(
      "purchase_order_products_gst_rate_valid",
      sql`${table.gstRate} >= 0 AND ${table.gstRate} <= 100`,
    ),
  ],
);

export type PurchaseOrderProductsType = typeof purchaseOrderProductsTable.$inferSelect;

export type InsertPurchaseOrderProductsType = typeof purchaseOrderProductsTable.$inferInsert;
