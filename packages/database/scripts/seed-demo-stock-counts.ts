// demo stock counts for the Stock count calendar, over every active godown and what it holds now: 2 December matched
// (every pack size counted as the app holds it); 3 December one shortage and one excess; 28 November and 4 December
// many of both (shortages of 1 to 4, excesses of 2 to 5), all waiting to be resolved; partially counted (half the
// godowns): 1 December matched, 30 November with shortages. Only the count rows: no stock
// change, no ledger entries. Days already there are left alone, so it can run again to add new ones. The ids go to
// .demo-stock-counts.json; `--remove` deletes exactly those, by id.
//   pnpm --filter @repo/database seed:counts
//   pnpm --filter @repo/database seed:counts --remove

import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { and, eq, gt, inArray } from "drizzle-orm";

import { db } from "../index";
import { godownsTable, productGodownsTable, stockCountGodownsTable, stockCountProductsTable, stockCountResolutionsTable, stockCountsTable, usersTable } from "../schema";

const IDS_FILE = join(__dirname, ".demo-stock-counts.json");
// each day, and what was counted of the i-th pack size the app holds `held` of; a partial day (closed unfinished the
// next day) has only the first half of the godowns, by name, submitted
const DAYS: { date: string; counted: (held: number, i: number) => number; partial?: boolean }[] = [
  { date: "2026-12-02", counted: (h) => h },
  { date: "2026-12-03", counted: (h, i) => (i === 0 ? Math.max(0, h - 2) : i === 1 ? h + 1 : h) },
  { date: "2026-11-28", counted: (h, i) => (i % 3 === 0 ? h + 5 : i % 3 === 1 ? Math.max(0, h - 4) : h) },
  { date: "2026-12-04", counted: (h, i) => [Math.max(0, h - 3), h + 2, Math.max(0, h - 1), h + 4, h][i % 5]! },
  { date: "2026-12-01", counted: (h) => h, partial: true },
  { date: "2026-11-30", counted: (h, i) => (i % 2 === 0 ? Math.max(0, h - 2) : h), partial: true },
];

type Ids = { counts: string[]; godowns: string[]; products: string[] };

async function remove() {
  if (!existsSync(IDS_FILE)) return console.log("Nothing to remove.");
  const ids = JSON.parse(readFileSync(IDS_FILE, "utf8")) as Ids;
  await db.transaction(async (tx) => {
    // (any resolutions made while testing go with their lines; their transactions stay)
    if (ids.products.length) await tx.delete(stockCountResolutionsTable).where(inArray(stockCountResolutionsTable.stockCountProductId, ids.products));
    if (ids.products.length) await tx.delete(stockCountProductsTable).where(inArray(stockCountProductsTable.id, ids.products));
    if (ids.godowns.length) await tx.delete(stockCountGodownsTable).where(inArray(stockCountGodownsTable.id, ids.godowns));
    if (ids.counts.length) await tx.delete(stockCountsTable).where(inArray(stockCountsTable.id, ids.counts));
  });
  unlinkSync(IDS_FILE);
  console.log(`Removed ${ids.counts.length} counts.`);
}

async function seed() {
  // (what's seeded already: kept, and added to)
  const ids: Ids = existsSync(IDS_FILE) ? (JSON.parse(readFileSync(IDS_FILE, "utf8")) as Ids) : { counts: [], godowns: [], products: [] };
  const there = new Set((await db.select({ d: stockCountsTable.countDate }).from(stockCountsTable)).map((r) => String(r.d)));
  const todo = DAYS.filter((d) => !there.has(d.date));
  if (!todo.length) return console.log("Every demo day is there already.");
  const [admin] = await db.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.role, "admin")).limit(1);
  const godowns = await db.select().from(godownsTable).where(eq(godownsTable.isActive, true));
  const held = await db
    .select({ productId: productGodownsTable.productId, godownId: productGodownsTable.godownId, quantity: productGodownsTable.quantity })
    .from(productGodownsTable)
    .where(and(inArray(productGodownsTable.godownId, godowns.map((g) => g.id)), gt(productGodownsTable.quantity, 0)));
  if (held.length < 2) throw new Error("Need at least two pack sizes in stock to seed a mismatch.");

  await db.transaction(async (tx) => {
    for (const { date: day, counted: countOf, partial } of todo) {
      // the godowns counted that day: all, or the first half by name
      const byName = [...godowns].sort((a, b) => a.godownName.localeCompare(b.godownName));
      const counted = partial ? byName.slice(0, Math.ceil(byName.length / 2)) : byName;
      const inDay = new Set(counted.map((g) => g.id));
      const [count] = await tx
        .insert(stockCountsTable)
        .values({ countDate: day, status: partial ? "partly_completed" : "completed", countedBy: admin?.id ?? null })
        .returning({ id: stockCountsTable.id });
      ids.counts.push(count!.id);
      const at = new Date(`${day}T10:00:00+05:30`);
      for (const g of counted) {
        const [cg] = await tx
          .insert(stockCountGodownsTable)
          .values({ stockCountId: count!.id, godownId: g.id, godownName: g.godownName, status: "submitted", startedAt: at, submittedAt: at })
          .returning({ id: stockCountGodownsTable.id });
        ids.godowns.push(cg!.id);
      }
      // every pack size held, counted as the day says
      const lines = held.filter((h) => inDay.has(h.godownId)).map((h, i) => {
        const counted = countOf(h.quantity, i);
        return {
          stockCountId: count!.id,
          godownId: h.godownId,
          godownName: godowns.find((g) => g.id === h.godownId)!.godownName,
          productId: h.productId,
          systemQuantity: h.quantity,
          countedQuantity: counted,
        };
      });
      const rows = await tx.insert(stockCountProductsTable).values(lines).returning({ id: stockCountProductsTable.id });
      ids.products.push(...rows.map((r) => r.id));
    }
  });
  writeFileSync(IDS_FILE, JSON.stringify(ids, null, 2));
  console.log(`Seeded ${todo.map((d) => d.date).join(", ")}, ${held.length} pack sizes each.`);
}

(process.argv.includes("--remove") ? remove() : seed())
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
