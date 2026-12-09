// party-paid-before.ts

import { sql } from "drizzle-orm";
import { check, pgTable, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

import { money, timestamps } from "../../utils/common/column-type";
import { partiesTable } from "./party";

// what was transacted with a party in a financial year outside this website, as typed on the party (paid to them, or
// received from a customer), with the TDS on it. TDS limits add up the year's payments, so these count towards them
// alongside what's saved here; a new year starts from nothing on its own
export const partyPaidBeforeTable = pgTable(
  "party_paid_before",
  {
    id: uuid("id")
      .primaryKey()
      .defaultRandom(),

    partyId: uuid("party_id")
      .notNull()
      .references(() => partiesTable.id, {
        onDelete: "restrict",
      }),

    // as Settings names it: "2026-27"
    financialYear: varchar("financial_year", { length: 7 })
      .notNull(),

    // the balance: the whole amount transacted, with the TDS taken from it
    balance: money("balance").default("0.00").notNull(),

    // the TDS already deducted on that
    tds: money("tds").default("0.00").notNull(),

    ...timestamps,
  },
  (table) => [
    uniqueIndex("party_paid_before_party_year_unique").on(table.partyId, table.financialYear),

    check("party_paid_before_amounts_check", sql`${table.balance} >= 0 AND ${table.tds} >= 0 AND ${table.tds} <= ${table.balance}`),
  ],
);

export type PartyPaidBeforeType = typeof partyPaidBeforeTable.$inferSelect;
export type InsertPartyPaidBeforeType = typeof partyPaidBeforeTable.$inferInsert;
