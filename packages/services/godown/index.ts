import { TRPCError } from "@trpc/server";
import { and, asc, count, db, eq, gt, inArray, ne, sql } from "@repo/database";
import {
  godownsTable,
  partiesTable,
  productGodownsTable,
  productsTable,
  stockCountGodownsTable,
  stockCountProductsTable,
  stockCountsTable,
} from "@repo/database/schema";

import StockEngine, { type Tx } from "../stock/engine";
import { lockedGodowns } from "../stock-count/lock";

import {
  type CreateGodownInputModel,
  createGodownInputModel,
  type GodownIdInputModel,
  type GodownModel,
  type GodownSummaryModel,
  type ListGodownsInputModel,
  type RentedPlaceInputModel,
  rentedPlaceInputModel,
  type RentedPlaceModel,
  type SetGodownActiveInputModel,
  type UpdateGodownInputModel,
  updateGodownInputModel,
} from "./model";

// numeric columns come back as strings
const num = (v: string | null) => (v == null ? null : Number(v));

const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "Godown not found." });

const nameTaken = () => new TRPCError({ code: "CONFLICT", message: "Another godown already has this name." });

// the database's unique name index caught two saves racing for the same name
const isUniqueViolation = (error: unknown) =>
  ((error as { cause?: { code?: string } })?.cause ?? (error as { code?: string }))?.code === "23505";

// godowns hold the stock; one is made inactive only once it is empty (a count still open on it is dropped)
export default class GodownService {
  constructor(private readonly engine = new StockEngine()) {}

  // every godown with how many pack sizes it holds and whether it is being counted today
  private async summaries(where?: ReturnType<typeof eq>) {
    const [godowns, held, counting] = await Promise.all([
      db.select().from(godownsTable).where(where).orderBy(asc(godownsTable.godownName)),
      db
        .select({ godownId: productGodownsTable.godownId, products: count() })
        .from(productGodownsTable)
        .where(gt(productGodownsTable.quantity, 0))
        .groupBy(productGodownsTable.godownId),
      lockedGodowns(),
    ]);
    const heldBy = new Map(held.map((h) => [h.godownId, h.products]));
    const countedBy = new Map(counting.map((c) => [c.godownId, c.person]));

    return godowns.map((g) => ({
      row: g,
      summary: {
        id: g.id,
        godownName: g.godownName,
        isActive: g.isActive,
        isMain: g.isMain,
        productCount: heldBy.get(g.id) ?? 0,
        beingCounted: countedBy.has(g.id),
        countingBy: countedBy.get(g.id) ?? null,
        ownership: g.ownership,
        type: g.type,
      } satisfies GodownSummaryModel,
    }));
  }

  private full({ row, summary }: Awaited<ReturnType<GodownService["summaries"]>>[number]): GodownModel {
    return {
      ...summary,
      // (none on one saved before the address was asked in parts)
      address:
        row.city && row.district && row.state && row.stateCode && row.postalCode
          ? {
              addressLine1: row.addressLine1 ?? "",
              addressLine2: row.addressLine2,
              landmark: row.landmark,
              city: row.city,
              district: row.district,
              state: row.state,
              stateCode: row.stateCode,
              postalCode: row.postalCode,
            }
          : null,
      ownership: row.ownership,
      rent: num(row.rent),
      rentTimingInMonths: row.rentTimingInMonths,
      usedFrom: row.usedFrom,
      landlordId: row.landlordId,
      type: row.type,
      securityDeposit: num(row.securityDeposit),
    };
  }

  // the list everyone sees: names and what they hold, no rent or landlord
  async list(input: ListGodownsInputModel): Promise<GodownSummaryModel[]> {
    const rows = await this.summaries(input.includeInactive ? undefined : eq(godownsTable.isActive, true));
    return rows.map((r) => r.summary);
  }

  // one godown with its rental details, for the admin
  async get(input: GodownIdInputModel): Promise<GodownModel> {
    const [row] = await this.summaries(eq(godownsTable.id, input.id));
    if (!row) throw notFound();
    return this.full(row);
  }

  // two godowns can't share a name (compared without case or outer spaces)
  private async assertNameFree(name: string, exceptId?: string) {
    const [clash] = await db
      .select({ id: godownsTable.id })
      .from(godownsTable)
      .where(and(eq(sql`lower(${godownsTable.godownName})`, name.toLowerCase()), exceptId ? ne(godownsTable.id, exceptId) : undefined));
    if (clash) throw nameTaken();
  }

  // a rented godown's landlord must be an active one
  private async assertLandlord(id: string | null) {
    if (!id) return;
    const [landlord] = await db.select({ isActive: partiesTable.isActive }).from(partiesTable).where(and(eq(partiesTable.id, id), eq(partiesTable.type, "landlord")));
    if (!landlord?.isActive) throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a landlord." });
  }

