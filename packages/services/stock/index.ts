import { TRPCError } from "@trpc/server";
import { aliasedTable, and, asc, db, desc, eq, gt, gte, lt, lte, or, sql } from "@repo/database";
import {
  categoriesTable,
  godownsTable,
  productGodownsTable,
  productsTable,
  stockMovesTable,
  subCategoriesTable,
} from "@repo/database/schema";

import { lockedGodowns } from "../stock-count/lock";
import StockEngine from "./engine";
import {
  type ActorModel,
  type GodownStockModel,
  type ListMovesInputModel,
  type MoveMonthModel,
  type MoveStockInputModel,
  moveStockInputModel,
  type ProductStockInputModel,
  type ProductStockModel,
  type StockMoveModel,
} from "./model";

export const UNIT = { KGS: "kg", LTR: "ltr", BOX: "box", PCS: "pcs" } as const;

// "rice sona masoori india gate 25 kg", as stock_moves keeps it (200 characters at most)
export const productNameSnapshot = (p: {
  categoryName: string;
  subCategoryName: string;
  brand: string;
  name: string | null;
  packSize: number;
  packSizeCode: keyof typeof UNIT;
  // how many of that size make one pack: "1 ltr × 10"; nothing added for 1
  packCount?: number;
}) =>
  [p.categoryName, p.subCategoryName, p.brand, p.name, `${p.packSize} ${UNIT[p.packSizeCode]}${(p.packCount ?? 1) > 1 ? ` × ${p.packCount}` : ""}`]
    .filter(Boolean)
    .join(" ")
    .slice(0, 200);

// what's in each godown, one pack size across godowns, and moving stock between godowns;
// every change goes through the stock engine
export default class StockService {
  constructor(private readonly engine = new StockEngine()) {}

  // /stock: one card per active godown with the products it holds, grouped like the product cards
  // (sub-category, brand, name), each pack size with its quantity in that godown
  async byGodown(): Promise<GodownStockModel[]> {
    const [godowns, rows, counting] = await Promise.all([
      db.select().from(godownsTable).where(eq(godownsTable.isActive, true)).orderBy(asc(godownsTable.godownName)),
      db
        .select({
          godownId: productGodownsTable.godownId,
          quantity: productGodownsTable.quantity,
          product: productsTable,
          categoryName: categoriesTable.name,
          subCategoryName: subCategoriesTable.name,
        })
        .from(productGodownsTable)
        .innerJoin(productsTable, eq(productsTable.id, productGodownsTable.productId))
        .innerJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
        .innerJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
        .where(gt(productGodownsTable.quantity, 0))
        .orderBy(
          asc(categoriesTable.name),
          asc(subCategoriesTable.name),
          asc(productsTable.brand),
          asc(productsTable.name),
          asc(productsTable.packSizeCode),
          asc(productsTable.packSize),
        ),
      lockedGodowns(),
    ]);
    const countedBy = new Map(counting.map((c) => [c.godownId, c.person]));

    const cards = new Map<string, GodownStockModel>(
      godowns.map((g) => [g.id, { godownId: g.id, godownName: g.godownName, isMain: g.isMain, beingCounted: countedBy.has(g.id), countingBy: countedBy.get(g.id) ?? null, ownership: g.ownership, type: g.type, productCount: 0, products: [] }]),
    );
    for (const { godownId, quantity, product: p, categoryName, subCategoryName } of rows) {
      const card = cards.get(godownId);
      if (!card) continue; // an inactive godown holds nothing, but skip it if it ever does
      // a product is one sub-category, brand, name and unit, as on the Products page
      const key = `${p.subCategoryId}|${p.brand}|${p.name ?? ""}|${p.packSizeCode}`;
      let group = card.products.find((g) => g.key === key);
      if (!group) {
        group = { key, categoryName, subCategoryName, brand: p.brand, name: p.name, imageUrl: p.imageUrl, packs: [] };
        card.products.push(group);
      }
      group.imageUrl ??= p.imageUrl;
      group.packs.push({ productId: p.id, packSizeCode: p.packSizeCode, packSize: p.packSize, packCount: p.packCount, quantity, imageUrl: p.imageUrl });
      card.productCount++;
    }
    return [...cards.values()];
  }

