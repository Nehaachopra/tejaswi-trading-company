import { sql } from "@repo/database";
import { transactionsTable } from "@repo/database/schema";

type TransactionType = (typeof transactionsTable.$inferSelect)["type"];

// an opening balance is an Others entry with the sub-type opening_balance (an OT number, like every Others entry)
export const OPENING_BALANCE = "opening_balance";

// the transaction is a ledger's opening balance, or isn't
export const isOpeningBalance = sql`(${transactionsTable.type} = 'other' and ${transactionsTable.subType} = ${OPENING_BALANCE})`;
export const notOpeningBalance = sql`not (${transactionsTable.type} = 'other' and coalesce(${transactionsTable.subType}, '') = ${OPENING_BALANCE})`;

// a ledger statement line's type: an opening balance reads as "opening_balance" (Balance b/f), the rest as their own
export const lineType = sql<TransactionType>`case when ${isOpeningBalance} then ${OPENING_BALANCE} else ${transactionsTable.type}::text end`;

// a transaction row is an opening balance
export const openingBalanceRow = (t: { type: string; subType?: string | null }) => t.type === "other" && t.subType === OPENING_BALANCE;