  // the details as the godowns row keeps them: the address in its own columns
  private values({ address, ...details }: ReturnType<typeof createGodownInputModel.parse>["details"]) {
    return {
      ...details,
      ...address,
      rent: details.rent == null ? null : details.rent.toFixed(2),
      securityDeposit: details.securityDeposit == null ? details.securityDeposit : details.securityDeposit.toFixed(2),
    };
  }

  // a landlord's active rented godowns and offices, by name, each with its rent for a month
  async placesOf(landlordId: string): Promise<RentedPlaceModel[]> {
    const rows = await db
      .select()
      .from(godownsTable)
      .where(and(eq(godownsTable.landlordId, landlordId), eq(godownsTable.isActive, true), eq(godownsTable.ownership, "rented")))
      .orderBy(asc(godownsTable.godownName));
    return rows.map((g) => ({
      id: g.id,
      type: g.type,
      name: g.godownName,
      monthlyRent: g.rent == null ? null : Math.round((Number(g.rent) / (g.rentTimingInMonths ?? 1)) * 100) / 100,
      rentTimingInMonths: g.rentTimingInMonths,
      usedFrom: g.usedFrom,
      securityDeposit: num(g.securityDeposit),
    }));
  }

  // a landlord's place changed in Edit rent details, inside the Others save: only one of theirs, its name still its own
  async updateRentedIn(tx: Tx, landlordId: string, id: string, rawInput: RentedPlaceInputModel) {
    const p = rentedPlaceInputModel.parse(rawInput);
    const [row] = await tx
      .select({ id: godownsTable.id })
      .from(godownsTable)
      .where(and(eq(godownsTable.id, id), eq(godownsTable.landlordId, landlordId)))
      .for("update");
    if (!row) throw notFound();
    const [clash] = await tx
      .select({ id: godownsTable.id })
      .from(godownsTable)
      .where(and(eq(sql`lower(${godownsTable.godownName})`, p.name.toLowerCase()), ne(godownsTable.id, id)));
    if (clash) throw nameTaken();
    await tx
      .update(godownsTable)
      .set({
        godownName: p.name,
        type: p.type,
        rent: (Math.round(p.monthlyRent * p.rentTimingInMonths * 100) / 100).toFixed(2),
        rentTimingInMonths: p.rentTimingInMonths,
        usedFrom: p.usedFrom,
        securityDeposit: p.securityDeposit == null ? null : p.securityDeposit.toFixed(2),
      })
      .where(eq(godownsTable.id, id));
  }

  // a new landlord's place, made inside their save (an Others entry): a rented godown or office with that landlord. Its
  // rent is kept for each payment (the monthly rent times how often it's paid); the first godown ever is the main one
  async createRentedIn(tx: Tx, landlordId: string, rawInput: RentedPlaceInputModel) {
    const p = rentedPlaceInputModel.parse(rawInput);
    const [clash] = await tx
      .select({ id: godownsTable.id })
      .from(godownsTable)
      .where(eq(sql`lower(${godownsTable.godownName})`, p.name.toLowerCase()));
    if (clash) throw nameTaken();
    const [main] = await tx.select({ id: godownsTable.id }).from(godownsTable).where(eq(godownsTable.isMain, true));
    const [created] = await tx
      .insert(godownsTable)
      .values({
        godownName: p.name,
        type: p.type,
        ownership: "rented",
        rent: (Math.round(p.monthlyRent * p.rentTimingInMonths * 100) / 100).toFixed(2),
        rentTimingInMonths: p.rentTimingInMonths,
        usedFrom: p.usedFrom,
        securityDeposit: p.securityDeposit == null ? null : p.securityDeposit.toFixed(2),
        landlordId,
        isMain: !main,
      })
      .returning({ id: godownsTable.id });
    return created!.id;
  }

