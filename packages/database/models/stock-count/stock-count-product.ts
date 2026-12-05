// stock_count_product.ts

import { boolean, pgEnum, pgTable, timestamp, varchar, uuid, unique } from "drizzle-orm/pg-core";

import { timestamps } from "../../utils/common/column-type";

import { integer } from "drizzle-orm/pg-core";
import { stockCountsTable } from "./stock-count";
import { godownsTable } from "../godown/godown";
import { check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { usersTable } from "../auth/user";
import { transactionsTable } from "../transaction/transaction";

export const discrepancyReasonEnum = pgEnum("discrepancy_reason", [
  "physical_damage",
  "theft",
  // a shortage: goods went out on a sale nobody recorded; an excess: goods came in on a purchase nobody recorded (resolving
  // either leads on to record that sale or purchase)
  "sale_not_recorded",
  "purchase_not_recorded",
  "other",
]);

export const stockCountProductsTable = pgTable(
  "stock_count_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    stockCountId: uuid("stock_count_id")
      .notNull()
      .references(() => stockCountsTable.id, {
        onDelete: "restrict",
      }),

    godownId: uuid("godown_id").references(() => godownsTable.id, {
      onDelete: "no action",
    }),

    godownName: varchar("godown_name", { length: 20 }).notNull(),

    // no link to products: a deleted pack size moves to deleted_products, and this keeps pointing to it there

    productId: uuid("product_id")
      .notNull(),

    systemQuantity: integer("system_quantity").notNull(),

    // the app's quantity, noted again when the godown is submitted (transactions carry on while it is counted); counted
    // is empty until typed (saved as typed, so a count can be picked up again), and never empty once submitted
    countedQuantity: integer("counted_quantity"),

    // who last typed or changed the count (the person signed in to the stock count)
    countedById: uuid("counted_by_id").references(() => usersTable.id, {
      onDelete: "no action",
    }),

    // listed by + Product while counting (only these can be removed before Submit)
    added: boolean("added").notNull().default(false),

    // why the count differs: a shortage (damage, theft, sale not recorded, other) or an excess (purchase not recorded, other)
    discrepancyReason: discrepancyReasonEnum("discrepancy_reason"),

    remarks: varchar("remarks", { length: 100 }),

    // the reason last picked (a sale or purchase not recorded: waiting for it) and its remark. How each part of the
    // difference was cleared is in stock_count_resolutions; approved once those add up to all of it (approvedAt), and
    // transactionId is the last record that cleared it
    approvedById: uuid("approved_by_id").references(() => usersTable.id, {
      onDelete: "no action",
    }),

    approvedAt: timestamp("approved_at", { withTimezone: true }),

    transactionId: uuid("transaction_id").references(() => transactionsTable.id, {
      onDelete: "restrict",
    }),

    ...timestamps,
  },
  (table) => [
    // the reason comes when a mismatch is resolved (approved), not while counting
    check(
      "stock_count_resolved_mismatch_needs_reason",
      sql`${table.approvedAt} IS NULL
        OR ${table.countedQuantity} = ${table.systemQuantity}
        OR ${table.discrepancyReason} IS NOT NULL`,
    ),
    // a reason fits its side: a sale not recorded only explains a shortage, a purchase not recorded only an excess,
    // damage and theft only a shortage
    check(
      "stock_count_reason_fits",
      sql`${table.discrepancyReason} IS NULL
        OR ${table.discrepancyReason} = 'other'
        OR (${table.countedQuantity} < ${table.systemQuantity} AND ${table.discrepancyReason} IN ('physical_damage', 'theft', 'sale_not_recorded'))
        OR (${table.countedQuantity} > ${table.systemQuantity} AND ${table.discrepancyReason} = 'purchase_not_recorded')`,
    ),
    check(
      "stock_count_approval_fields_together",
      sql`(${table.approvedAt} IS NULL) = (${table.approvedById} IS NULL)`,
    ),
    unique("stock_count_godown_product_unique").on(
      table.stockCountId,
      table.godownId,
      table.productId,
    ),
    check(
      "stock_count_quantities_non_negative",
      sql`${table.systemQuantity} >= 0
    AND ${table.countedQuantity} >= 0`,
    ),
  ],
);

export type StockCountProductsType = typeof stockCountProductsTable.$inferSelect;

export type InsertStockCountProductsType = typeof stockCountProductsTable.$inferInsert;
