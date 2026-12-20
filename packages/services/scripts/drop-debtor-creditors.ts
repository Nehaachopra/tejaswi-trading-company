// once, after the Debtor-creditors group was dropped: each party ledger still in it moves, with every entry, to Debtors
// if the party has a sale, else to Creditors; then the empty group is removed. Prints what it moved. Safe to run again
// (with the group gone, it does nothing).
//   dotenv -e ../../.env -- tsx scripts/drop-debtor-creditors.ts

import { and, db, eq, inArray } from "@repo/database";
import { ledgerGroupsTable, ledgerMastersTable, ledgersTable, salesTable } from "@repo/database/schema";

// a group by its head and name, as the accounts structure names them
async function masterOf(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], type: "asset" | "liability", name: string) {
  const [row] = await tx
    .select({ id: ledgerMastersTable.id, ledgerGroupId: ledgerMastersTable.ledgerGroupId })
    .from(ledgerMastersTable)
    .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgerMastersTable.ledgerGroupId))
    .where(and(eq(ledgerGroupsTable.type, type), eq(ledgerMastersTable.name, name)));
  return row ?? null;
}

async function main() {
  await db.transaction(async (tx) => {
    const old = await masterOf(tx, "asset", "Debtor-creditors");
    if (!old) return console.log("No Debtor-creditors group: nothing to do.");
    const debtors = await masterOf(tx, "asset", "Debtors");
    const creditors = await masterOf(tx, "liability", "Creditors");
    if (!debtors || !creditors) throw new Error("Debtors or Creditors is missing.");

    // the ledgers in it, and which of their parties have a sale
    const ledgers = await tx
      .select({ id: ledgersTable.id, name: ledgersTable.name, partyId: ledgersTable.referenceId })
      .from(ledgersTable)
      .where(eq(ledgersTable.ledgerMasterId, old.id));
    const partyIds = ledgers.flatMap((l) => (l.partyId ? [l.partyId] : []));
    const sold = new Set(
      partyIds.length === 0
        ? []
        : (await tx.selectDistinct({ partyId: salesTable.partyId }).from(salesTable).where(inArray(salesTable.partyId, partyIds))).map((s) => s.partyId),
    );

    // each moved, its entries untouched (they're on the ledger, not the group)
    for (const l of ledgers) {
      const to = l.partyId && sold.has(l.partyId) ? debtors : creditors;
      await tx.update(ledgersTable).set({ ledgerMasterId: to.id, ledgerGroupId: to.ledgerGroupId }).where(eq(ledgersTable.id, l.id));
      console.log(`${l.name} → ${to === debtors ? "Debtors" : "Creditors"}`);
    }

    // then the group itself
    await tx.delete(ledgerMastersTable).where(eq(ledgerMastersTable.id, old.id));
    console.log(`Moved ${ledgers.length} ledger(s); Debtor-creditors removed.`);
  });
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