  // a new godown, with the stock already in it; both are saved together or not at all
  async create(rawInput: CreateGodownInputModel): Promise<GodownModel> {
    const { details, openingStock } = createGodownInputModel.parse(rawInput);
    await this.assertNameFree(details.godownName);
    await this.assertLandlord(details.landlordId);

    // opening stock only for active pack sizes that exist
    if (openingStock.length > 0) {
      const ids = openingStock.map((l) => l.productId);
      const found = await db
        .select({ id: productsTable.id, isActive: productsTable.isActive })
        .from(productsTable)
        .where(inArray(productsTable.id, ids));
      if (found.length !== ids.length) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
      if (found.some((p) => !p.isActive)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Opening stock can't include an inactive pack size." });
      }
    }

    try {
      const id = await db.transaction(async (tx) => {
        // the first godown added is the main one
        const [main] = await tx.select({ id: godownsTable.id }).from(godownsTable).where(eq(godownsTable.isMain, true));
        const [created] = await tx.insert(godownsTable).values({ ...this.values(details), isMain: !main }).returning({ id: godownsTable.id });
        await this.engine.apply(
          tx,
          openingStock.map((l) => ({ productId: l.productId, godownId: created!.id, delta: l.quantity })),
        );
        return created!.id;
      });
      return this.get({ id });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
  }

  // its details, and with them the Edit popup's switches: made active again first (so it can then be made main), the
  // main godown moved here, or made inactive last (once its details are saved); all together or not at all
  async update(rawInput: UpdateGodownInputModel): Promise<GodownModel> {
    const { id, details, makeMain, isActive } = updateGodownInputModel.parse(rawInput);
    await this.assertNameFree(details.godownName, id);
    await this.assertLandlord(details.landlordId);
    try {
      await db.transaction(async (tx) => {
        if (isActive === true) await this.activeIn(tx, id, true);
        const updated = await tx.update(godownsTable).set(this.values(details)).where(eq(godownsTable.id, id)).returning({ id: godownsTable.id });
        if (updated.length === 0) throw notFound();
        if (makeMain) await this.mainIn(tx, id);
        if (isActive === false) await this.activeIn(tx, id, false);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw nameTaken();
      throw error;
    }
    return this.get({ id });
  }

  // inactive only once it holds nothing (a count still open on it is dropped); reactivating is always allowed.
  // The godown row is locked first, so a move into it at the same moment either lands before the
  // check (and blocks this) or waits and then finds it inactive
  private async activeIn(tx: Tx, id: string, makeActive: boolean) {
    const [godown] = await tx.select({ id: godownsTable.id, isMain: godownsTable.isMain }).from(godownsTable).where(eq(godownsTable.id, id)).for("update");
    if (!godown) throw notFound();
    if (!makeActive) {
      if (godown.isMain) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This is the main godown. Make another one main first." });
      const [held] = await tx
        .select({ products: count() })
        .from(productGodownsTable)
        .where(and(eq(productGodownsTable.godownId, id), gt(productGodownsTable.quantity, 0)));
      if ((held?.products ?? 0) > 0) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This godown still holds stock. Move it out first." });
      }
    }
    await tx.update(godownsTable).set({ isActive: makeActive }).where(eq(godownsTable.id, id));
    if (!makeActive) await this.dropOpenCount(tx, id);
  }

  // a godown made inactive while being counted: its count so far goes, and a day left with only submitted godowns
  // is done
  private async dropOpenCount(tx: Tx, id: string) {
    const [open] = await tx
      .select({ id: stockCountGodownsTable.id, stockCountId: stockCountGodownsTable.stockCountId })
      .from(stockCountGodownsTable)
      .where(and(eq(stockCountGodownsTable.godownId, id), eq(stockCountGodownsTable.status, "counting")));
    if (!open) return;
    await tx
      .delete(stockCountProductsTable)
      .where(and(eq(stockCountProductsTable.stockCountId, open.stockCountId), eq(stockCountProductsTable.godownId, id)));
    await tx.delete(stockCountGodownsTable).where(eq(stockCountGodownsTable.id, open.id));
    const [left] = await tx
      .select({ n: count() })
      .from(godownsTable)
      .where(
        and(
          eq(godownsTable.isActive, true),
          sql`not exists (select 1 from ${stockCountGodownsTable} where ${stockCountGodownsTable.godownId} = ${godownsTable.id} and ${stockCountGodownsTable.stockCountId} = ${open.stockCountId} and ${stockCountGodownsTable.status} = 'submitted')`,
        ),
      );
    const [submitted] = await tx
      .select({ n: count() })
      .from(stockCountGodownsTable)
      .where(eq(stockCountGodownsTable.stockCountId, open.stockCountId));
    if (Number(left?.n ?? 0) === 0 && Number(submitted?.n ?? 0) > 0) {
      await tx
        .update(stockCountsTable)
        .set({ status: "completed" })
        .where(and(eq(stockCountsTable.id, open.stockCountId), eq(stockCountsTable.status, "in_progress")));
    }
  }

  // the main godown moves here (an active one): returned items go into it from now on
  private async mainIn(tx: Tx, id: string) {
    const [godown] = await tx.select({ isActive: godownsTable.isActive }).from(godownsTable).where(eq(godownsTable.id, id)).for("update");
    if (!godown) throw notFound();
    if (!godown.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An inactive godown can't be the main one." });
    await tx.update(godownsTable).set({ isMain: false }).where(eq(godownsTable.isMain, true));
    await tx.update(godownsTable).set({ isMain: true }).where(eq(godownsTable.id, id));
  }

  async setActive(input: SetGodownActiveInputModel): Promise<GodownModel> {
    await db.transaction((tx) => this.activeIn(tx, input.id, input.isActive));
    return this.get({ id: input.id });
  }

  async makeMain(input: GodownIdInputModel): Promise<GodownModel> {
    await db.transaction((tx) => this.mainIn(tx, input.id));
    return this.get({ id: input.id });
  }
}
