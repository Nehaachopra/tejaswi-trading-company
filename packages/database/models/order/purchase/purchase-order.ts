// purchase_order.ts

import { pgTable, text, uuid, varchar } from "drizzle-orm/pg-core";

import { money, timestamps } from "../../../utils/common/column-type";

import { partiesTable } from "../../party/party";
import { usersTable } from "../../auth/user";
import { orderStatusEnum } from "../../../utils/common/enum";
import { date } from "drizzle-orm/pg-core";import { index } from "drizzle-orm/pg-core";
import { check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { uniqueIndex } from "drizzle-orm/pg-core";

export const purchaseOrdersTable = pgTable(
  "purchase_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    orderId: varchar("order_id", { length: 30 }).notNull(),

    // the supplier when one is picked; someone not yet a supplier is kept by name and phone on the order instead, and
    // becomes a supplier when the purchase from the order is recorded
    partyId: uuid("party_id")
      .references(() => partiesTable.id, {
        onDelete: "no action",
      }),

    supplierName: varchar("supplier_name", { length: 150 }),

    supplierPhone: varchar("supplier_phone", { length: 10 }),

    orderedById: uuid("ordered_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),

    orderedByName: varchar("ordered_by_name", {length: 255}).notNull(),

    // who cancelled it (none while it isn't cancelled, or cancelled before this was kept)
    cancelledById: uuid("cancelled_by_id").references(() => usersTable.id, {
      onDelete: "set null",
    }),

    cancelledByName: varchar("cancelled_by_name", {length: 255}),

    expectedDeliveryDate: date("expected_delivery_date"),

    status: orderStatusEnum("status").default("pending").notNull(),

    subtotal: money("subtotal").notNull().default("0"),

    discountAmount: money("discount_amount").notNull().default("0.00"),

    gstAmount: money("gst_amount").notNull().default("0.00"),

    totalAmount: money("total_amount").notNull().default("0.00"),

    orderDate: date("order_date").notNull().defaultNow(),

    remarks: varchar("remarks", { length: 1000 }),

    ...timestamps,
  },
  (table) => [
    uniqueIndex("purchase_orders_order_id_unique_idx").on(table.orderId),
    index("purchase_orders_party_id_idx").on(table.partyId),
    index("purchase_orders_status_idx").on(table.status),

    // a supplier picked, or a name given (never both, never neither)
    check(
      "purchase_orders_supplier_or_name",
      sql`(${table.partyId} IS NULL) <> (${table.supplierName} IS NULL)`,
    ),

    check(
      "purchase_orders_amounts_non_negative",
      sql`
        ${table.subtotal} >= 0
        AND ${table.discountAmount} >= 0
        AND ${table.gstAmount} >= 0
        AND ${table.totalAmount} >= 0
      `,
    ),

    check(
      "purchase_orders_discount_within_subtotal",
      sql`${table.discountAmount} <= ${table.subtotal}`,
    ),

    check(
      "purchase_orders_total_consistent",
      sql`
        ${table.totalAmount} =
        ROUND(${table.subtotal} - ${table.discountAmount} + ${table.gstAmount})
      `,
    ),
  ],
);

export type PurchaseOrdersType = typeof purchaseOrdersTable.$inferSelect;

export type InsertPurchaseOrdersType = typeof purchaseOrdersTable.$inferInsert;