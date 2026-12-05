// stock_count_resolution.ts

import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";

import { usersTable } from "../auth/user";
import { transactionsTable } from "../transaction/transaction";
import { discrepancyReasonEnum, stockCountProductsTable } from "./stock-count-product";

// how part (or all) of a count line's difference was cleared, one row each time: damage, theft or other (its stock
// adjustment), or a sale or purchase nobody recorded (that sale or purchase), how many packs, and the remark. The
// line is resolved once these add up to its whole difference
export const stockCountResolutionsTable = pgTable(
  "stock_count_resolutions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    stockCountProductId: uuid("stock_count_product_id")
      .notNull()
      .references(() => stockCountProductsTable.id, { onDelete: "restrict" }),

    how: discrepancyReasonEnum("how").notNull(),

    quantity: integer("quantity").notNull(),

    // the stock adjustment, sale or purchase that cleared it
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactionsTable.id, { onDelete: "restrict" }),

    remarks: varchar("remarks", { length: 100 }),

    createdById: uuid("created_by_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "no action" }),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("stock_count_resolutions_line_idx").on(table.stockCountProductId),
    check("stock_count_resolution_quantity_positive", sql`${table.quantity} > 0`),
  ],
);
