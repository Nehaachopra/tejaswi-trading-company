import { and, db, eq, gt, inArray, sql } from "@repo/database";
import { stockCountGodownsTable, stockCountProductsTable, stockCountsTable, usersTable } from "@repo/database/schema";

// a godown is locked while its count is going on: from the first count typed till it is submitted or cancelled, or
// until an hour passes with no count typed in it (then its count is wiped the next time stock count is opened)
export const COUNT_IDLE_MS = 60 * 60 * 1000;

type Reader = Pick<typeof db, "select">;

// the godowns locked now (of those asked, or all), each with who typed its last count
export async function lockedGodowns(tx: Reader = db, godownIds?: string[]) {
  const g = stockCountGodownsTable;
  // who counted last there: the last count line touched, else whoever began the day
  const person = sql<string | null>`coalesce(
    (select ${usersTable.name} from ${stockCountProductsTable}
       join ${usersTable} on ${usersTable.id} = ${stockCountProductsTable.countedById}
       where ${stockCountProductsTable.stockCountId} = ${g.stockCountId} and ${stockCountProductsTable.godownId} = ${g.godownId}
       order by ${stockCountProductsTable.updatedAt} desc limit 1),
    (select ${usersTable.name} from ${stockCountsTable}
       join ${usersTable} on ${usersTable.id} = ${stockCountsTable.countedBy}
       where ${stockCountsTable.id} = ${g.stockCountId}))`;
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
