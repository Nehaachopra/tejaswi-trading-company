// godown.ts

import {
  boolean,
  pgEnum,
  pgTable,
  check,
  uuid,
  integer,
  timestamp,
  varchar,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { money, timestamps } from "../../utils/common/column-type";
import { gstPlaceOfSupplyEnum } from "../../utils/common/enum";
import { partiesTable } from "../party/party";
import { sql } from "drizzle-orm";

export const godownOwnershipEnum = pgEnum("godown_ownership", ["rented", "owned"]);

// what kind of place it is: goods are kept in offices too, so both are godowns here
export const godownTypeEnum = pgEnum("godown_type", ["godown", "office"]);

export const godownsTable = pgTable("godowns", {
  id: uuid("id").primaryKey().defaultRandom(),

  godownName: varchar("godown_name", { length: 20 }).notNull(),

  type: godownTypeEnum("type").notNull().default("godown"),

  // where it is, as a party's address keeps it (lengths follow party_addresses); empty only on godowns saved before
  // the address was asked in parts: the form asks it whole (line 1, town, district, state and PIN)
  addressLine1: varchar("address_line_1", { length: 200 }),

  addressLine2: varchar("address_line_2", { length: 200 }),

  landmark: varchar("landmark", { length: 150 }),

  city: varchar("city", { length: 100 }),

  district: varchar("district", { length: 100 }),

  state: varchar("state", { length: 100 }),

  stateCode: gstPlaceOfSupplyEnum("state_code"),

  postalCode: varchar("postal_code", { length: 6 }),

  // a godown can be made inactive only once it holds no stock; the service checks that
  isActive: boolean("is_active").default(true).notNull(),

  // the main godown: returned items always go back into it. Exactly one; the first godown added is it, and "Make main"
  // on another moves it there
  isMain: boolean("is_main").default(false).notNull(),

  ownership: godownOwnershipEnum("ownership").notNull().default("rented"),

  rent: money("rent"),

  rentTimingInMonths: integer("rent_timing_in_months"),

  usedFrom: timestamp("used_from", {
    withTimezone: true,
  }),

  // the security deposit paid to the landlord for this place (rented only)
  securityDeposit: money("security_deposit"),

  // who it's rented from: a party of type landlord, added in Entities → Landlords. The service asks for one on a rented
  // godown
  landlordId: uuid("landlord_id").references(() => partiesTable.id, {
    onDelete: "set null"
  }),

  ...timestamps,
}, 
(table) => [
  // two godowns can't share a name, whatever the case
  uniqueIndex("godowns_name_unique").on(sql`lower(${table.godownName})`),

  // only one main godown
  uniqueIndex("godowns_one_main").on(table.isMain).where(sql`${table.isMain}`),

  check(
    "godowns_rented_requires_rent",
    sql`${table.ownership} <> 'rented'
      OR (${table.rent} IS NOT NULL AND ${table.rent} > 0)`,
  ),

  check(
    "godowns_owned_has_no_rental_details",
    sql`${table.ownership} <> 'owned'
      OR (
        ${table.rent} IS NULL
        AND ${table.rentTimingInMonths} IS NULL
        AND ${table.landlordId} IS NULL
        AND ${table.securityDeposit} IS NULL
      )`,
  ),

  check(
    "godowns_security_deposit_positive",
    sql`${table.securityDeposit} IS NULL
      OR ${table.securityDeposit} > 0`,
  ),

  check(
    "godowns_rent_duration_positive",
    sql`${table.rentTimingInMonths} IS NULL
      OR ${table.rentTimingInMonths} > 0`,
  ),
]
);

export type GodownsType = typeof godownsTable.$inferSelect;

export type InsertGodownsType = typeof godownsTable.$inferInsert;
