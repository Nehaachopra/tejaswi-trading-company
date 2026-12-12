// sale-order-products.ts

import { sql } from "drizzle-orm";
import { integer, pgTable, uuid, text, check, index, uniqueIndex } from "drizzle-orm/pg-core";

import { varchar } from "drizzle-orm/pg-core";

import { money, percent, timestamps } from "../../../utils/common/column-type";
import { unitQuantityCodeEnum } from "../../product/product";
import { saleOrdersTable } from "./sale-order";

export const saleOrderProductsTable = pgTable(
  "sale_order_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    saleOrderId: uuid("sale_order_id")
      .notNull()
      .references(() => saleOrdersTable.id, {
        onDelete: "restrict",
      }),

    // no link to products: a deleted pack size moves to deleted_products, and this keeps pointing to it there. None on
    // an open line (no brand picked): only the sub-category and pack size below; the brand is picked when it's sold
    productId: uuid("product_id"),

    // an open line's sub-category (its id, and its name as when ordered) and pack size; none when a product is named
    subCategoryId: uuid("sub_category_id"),

    subCategoryName: varchar("sub_category_name", { length: 50 }),

    packSizeCode: unitQuantityCodeEnum("pack_size_code"),

    packSize: integer("pack_size"),

    packCount: integer("pack_count"),

    quantityOrdered: integer("quantity_ordered").notNull(),

    // how many this line holds back (reserved) from stock right now: what was free when ordered, up to the quantity;
    // a sale from the order takes from it first, an edit or cancel gives exactly this back. A named product's is also in
    // that product's reserved quantity; an open line's is held from its sub-category and pack size, every brand together,
    // and is kept only here (services/stock/sizes.ts)
    heldQuantity: integer("held_quantity").notNull().default(0),

    // how many have gone out on the order's sales that still stand (an open row: any brand of its pack size, beyond
    // what a named row of that product took). Kept up to date by every sale on the order, its edits and its cancel
    dispatchedQuantity: integer("dispatched_quantity").notNull().default(0),

    // the agreed rate per pack before GST (from the product's price with GST, or typed); none when no price was agreed
    // (it's settled when the sale is made)
    rateBeforeGst: money("rate_before_gst"),

    // this line's own discount, in rupees, for the whole quantity
    discountAmount: money("discount_amount").default("0.00").notNull(),

    // the product's GST %, as when ordered
    gstRate: percent("gst_rate").notNull(),

    gstAmount: money("gst_amount").notNull().default("0.00"),

    remarks: text("remarks"),

    ...timestamps,
  },
  (table) => [
    // an order lists each product once
    uniqueIndex("sale_order_products_order_product_unique").on(
      table.saleOrderId,
      table.productId,
    ),

    index("sale_order_products_order_id_idx").on(table.saleOrderId),

    index("sale_order_products_product_id_idx").on(table.productId),

    // a product named, or (an open line) the sub-category and the whole pack size
    check(
      "sale_order_products_product_or_open",
      sql`${table.productId} IS NOT NULL OR (
        ${table.subCategoryId} IS NOT NULL AND ${table.subCategoryName} IS NOT NULL AND ${table.packSizeCode} IS NOT NULL
        AND ${table.packSize} IS NOT NULL AND ${table.packCount} IS NOT NULL
      )`,
    ),

    check(
      "sale_order_products_quantity_ordered_positive",
      sql`${table.quantityOrdered} > 0`,
    ),

    // never more held than ordered
    check(
      "sale_order_products_held_quantity_valid",
      sql`${table.heldQuantity} >= 0 AND ${table.heldQuantity} <= ${table.quantityOrdered}`,
    ),

    check(
      "sale_order_products_sale_price_non_negative",
      sql`${table.rateBeforeGst} >= 0`,
    ),

    check(
      "sale_order_products_discount_amount_valid",
      sql`${table.discountAmount} <= ${table.quantityOrdered} * ${table.rateBeforeGst}`,
    ),

    check("sale_order_products_gst_amount_non_negative", sql`${table.gstAmount} >= 0`),

    check("sale_order_products_dispatched_quantity_non_negative", sql`${table.dispatchedQuantity} >= 0`),

    check(
      "sale_order_products_gst_rate_valid",
      sql`${table.gstRate} >= 0 AND ${table.gstRate} <= 100`,
    ),
  ],
);

export type SaleOrderProductsType = typeof saleOrderProductsTable.$inferSelect;

export type InsertSaleOrderProductsType = typeof saleOrderProductsTable.$inferInsert;