  // one pack size: its total, reserved and free quantities, and how much each godown holds
  async product(input: ProductStockInputModel): Promise<ProductStockModel> {
    const [product] = await db.select().from(productsTable).where(eq(productsTable.id, input.productId));
    if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
    const godowns = await db
      .select({ godownId: productGodownsTable.godownId, godownName: godownsTable.godownName, quantity: productGodownsTable.quantity })
      .from(productGodownsTable)
      .innerJoin(godownsTable, eq(godownsTable.id, productGodownsTable.godownId))
      .where(and(eq(productGodownsTable.productId, input.productId), gt(productGodownsTable.quantity, 0)))
      .orderBy(asc(godownsTable.godownName));
    return {
      productId: product.id,
      quantity: product.quantity,
      reservedQuantity: product.reservedQuantity,
      unreservedQuantity: product.unreservedQuantity,
      godowns,
    };
  }

  // move stock from one godown to another: same business and GSTIN, so no GST and no ledger entry;
  // only the two godowns change, and the move is logged with who did it
  async move(rawInput: MoveStockInputModel, actor: ActorModel): Promise<StockMoveModel> {
    const input = moveStockInputModel.parse(rawInput);

    const [product] = await db
      .select({
        packSize: productsTable.packSize,
        packCount: productsTable.packCount,
        packSizeCode: productsTable.packSizeCode,
        brand: productsTable.brand,
        name: productsTable.name,
        categoryName: categoriesTable.name,
        subCategoryName: subCategoriesTable.name,
      })
      .from(productsTable)
      .innerJoin(categoriesTable, eq(categoriesTable.id, productsTable.categoryId))
      .innerJoin(subCategoriesTable, eq(subCategoriesTable.id, productsTable.subCategoryId))
      .where(eq(productsTable.id, input.productId));
    if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });

    const id = await db.transaction(async (tx) => {
      await this.engine.apply(tx, [
        { productId: input.productId, godownId: input.fromGodownId, delta: -input.quantity },
        { productId: input.productId, godownId: input.toGodownId, delta: input.quantity },
      ]);
      const [move] = await tx
        .insert(stockMovesTable)
        .values({
          productId: input.productId,
          productNameSnapshot: productNameSnapshot(product),
          fromGodownId: input.fromGodownId,
          toGodownId: input.toGodownId,
          quantity: input.quantity,
          vehicleNumber: input.vehicleNumber,
          remarks: input.remarks,
          movedById: actor.id,
          movedByName: actor.name.slice(0, 30),
        })
        .returning({ id: stockMovesTable.id });
      return move!.id;
    });

    const [saved] = await this.moves({ limit: 1 }, id);
    return saved!;
  }

  // the months holding a move (in India), newest first: what Moves history's Month filter offers
  async moveMonths(): Promise<MoveMonthModel[]> {
    const ym = sql<string>`to_char(${stockMovesTable.createdAt} at time zone 'Asia/Kolkata', 'YYYY-MM')`;
    const rows = await db.selectDistinct({ ym }).from(stockMovesTable).orderBy(desc(ym));
    return rows.map((r) => ({ year: Number(r.ym.slice(0, 4)), month: Number(r.ym.slice(5, 7)) }));
  }

  // the move history, newest first (or one move by its id)
  async moves(input: ListMovesInputModel, id?: string): Promise<StockMoveModel[]> {
    const from = aliasedTable(godownsTable, "from_godown");
    const to = aliasedTable(godownsTable, "to_godown");
    const rows = await db
      .select({
        move: stockMovesTable,
        fromGodownName: from.godownName,
        fromGodownType: from.type,
        toGodownName: to.godownName,
        toGodownType: to.type,
      })
      .from(stockMovesTable)
      .innerJoin(from, eq(from.id, stockMovesTable.fromGodownId))
      .innerJoin(to, eq(to.id, stockMovesTable.toGodownId))
      .where(
        and(
          id ? eq(stockMovesTable.id, id) : undefined,
          input.productId ? eq(stockMovesTable.productId, input.productId) : undefined,
          input.godownId ? or(eq(stockMovesTable.fromGodownId, input.godownId), eq(stockMovesTable.toGodownId, input.godownId)) : undefined,
          input.before ? lt(stockMovesTable.createdAt, input.before) : undefined,
          input.from ? gte(stockMovesTable.createdAt, input.from) : undefined,
          input.to ? lte(stockMovesTable.createdAt, input.to) : undefined,
        ),
      )
      .orderBy(desc(stockMovesTable.createdAt))
      .limit(input.limit);

    return rows.map(({ move: m, fromGodownName, fromGodownType, toGodownName, toGodownType }) => ({
      id: m.id,
      productId: m.productId,
      productName: m.productNameSnapshot,
      fromGodownId: m.fromGodownId,
      fromGodownName,
      fromGodownType,
      toGodownId: m.toGodownId,
      toGodownName,
      toGodownType,
      quantity: m.quantity,
      vehicleNumber: m.vehicleNumber,
      remarks: m.remarks,
      movedByName: m.movedByName,
      movedAt: m.createdAt,
    }));
  }
}
