import { and, db, eq, gt, inArray, sql } from "@repo/database";
import { stockCountGodownsTable } from "@repo/database/schema";

// a godown is locked while its count is going on: from the first count typed till it is submitted or cancelled, or
// until an hour passes with no count typed in it (then it is paused: unlocked, its counts kept till someone keeps or resets them)
export const COUNT_IDLE_MS = 60 * 60 * 1000;

type Reader = Pick<typeof db, "select">;

// the godowns locked now (of those asked, or all), each with who typed its last count
export async function lockedGodowns(tx: Reader = db, godownIds?: string[]) {
  const g = stockCountGodownsTable;
  // who counted last there: the last count line touched, else whoever began the day
  // (columns written with their table names: drizzle drops them in a one-table select, which made them ambiguous)
  const person = sql<string | null>`coalesce(
    (select u.name from stock_count_products p
       join users u on u.id = p.counted_by_id
       where p.stock_count_id = stock_count_godowns.stock_count_id and p.godown_id = stock_count_godowns.godown_id
       order by p.updated_at desc limit 1),
    (select u.name from stock_counts c
       join users u on u.id = c.counted_by
       where c.id = stock_count_godowns.stock_count_id))`;
  return tx
    .select({ godownId: g.godownId, godownName: g.godownName, person })
    .from(g)
    .where(
      and(
        eq(g.status, "counting"),
        gt(g.updatedAt, new Date(Date.now() - COUNT_IDLE_MS)),
        godownIds ? inArray(g.godownId, godownIds) : undefined,
      ),
    );
}
