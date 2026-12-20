import { TRPCError } from "@trpc/server";
import { rolesOf } from "../party/model";
import { and, asc, count, db, desc, eq, gte, inArray, isNull, lt, lte, ne, notInArray, type SQL, sql } from "@repo/database";
import { isOpeningBalance, lineType, notOpeningBalance } from "./opening";
import { bankDetailsTable, bankUpiIdsTable, employeesTable, ledgerEntriesTable, ledgerGroupsTable, lendersTable, partyPaidBeforeTable, ledgerMastersTable, ledgersTable, partiesTable, partyAddressesTable, partyUpiIdsTable, paymentsTable, receiptsTable, transactionEditLogsTable, transactionsTable } from "@repo/database/schema";

// the picker: the ledgers used last when nothing is typed, and at most this many matches when something is
const RECENT_PICKS = 14;
// how close a party's name must be spelt to what's typed to count as a match (0 to 1; trigram word similarity)
const FUZZY_FLOOR = 0.4;
const PICK_LIMIT = 20;

import type { Tx } from "../stock/engine";
import AssignedIdCounter from "../transaction/assigned-id";
import LedgerEngine from "./engine";
import { fyStart } from "./fy-start";
import { fromPaise, toPaise } from "./money";
import {
  type ActorModel,
  type HeadMonthsInputModel,
  headMonthsInputModel,
  type LedgerDeletableModel,
  type BalanceModel,
  type CreateLedgerInputModel,
  createLedgerInputModel,
  type LedgerBalanceModel,
  type LedgerIdInputModel,
  type LedgerModel,
  type JournalLedgerModel,
  type LedgerSummaryModel,
  type OpeningBalanceModel,
  type OverviewModel,
  type TrialBalanceModel,
  type PickLedgersInputModel,
  pickLedgersInputModel,
  type SetLedgerActiveInputModel,
  setLedgerActiveInputModel,
  type UpdateLedgerInputModel,
  updateLedgerInputModel,
  openingBalanceModel,
  type SavedOpeningBalanceModel,
  type StatementInputModel,
  statementInputModel,
  type StatementModel,
  OWN_SCREEN_LEDGERS,
  fitsPaymentKind,
  fitsReceiptKind,
  BUYER_MASTERS,
  SELLER_MASTERS,
  type PaymentKind,
  type PickedLedgerModel,
  type ReceiptKind,
  TAX_LEDGERS,
  type TdsType,
  type GroupLedgersInputModel,
  groupLedgersInputModel,
  type GroupLedgerModel,
  GST_INPUT_KEYS,
  GST_PAYABLE_KEYS,
  fitsJournal,
  type GroupTrendInputModel,
  groupTrendInputModel,
  type GroupTrendModel,
  type LedgerTrendInputModel,
  ledgerTrendInputModel,
} from "./model";
import { GROUPS, type GroupType, LEDGERS, type LedgerKey, MASTERS, type MasterKey } from "./structure";

// a day as India sees it, YYYY-MM-DD
const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

const MASTER_KEY = new Map(Object.entries(MASTERS).map(([key, m]) => [`${m.group}|${m.name}`, key]));
const LEDGER_KEY = new Map(Object.entries(LEDGERS).map(([key, l]) => [`${l.group}|${l.name}`, key]));

// a signed amount in paise (debit plus, credit minus) as an amount and its side
const asBalance = (paise: number): BalanceModel => ({ amount: Number(fromPaise(Math.abs(paise))), side: paise < 0 ? "credit" : "debit" });

// the first moment of tomorrow in India: entries dated from then on are post-dated
const tomorrowInIndia = () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return new Date(new Date(`${today}T00:00:00+05:30`).getTime() + 24 * 60 * 60 * 1000);
};

// the close of each of the last `months` months, this month last: the start of the month after it, in India (this
// month's: tomorrow's start)
const monthCloses = (months: number) => {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).split("-").map(Number) as [number, number];
  return Array.from({ length: months }, (_, i) => {
    if (i === months - 1) return tomorrowInIndia();
    const at = y * 12 + (m - 1) - (months - 1 - i) + 1;
    return new Date(`${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}-01T00:00:00+05:30`);
  });
};

// how many months from April (the financial year's start, in India) to this month, both counted: 1 in April, 12 in March
const monthsSinceApril = () => {
  const m = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).split("-")[1]);
  return ((m - 4 + 12) % 12) + 1;
};

// a delete still pointed to by another table: that table's name, else null (any other error)
const referrer = (err: unknown): string | null => {
  const e = ((err as { cause?: unknown })?.cause ?? err) as { code?: string; table?: string; message?: string };
  if (e?.code !== "23503" && e?.code !== "23001") return null;
  return e.message?.match(/on table "([a-z_]+)"\s*$/)?.[1] ?? e.table ?? "";
};

// why a delete is refused, from the table still pointing to what it removes: a transaction (sale, payment, contra ...),
// an order, a due, a godown rented from them, salary records, or anything else
const reasonOf = (table: string): Exclude<LedgerDeletableModel["reason"], null> =>
  /order/.test(table)
    ? "orders"
    : /^due/.test(table)
      ? "dues"
      : table === "godowns"
        ? "godown"
        : /salar/.test(table)
          ? "salary"
          : /^(ledger_entries|sales|purchases|payments|receipts|contras|drawings|others|transaction_|sale_|purchase_|return_)/.test(table)
            ? "entries"
            : "records";

// a delete refused, and why (see ledgerDeletableModel)
class Refused extends Error {
  constructor(readonly reason: Exclude<LedgerDeletableModel["reason"], null>) {
    super(reason);
  }
}

// ends a trial delete, rolling it back
class DryRun extends Error {}

const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "Ledger not found." });

// the accounting structure, its fixed ledgers and masters, and opening balances; every entry goes
// through the ledger engine
// an expense head's TDS: what it was set to, or what a built-in head carries
const BUILT_IN_TDS: Record<string, TdsType> = { rent: "rent", transport: "contract", labour: "contract", brokerage: "brokerage", professionalFees: "professional", legalFees: "professional" };
// a head's TDS: the website's, by the built-in head it is; a ledger the admin added never carries any
const tdsTypeOf = (key: string | null): TdsType | null => (key ? (BUILT_IN_TDS[key] ?? null) : null);

export default class AccountsService {
  // ids never change once created (ledgers and masters can't be deleted), so they are looked up once
  private readonly ids = new Map<string, string>();

  constructor(
    private readonly engine = new LedgerEngine(),
    private readonly counter = new AssignedIdCounter(),
  ) {}

  // creates whatever part of the structure is missing; safe to run on every start
  async ensureStructure() {
    await db.transaction(async (tx) => {
      // one setup at a time, even if two API processes start together
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('accounting_structure'))`);

      // the groups
      const groups = await tx.select().from(ledgerGroupsTable);
      const groupId = new Map(groups.map((g) => [g.type as string, g.id]));
      for (const [type, name] of Object.entries(GROUPS) as [GroupType, string][]) {
        if (groupId.has(type)) continue;
        const [created] = await tx.insert(ledgerGroupsTable).values({ type, name }).returning({ id: ledgerGroupsTable.id });
        groupId.set(type, created!.id);
      }

      // the masters
      const masters = await tx.select().from(ledgerMastersTable);
      const haveMaster = new Set(masters.map((m) => `${m.ledgerGroupId}|${m.name}`));
      for (const m of Object.values(MASTERS)) {
        const ledgerGroupId = groupId.get(m.group)!;
        if (!haveMaster.has(`${ledgerGroupId}|${m.name}`)) await tx.insert(ledgerMastersTable).values({ name: m.name, ledgerGroupId });
      }
      // banks and NBFCs had a Bank loans group of their own: their ledgers (entries kept) move into Lenders, and it goes
      const liability = groupId.get("liability")!;
      const oldLoanMasters = masters.filter((m) => m.ledgerGroupId === liability && m.name === "Bank loans").map((m) => m.id);
      if (oldLoanMasters.length > 0) {
        const [lenders] = await tx
          .select({ id: ledgerMastersTable.id })
          .from(ledgerMastersTable)
          .where(and(eq(ledgerMastersTable.ledgerGroupId, liability), eq(ledgerMastersTable.name, MASTERS.lenders.name)));
        await tx.update(ledgersTable).set({ ledgerMasterId: lenders!.id }).where(inArray(ledgersTable.ledgerMasterId, oldLoanMasters));
        await tx.delete(ledgerMastersTable).where(inArray(ledgerMastersTable.id, oldLoanMasters));
      }

      // the fixed ledgers; one that has moved to another head (Sale return to Expense, Purchase return to Income)
      // is moved there with its entries, not created twice
      const fixed = await tx.select().from(ledgersTable).where(and(isNull(ledgersTable.referenceId), isNull(ledgersTable.ledgerMasterId)));
      for (const l of Object.values(LEDGERS)) {
        const ledgerGroupId = groupId.get(l.group)!;
        // found whatever its case (or by the name it had before a rename), and kept in lowercase like every other name
        const was = "was" in l ? l.was : null;
        const found =
          fixed.find((f) => f.name.toLowerCase() === l.name) ?? (was ? fixed.find((f) => f.name.toLowerCase() === was) : undefined);
        if (!found) await tx.insert(ledgersTable).values({ name: l.name, ledgerGroupId, balance: "0.00" });
        else if (found.ledgerGroupId !== ledgerGroupId || found.name !== l.name) {
          await tx.update(ledgersTable).set({ ledgerGroupId, name: l.name }).where(eq(ledgersTable.id, found.id));
        }
      }

      // parties saved with one type (the old column) get it as their list of types; customer_supplier is both
      await tx.execute(sql`
        update parties
        set types = case when type = 'customer_supplier' then array['customer', 'supplier']::party_type[] else array[type]::party_type[] end
        where type is not null and cardinality(types) = 0
      `);
    });
  }

  // a fixed ledger's id, such as Cash or Capital
  async ledgerId(tx: Tx, key: LedgerKey) {
    const cached = this.ids.get(`ledger:${key}`);
    if (cached) return cached;
    const { group, name } = LEDGERS[key];
    const [row] = await tx
      .select({ id: ledgersTable.id })
      .from(ledgersTable)
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgersTable.ledgerGroupId))
      .where(and(eq(ledgerGroupsTable.type, group), eq(ledgersTable.name, name), isNull(ledgersTable.referenceId)));
    if (!row) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `The ${name} ledger is missing.` });
    this.ids.set(`ledger:${key}`, row.id);
    return row.id;
  }

  // a master's id and its group's, for a new bank, party or employee ledger
  async master(tx: Tx, key: MasterKey) {
    const cached = this.ids.get(`master:${key}`);
    if (cached) return JSON.parse(cached) as { id: string; ledgerGroupId: string };
    const { group, name } = MASTERS[key];
    const [row] = await tx
      .select({ id: ledgerMastersTable.id, ledgerGroupId: ledgerMastersTable.ledgerGroupId })
      .from(ledgerMastersTable)
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgerMastersTable.ledgerGroupId))
      .where(and(eq(ledgerGroupsTable.type, group), eq(ledgerMastersTable.name, name)));
    if (!row) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: `The ${name} master is missing.` });
    this.ids.set(`master:${key}`, JSON.stringify(row));
    return row;
  }

  // each ledger's balance as of today, and what its post-dated entries will add
  // (`q`: inside a save, so what the save has posted so far counts)
  async balances(ledgerIds: string[], q: Tx | typeof db = db): Promise<Map<string, LedgerBalanceModel>> {
    if (ledgerIds.length === 0) return new Map();
    const later = tomorrowInIndia();
    const rows = await q
      .select({
        id: ledgersTable.id,
        balance: ledgersTable.balance,
        balanceType: ledgersTable.balanceType,
        postDated: sql<string>`coalesce(sum(case when ${ledgerEntriesTable.transactionType} = 'debit' then ${ledgerEntriesTable.amount} else -${ledgerEntriesTable.amount} end), 0)`,
      })
      .from(ledgersTable)
      .leftJoin(ledgerEntriesTable, and(eq(ledgerEntriesTable.ledgerId, ledgersTable.id), sql`${ledgerEntriesTable.dateTime} >= ${later}`))
      .where(inArray(ledgersTable.id, ledgerIds))
      .groupBy(ledgersTable.id);
    return new Map(
      rows.map((r) => {
        const total = (r.balanceType === "debit" ? 1 : -1) * toPaise(r.balance);
        const postDated = toPaise(r.postDated);
        return [r.id, { today: asBalance(total - postDated), postDated: postDated === 0 ? null : asBalance(postDated) }];
      }),
    );
  }

  // a ledger group's balance at the close of each of its last `days` days, today last: every ledger in it (inactive ones
  // too), its balance now less what was posted after that day (post-dated entries included)
  async groupTrend(rawInput: GroupTrendInputModel): Promise<GroupTrendModel> {
    const { master, days } = groupTrendInputModel.parse(rawInput);
    const key = master as MasterKey;
    if (!MASTERS[key]) throw new TRPCError({ code: "NOT_FOUND", message: "Ledger group not found." });
    const { group, name } = MASTERS[key];
    const ledgers = await db
      .select({ id: ledgersTable.id, balance: ledgersTable.balance, balanceType: ledgersTable.balanceType })
      .from(ledgersTable)
      .innerJoin(ledgerMastersTable, eq(ledgerMastersTable.id, ledgersTable.ledgerMasterId))
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgerMastersTable.ledgerGroupId))
      .where(and(eq(ledgerGroupsTable.type, group), eq(ledgerMastersTable.name, name)));
    const tomorrow = tomorrowInIndia().getTime();
    return this.trendOf(ledgers, Array.from({ length: days }, (_, i) => new Date(tomorrow - (days - 1 - i) * 24 * 60 * 60 * 1000)));
  }

  // a head's balance (every ledger under it, inactive ones too; Trading only under Income, where it's kept) at the end
  // of each month from 1 April (the financial year's start), this month's as of today (last). Profit and Loss: the
  // result worked out from income, expenses and their own ledgers together (credit is a profit, debit a loss), as
  // their totals are
  async headMonths(rawInput: HeadMonthsInputModel): Promise<GroupTrendModel> {
    const { head } = headMonthsInputModel.parse(rawInput);
    const heads: GroupType[] = head === "profit" || head === "loss" ? ["income", "expense", "profit", "loss"] : [head];
    const ledgers = await db
      .select({ id: ledgersTable.id, balance: ledgersTable.balance, balanceType: ledgersTable.balanceType })
      .from(ledgersTable)
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgersTable.ledgerGroupId))
      .where(inArray(ledgerGroupsTable.type, heads));
    return this.trendOf(ledgers, monthCloses(monthsSinceApril()));
  }

  // one ledger's balance at the end of each month from 1 April (the financial year's start), this month's as of today
  // (last)
  async ledgerTrend(rawInput: LedgerTrendInputModel): Promise<GroupTrendModel> {
    const { ledgerId } = ledgerTrendInputModel.parse(rawInput);
    const ledgers = await db
      .select({ id: ledgersTable.id, balance: ledgersTable.balance, balanceType: ledgersTable.balanceType })
      .from(ledgersTable)
      .where(eq(ledgersTable.id, ledgerId));
    if (ledgers.length === 0) throw notFound();
    return this.trendOf(ledgers, monthCloses(monthsSinceApril()));
  }

  // the balance of some ledgers together at each close (the start of the day after): their balance now less what was
  // posted from then on (post-dated entries included); each read as the day before its close
  private async trendOf(ledgers: { id: string; balance: string; balanceType: "debit" | "credit" }[], closes: Date[]) {
    const now = ledgers.reduce((sum, l) => sum + (l.balanceType === "debit" ? 1 : -1) * toPaise(l.balance), 0);
    const dayMs = 24 * 60 * 60 * 1000;
    const ids = ledgers.map((l) => l.id);
    // what was posted at or after each close, signed (debit adds)
    const after = await Promise.all(
      closes.map(async (close) => {
        if (ids.length === 0) return 0;
        const [row] = await db
          .select({ sum: sql<string>`coalesce(sum(case when ${ledgerEntriesTable.transactionType} = 'debit' then ${ledgerEntriesTable.amount} else -${ledgerEntriesTable.amount} end), 0)` })
          .from(ledgerEntriesTable)
          .where(and(inArray(ledgerEntriesTable.ledgerId, ids), gte(ledgerEntriesTable.dateTime, close)));
        return toPaise(row!.sum);
      }),
    );
    return closes.map((close, i) => ({
      day: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(close.getTime() - dayMs)),
      balance: asBalance(now - after[i]!),
    }));
  }

  // the ledgers that have entries from anything besides their opening balance (then it can't change)
  async withEntries(ledgerIds: string[]): Promise<Set<string>> {
    if (ledgerIds.length === 0) return new Set();
    const rows = await db
      .select({ ledgerId: ledgerEntriesTable.ledgerId, n: count() })
      .from(ledgerEntriesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, ledgerEntriesTable.transactionId))
      .where(and(inArray(ledgerEntriesTable.ledgerId, ledgerIds), notOpeningBalance))
      .groupBy(ledgerEntriesTable.ledgerId);
    return new Set(rows.filter((r) => r.n > 0).map((r) => r.ledgerId));
  }

  // the opening balance (an Others entry) that opened a ledger, if any
  private async openingOf(q: Pick<Tx, "select">, ledgerId: string) {
    const [row] = await q
      .select({ id: transactionsTable.id, assignedId: transactionsTable.assignedId, dateTime: transactionsTable.dateTime, amount: ledgerEntriesTable.amount, side: ledgerEntriesTable.transactionType })
      .from(ledgerEntriesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, ledgerEntriesTable.transactionId))
      .where(and(eq(ledgerEntriesTable.ledgerId, ledgerId), isOpeningBalance, eq(transactionsTable.status, "active")));
    return row;
  }

  // a ledger's opening balance as saved, for its details
  async savedOpening(ledgerId: string): Promise<SavedOpeningBalanceModel | null> {
    const row = await this.openingOf(db, ledgerId);
    return row ? { amount: Number(row.amount), side: row.side, date: row.dateTime!, assignedId: row.assignedId } : null;
  }

  // sets, changes or removes a ledger's opening balance, inside the save of the bank account, party or ledger.
  // It becomes an Others entry (sub-type opening_balance, an OT number) dated when it was struck: the first line of the
  // ledger, with Capital on the other side. It can change at any time: the entry is reversed and posted again under the
  // same number, and the change goes into its edit log
  async setOpeningBalance(tx: Tx, ledger: { id: string; name: string }, raw: OpeningBalanceModel | null, actor: ActorModel) {
    const input = raw ? openingBalanceModel.parse(raw) : null;
    const current = await this.openingOf(tx, ledger.id);
    if (!current && !input) return;
    if (current && input && Number(current.amount) === input.amount && current.side === input.side && current.dateTime!.getTime() === input.date.getTime()) return;

    // changing one that's there: reversed, then (unless removed) posted again under the same number
    if (current) {
      await this.engine.erase(tx, current.id);
      // the edit log: the amount and which way, from what to what (a removed one shows as nothing)
      const changes = [
        { field: "total", old: Number(current.amount), new: input ? input.amount : null },
        { field: "side", old: current.side, new: input ? input.side : null },
        { field: "date", old: indiaDay(current.dateTime!), new: input ? indiaDay(input.date) : null },
      ].filter((x) => x.old !== x.new);
      if (changes.length > 0)
        await tx.insert(transactionEditLogsTable).values({ transactionId: current.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      if (!input) {
        await tx
          .update(transactionsTable)
          .set({ status: "cancelled", cancelledAt: new Date(), cancelledById: actor.id, cancelledByName: actor.name.slice(0, 30), cancelReason: "Opening balance removed" })
          .where(eq(transactionsTable.id, current.id));
        return;
      }
      await tx.update(transactionsTable).set({ dateTime: input.date, amount: fromPaise(Math.round(input.amount * 100)) }).where(eq(transactionsTable.id, current.id));
    }

    // a new one gets its Others (OT) number
    const transactionId =
      current?.id ??
      (
        await tx
          .insert(transactionsTable)
          .values({
            type: "other",
            subType: "opening_balance",
            dateTime: input!.date,
            amount: fromPaise(Math.round(input!.amount * 100)),
            assignedId: await this.counter.next(tx, "OT", input!.date),
            remarks: `Opening balance: ${ledger.name}`.slice(0, 100),
            createdById: actor.id,
            createdByName: actor.name.slice(0, 30),
          })
          .returning({ id: transactionsTable.id })
      )[0]!.id;

    const capitalId = await this.ledgerId(tx, "capital");
    await this.engine.post(tx, {
      transactionId,
      dateTime: input!.date,
      lines: [
        { ledgerId: ledger.id, side: input!.side, amount: input!.amount },
        { ledgerId: capitalId, side: input!.side === "debit" ? "credit" : "debit", amount: input!.amount },
      ],
    });
  }

  // a ledger's statement for a date range (all of it when none is given)
  async statement(rawInput: StatementInputModel): Promise<StatementModel> {
    const input = statementInputModel.parse(rawInput);
    const [ledger] = await db.select({ id: ledgersTable.id, name: ledgersTable.name }).from(ledgersTable).where(eq(ledgersTable.id, input.ledgerId));
    if (!ledger) throw notFound();
    const signedAmount = sql<string>`case when ${ledgerEntriesTable.transactionType} = 'debit' then ${ledgerEntriesTable.amount} else -${ledgerEntriesTable.amount} end`;

    // everything before the range, added up
    const [before] = input.from
      ? await db
          .select({ total: sql<string>`coalesce(sum(${signedAmount}), 0)` })
          .from(ledgerEntriesTable)
          .where(and(eq(ledgerEntriesTable.ledgerId, ledger.id), lt(ledgerEntriesTable.dateTime, input.from)))
      : [{ total: "0" }];

    const rows = await db
      // (an opening balance, an Others entry, reads as its own type: Balance b/f)
      .select({ entry: ledgerEntriesTable, type: lineType, assignedId: transactionsTable.assignedId, remarks: transactionsTable.remarks })
      .from(ledgerEntriesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, ledgerEntriesTable.transactionId))
      .where(
        and(
          eq(ledgerEntriesTable.ledgerId, ledger.id),
          input.from ? gte(ledgerEntriesTable.dateTime, input.from) : undefined,
          input.to ? lte(ledgerEntriesTable.dateTime, input.to) : undefined,
        ),
      )
      .orderBy(asc(ledgerEntriesTable.dateTime), asc(ledgerEntriesTable.createdAt), asc(ledgerEntriesTable.id));

    // the other ledgers in these transactions, for each line's other side, with a party's full name (its ledger is
    // named by its short name)
    const transactionIds = [...new Set(rows.map((r) => r.entry.transactionId))];
    const others = transactionIds.length
      ? await db
          .select({ entry: ledgerEntriesTable, name: ledgersTable.name, referenceId: ledgersTable.referenceId, masterId: ledgersTable.ledgerMasterId, head: ledgerGroupsTable.type, partyName: partiesTable.name })
          .from(ledgerEntriesTable)
          .innerJoin(ledgersTable, eq(ledgersTable.id, ledgerEntriesTable.ledgerId))
          .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgersTable.ledgerGroupId))
          .leftJoin(partiesTable, and(eq(ledgersTable.referenceTable, "parties"), eq(partiesTable.id, ledgersTable.referenceId)))
          .where(and(inArray(ledgerEntriesTable.transactionId, transactionIds), ne(ledgerEntriesTable.ledgerId, ledger.id)))
      : [];
    const contrasOf = (e: typeof ledgerEntriesTable.$inferSelect) =>
      others
        // (only its own entry's: the lines saved with it, never another posting of the same transaction, such as an
        // edit's correction)
        .filter(
          (o) =>
            o.entry.transactionId === e.transactionId &&
            o.entry.createdAt.getTime() === e.createdAt.getTime() &&
            o.entry.isReversal === e.isReversal &&
            o.entry.transactionType !== e.transactionType,
        )
        .map((o) => ({ key: o.referenceId === null && !o.masterId ? (LEDGER_KEY.get(`${o.head}|${o.name}`) ?? null) : null, name: o.name, partyName: o.partyName, amount: Number(o.entry.amount) }))
        .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

    // the balance after each line
    let running = toPaise(before!.total);
    const broughtForward = asBalance(running);
    const all = rows.map(({ entry: e, type, assignedId, remarks }) => {
      running += (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount);
      return {
        id: e.id,
        transactionId: e.transactionId,
        type,
        assignedId,
        remarks,
        dateTime: e.dateTime,
        side: e.transactionType,
        amount: Number(e.amount),
        isReversal: e.isReversal,
        editNote: e.editNote,
        recordedOn: indiaDay(e.createdAt),
        contras: contrasOf(e),
        balance: asBalance(running),
      };
    });
    // narrowed down: the lines that match, each keeping the true balance after it, and their totals
    const search = input.search.toLowerCase();
    const narrowing = input.types.length > 0 || input.minAmount !== null || input.maxAmount !== null || search !== "";
    const lines = narrowing
      ? all.filter(
          (l) =>
            (input.types.length === 0 || input.types.includes(l.type)) &&
            (input.minAmount === null || l.amount >= input.minAmount) &&
            (input.maxAmount === null || l.amount <= input.maxAmount) &&
            (search === "" || l.assignedId.toLowerCase().includes(search) || (l.remarks ?? "").toLowerCase().includes(search)),
        )
      : all;
    const total = (side: "debit" | "credit") => Number(fromPaise(lines.filter((l) => l.side === side).reduce((sum, l) => sum + toPaise(l.amount), 0)));
    return {
      ledgerId: ledger.id,
      name: ledger.name,
      broughtForward,
      lines,
      closing: asBalance(running),
      narrowed: narrowing ? { debit: total("debit"), credit: total("credit") } : null,
    };
  }

  // every ledger with its head, sub-group and balance as of today (one, when an id is given)
  private async summaries(id?: string): Promise<LedgerSummaryModel[]> {
    return this.summariesWhere(id ? eq(ledgersTable.id, id) : undefined);
  }

  // the ledgers matching a condition (a party ledger matches on its party's full name too), up to `limit`
  private async summariesWhere(where: SQL | undefined, limit?: number, closestFirst?: SQL): Promise<LedgerSummaryModel[]> {
    const query = db
      .select({ ledger: ledgersTable, head: ledgerGroupsTable.type, masterName: ledgerMastersTable.name })
      .from(ledgersTable)
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgersTable.ledgerGroupId))
      .leftJoin(ledgerMastersTable, eq(ledgerMastersTable.id, ledgersTable.ledgerMasterId))
      .leftJoin(partiesTable, eq(partiesTable.id, ledgersTable.referenceId))
      .where(where)
      .orderBy(...(closestFirst ? [closestFirst] : []), asc(ledgersTable.name));
    const rows = limit ? await query.limit(limit) : await query;
    const balances = await this.balances(rows.map((r) => r.ledger.id));
    return rows.map(({ ledger: l, head, masterName }) => ({
      id: l.id,
      name: l.name,
      head,
      masterKey: masterName ? (MASTER_KEY.get(`${head}|${masterName}`) ?? null) : null,
      key: l.referenceId === null && !masterName ? (LEDGER_KEY.get(`${head}|${l.name}`) ?? null) : null,
      custom: l.referenceId === null && !masterName && !LEDGER_KEY.has(`${head}|${l.name}`),
      referenceId: l.referenceId,
      bankLender: l.referenceTable === "lenders",
      isActive: l.isActive,
      tdsType: tdsTypeOf(l.referenceId === null && !masterName ? (LEDGER_KEY.get(`${head}|${l.name}`) ?? null) : null),
      balance: balances.get(l.id)!,
    }));
  }

  async ledger(input: LedgerIdInputModel): Promise<LedgerModel> {
    const [ledger] = await this.summaries(input.id);
    if (!ledger) throw notFound();
    const [openingBalance, withEntries] = await Promise.all([this.savedOpening(ledger.id), this.withEntries([ledger.id])]);
    return { ...ledger, openingBalance, hasEntries: withEntries.has(ledger.id) };
  }

  // the ledgers a journal entry (Others) can use: our own heads only, active ones (see fitsJournal), by name; a
  // party's marked when it's a transporter, so Entity type Transporter lists only them (and Party the rest)
  async journalLedgers(): Promise<JournalLedgerModel[]> {
    const [ledgers, transporters] = await Promise.all([
      this.summaries(),
      db.select({ id: partiesTable.id }).from(partiesTable).where(sql`'transporter' = any(${partiesTable.types})`),
    ]);
    const isTransporter = new Set(transporters.map((p) => p.id));
    const fit = ledgers.filter((l) => l.isActive && fitsJournal(l));
    // each with the party behind it (its balance kept as the summary has it)
    const parties = new Map((await this.withParties(fit)).map((l) => [l.id, l.party]));
    // each party's open dues with us (sales and loans we gave), oldest first, from active entries only: the day (India)
    // and what's left of each (a bad debt writes them off in that order)
    const owed = await db.execute<{ party_id: string; day: string; left: string }>(sql`
      select * from (
        select d.party_id, to_char(t.date_time at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, t.date_time, d.amount - coalesce((
          select sum(ds.amount) from due_settlements ds join transactions st on st.id = ds.transaction_id and st.status = 'active' where ds.due_id = d.id
        ), 0) as left
        from dues d join transactions t on t.id = d.transaction_id and t.status = 'active'
        where d.kind in ('debtor', 'loan_given') and d.party_id is not null
      ) o where o.left > 0
      order by o.date_time`);
    const owedBy = new Map<string, { day: string; left: number }[]>();
    for (const r of owed.rows) owedBy.set(r.party_id, [...(owedBy.get(r.party_id) ?? []), { day: r.day, left: Number(r.left) }]);
    return fit.map((l) => ({
      ...l,
      party: parties.get(l.id) ?? null,
      transporter: l.referenceId !== null && isTransporter.has(l.referenceId),
      owedDues: l.referenceId !== null && !l.bankLender ? (owedBy.get(l.referenceId) ?? []) : [],
    }));
  }

  // the ledgers of a sub-group page: GST payable and GST, the built-in GST ledgers in their own order; the rest, a
  // sub-group's ledgers
  private async groupMembers(master: GroupLedgersInputModel["master"]) {
    const all = await this.summaries();
    const gstKeys = master === "gstPayable" ? GST_PAYABLE_KEYS : master === "gstInput" ? GST_INPUT_KEYS : null;
    return gstKeys ? gstKeys.flatMap((key) => all.filter((l) => l.key === key)) : all.filter((l) => l.masterKey === master);
  }

  // one sub-group's ledgers (bank loans, rent payable, employees), with a party's full name (its ledger is named by
  // its short name), phone and town (its default address's)
  async groupLedgers(rawInput: GroupLedgersInputModel): Promise<GroupLedgerModel[]> {
    const input = groupLedgersInputModel.parse(rawInput);
    const ledgers = await this.groupMembers(input.master);
    const partyIds = ledgers.map((l) => l.referenceId).filter((id): id is string => id !== null);
    const parties = partyIds.length
      ? await db
          .select({ id: partiesTable.id, name: partiesTable.name, phone: partiesTable.phone, city: partyAddressesTable.city })
          .from(partiesTable)
          .leftJoin(partyAddressesTable, and(eq(partyAddressesTable.partyId, partiesTable.id), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)))
          .where(inArray(partiesTable.id, partyIds))
      : [];
    const partyOf = new Map(parties.map((p) => [p.id, p]));
    // bank loans: each bank or NBFC's name and branch
    const lenders =
      input.master === "lenders" && partyIds.length
        ? await db.select({ id: lendersTable.id, name: lendersTable.name, branch: lendersTable.branch }).from(lendersTable).where(inArray(lendersTable.id, partyIds))
        : [];
    const lenderOf = new Map(lenders.map(({ id, ...l }) => [id, l]));
    return ledgers.map((l) => {
      const p = l.referenceId ? partyOf.get(l.referenceId) : undefined;
      const lender = l.referenceId ? (lenderOf.get(l.referenceId) ?? null) : null;
      return { ...l, fullName: p?.name ?? null, phone: p?.phone ?? null, city: p?.city ?? null, lender };
    });
  }

  // a sub-group page's balance at the end of each month from 1 April (the financial year's start) to this month (as of
  // today, last): every ledger in it, inactive ones too
  async groupMonths(rawInput: GroupLedgersInputModel): Promise<GroupTrendModel> {
    const input = groupLedgersInputModel.parse(rawInput);
    const ids = (await this.groupMembers(input.master)).map((l) => l.id);
    const ledgers = ids.length
      ? await db.select({ id: ledgersTable.id, balance: ledgersTable.balance, balanceType: ledgersTable.balanceType }).from(ledgersTable).where(inArray(ledgersTable.id, ids))
      : [];
    return this.trendOf(ledgers, monthCloses(monthsSinceApril()));
  }

  // the Trial balance as of today: every ledger whose balance isn't zero, by head (Asset, Liability, Income, Expense,
  // Profit, Loss) then name, each on its balance's side; both sides' totals, to the paisa
  async trialBalance(): Promise<TrialBalanceModel> {
    const order = Object.keys(GROUPS);
    const [ledgers, parties] = await Promise.all([
      this.summaries(),
      db
        .select({ ledgerId: ledgersTable.id, name: partiesTable.name })
        .from(ledgersTable)
        .innerJoin(partiesTable, and(eq(ledgersTable.referenceTable, "parties"), eq(partiesTable.id, ledgersTable.referenceId))),
    ]);
    const partyName = new Map(parties.map((p) => [p.ledgerId, p.name]));
    const rows = ledgers
      .filter((l) => l.balance.today.amount !== 0)
      .map((l) => ({ ...l, partyName: partyName.get(l.id) ?? null }))
      .sort((a, b) => order.indexOf(a.head) - order.indexOf(b.head) || a.name.localeCompare(b.name));
    const total = (side: "debit" | "credit") =>
      rows.filter((l) => l.balance.today.side === side).reduce((sum, l) => sum + toPaise(l.balance.today.amount), 0) / 100;
    return { rows, debit: total("debit"), credit: total("credit") };
  }

  // the six heads with their totals as of today
  async overview(): Promise<OverviewModel> {
    const ledgers = await this.summaries();
    const signed = (l: LedgerSummaryModel) => (l.balance.today.side === "debit" ? 1 : -1) * toPaise(l.balance.today.amount);

    const heads = (Object.keys(GROUPS) as GroupType[]).map((head) => {
      const mine = ledgers.filter((l) => l.head === head);
      // the sub-groups in the order the structure lists them
      const masters = (Object.entries(MASTERS) as [MasterKey, (typeof MASTERS)[MasterKey]][])
        .filter(([, m]) => m.group === head)
        .map(([key, m]) => {
          const inside = mine.filter((l) => l.masterKey === key);
          return { key: key as string, name: m.name as string, total: asBalance(inside.reduce((sum, l) => sum + signed(l), 0)), ledgers: inside.length };
        });
      // the GST owed, shown as one group under Liability after the sub-groups
      const gst = mine.filter((l) => l.key !== null && GST_PAYABLE_KEYS.includes(l.key));
      if (gst.length > 0) masters.push({ key: "gstPayable", name: "GST payable", total: asBalance(gst.reduce((sum, l) => sum + signed(l), 0)), ledgers: gst.length });
      // the input GST, shown as one group under Asset after the sub-groups
      const gstIn = mine.filter((l) => l.key !== null && GST_INPUT_KEYS.includes(l.key));
      if (gstIn.length > 0) masters.push({ key: "gstInput", name: "GST", total: asBalance(gstIn.reduce((sum, l) => sum + signed(l), 0)), ledgers: gstIn.length });
      return {
        head,
        total: asBalance(mine.reduce((sum, l) => sum + signed(l), 0)),
        masters,
        // its own ledgers, then any kept under another head that it lists too (Trading under Expense), not in its total
        ledgers: [
          ...mine.filter((l) => l.masterKey === null && !(l.key !== null && [...GST_PAYABLE_KEYS, ...GST_INPUT_KEYS].includes(l.key))),
          ...ledgers.filter((l) => l.head !== head && l.key !== null && (LEDGERS[l.key as LedgerKey] as { alsoIn?: GroupType }).alsoIn === head),
        ],
      };
    });

    // the result: income and profit ledgers are credits, expense and loss ledgers debits; what's left over is the
    // profit, a shortfall the loss. Profit and Loss show it as their total, with their own ledgers listed under it
    const net = -heads
      .filter((h) => h.head === "income" || h.head === "expense" || h.head === "profit" || h.head === "loss")
      .reduce((sum, h) => sum + (h.total.side === "debit" ? 1 : -1) * toPaise(h.total.amount), 0);
    return {
      heads: heads.map((h) =>
        h.head === "profit" ? { ...h, total: asBalance(-Math.max(net, 0)) } : h.head === "loss" ? { ...h, total: asBalance(Math.max(-net, 0)) } : h,
      ),
    };
  }

  // a ledger name can't repeat within its head (built-in ones included)
  private async assertNameFree(tx: Tx, ledgerGroupId: string, name: string, exceptId?: string) {
    const [clash] = await tx
      .select({ id: ledgersTable.id })
      .from(ledgersTable)
      .where(
        and(
          eq(ledgersTable.ledgerGroupId, ledgerGroupId),
          isNull(ledgersTable.referenceId),
          eq(sql`lower(${ledgersTable.name})`, name.toLowerCase()),
          exceptId ? ne(ledgersTable.id, exceptId) : undefined,
        ),
      );
    if (clash) throw new TRPCError({ code: "CONFLICT", message: "A ledger with this name already exists under this head." });
  }

  // a ledger the admin adds under a head (a loan, other income, an expense head), opened with its opening balance
  // in the same save
  async createLedger(rawInput: CreateLedgerInputModel): Promise<LedgerModel> {
    const input = createLedgerInputModel.parse(rawInput);
    const id = await db.transaction((tx) => this.createLedgerIn(tx, input));
    return this.ledger({ id });
  }

  // the same, inside another save (a receipt or payment that adds the ledger it uses), so a failed save never
  // leaves an empty ledger behind
  async createLedgerIn(tx: Tx, rawInput: CreateLedgerInputModel) {
    const input = createLedgerInputModel.parse(rawInput);
    const [group] = await tx.select({ id: ledgerGroupsTable.id }).from(ledgerGroupsTable).where(eq(ledgerGroupsTable.type, input.head));
    if (!group) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The accounting structure is missing." });
    await this.assertNameFree(tx, group.id, input.name);
    const [ledger] = await tx
      .insert(ledgersTable)
      .values({ name: input.name, ledgerGroupId: group.id, balance: "0.00" })
      .returning({ id: ledgersTable.id });
    return ledger!.id;
  }

  // a new name for a ledger the admin added (built-in ledgers keep theirs); an expense head's TDS, built-in ones too
  // inside a save: a ledger the admin named, renamed with it (Others: Edit on a side of an entry being edited, saved
  // only with the edit). Built-in, party and lender ledgers keep their names
  async renameLedgerIn(tx: Tx, id: string, name: string) {
    const [row] = await tx.select().from(ledgersTable).where(eq(ledgersTable.id, id)).for("update");
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Ledger not found." });
    if (row.name === name) return;
    const place = await this.placeIn(tx, id);
    if (row.referenceId !== null || place.key !== null || place.masterKey !== null) throw new TRPCError({ code: "BAD_REQUEST", message: "A built-in ledger keeps its name." });
    await this.assertNameFree(tx, row.ledgerGroupId, name, id);
    await tx.update(ledgersTable).set({ name }).where(eq(ledgersTable.id, id));
  }

  async updateLedger(rawInput: UpdateLedgerInputModel, actor: ActorModel): Promise<LedgerModel> {
    const input = updateLedgerInputModel.parse(rawInput);
    const current = await this.ledger({ id: input.id });
    if (!current.custom && input.name !== current.name) throw new TRPCError({ code: "BAD_REQUEST", message: "A built-in ledger keeps its name." });
    if (input.openingBalance !== undefined && !current.custom) throw new TRPCError({ code: "BAD_REQUEST", message: "Only a ledger you added takes a balance here." });
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ ledgerGroupId: ledgersTable.ledgerGroupId }).from(ledgersTable).where(eq(ledgersTable.id, input.id)).for("update");
      if (input.name !== current.name) {
        await this.assertNameFree(tx, row!.ledgerGroupId, input.name, input.id);
        await tx.update(ledgersTable).set({ name: input.name }).where(eq(ledgersTable.id, input.id));
      }
      // the Balance: the opening balance on 1 April, changed (or taken off) and logged
      if (input.openingBalance !== undefined)
        await this.setOpeningBalance(tx, { id: input.id, name: input.name }, input.openingBalance && { ...input.openingBalance, date: fyStart() }, actor);
    });
    return this.ledger({ id: input.id });
  }

  // the ledgers a receipt can come from or a payment go to, with their balances as of today
  async pickable(rawInput: PickLedgersInputModel): Promise<PickedLedgerModel[]> {
    const input = pickLedgersInputModel.parse(rawInput);
    // what money can come from or go to: not cash or a bank, not profit or loss; a payment never to an employee
    // or drawings (salary and drawings have their own screens), but a loan can be given to anyone, an employee too
    const allowed = (l: LedgerSummaryModel) =>
      l.isActive &&
      l.key !== "cash" &&
      l.masterKey !== "bank" &&
      l.head !== "profit" &&
      l.head !== "loss" &&
      (input.purpose === "receipt" ||
        input.payee === "employee" ||
        (input.paymentKind === "loanGiven" && l.masterKey === "employees") ||
        (l.masterKey !== "employees" && l.key !== "drawings")) &&
      // a sale's buyer: any party in BUYER_MASTERS, whatever the receipt kind says
      (input.payee === "buyer"
        ? BUYER_MASTERS.includes(l.masterKey ?? "")
        : (input.receiptKind === null || fitsReceiptKind(input.receiptKind, l)) &&
      // an expense's payee (professional, advocate, labour, a broker…) is anyone in Others or Agents, whatever the
      // payment's kind
      (input.payee === "employee"
        ? l.masterKey === "employees"
        : input.payee === "other"
        ? l.masterKey === "parties" || l.masterKey === "agents"
        : input.paymentKind === null || fitsPaymentKind(input.paymentKind, l)));
    const kindWhere = input.payee === "buyer"
      ? inArray(ledgerMastersTable.name, BUYER_MASTERS.map((k) => MASTERS[k as MasterKey].name))
      : input.payee === "employee"
      ? eq(ledgerMastersTable.name, MASTERS.employees.name)
      : input.payee === "other"
      ? inArray(ledgerMastersTable.name, [MASTERS.parties.name, MASTERS.agents.name])
      : input.receiptKind
        ? this.receiptKindWhere(input.receiptKind)
        : input.paymentKind
          ? this.paymentKindWhere(input.paymentKind)
          : undefined;

    // one party asked for: its own ledger, when it fits the kind
    if (input.partyId) {
      const own = await this.summariesWhere(and(eq(ledgersTable.isActive, true), eq(ledgersTable.referenceId, input.partyId), kindWhere));
      return this.withParties(own.filter(allowed));
    }

    // nothing typed: the ledgers used last for this purpose, newest first
    if (input.search === "") {
      const used =
        input.purpose === "receipt"
          ? db.select({ id: receiptsTable.receivedFromLedgerId, at: transactionsTable.dateTime }).from(receiptsTable).innerJoin(transactionsTable, eq(transactionsTable.id, receiptsTable.transactionId))
          : db.select({ id: paymentsTable.paidToLedgerId, at: transactionsTable.dateTime }).from(paymentsTable).innerJoin(transactionsTable, eq(transactionsTable.id, paymentsTable.transactionId));
      // (landlords have no "used last": a rent payment is paid to the Rent ledger)
      const recent = await used.orderBy(desc(transactionsTable.dateTime)).limit(50);
      const ids = [...new Set(recent.map((r) => r.id))];
      const found = new Map((ids.length ? await this.summariesWhere(inArray(ledgersTable.id, ids)) : []).map((l) => [l.id, l]));
      const picks = ids.map((id) => found.get(id)).filter((l): l is LedgerSummaryModel => !!l && allowed(l)).slice(0, RECENT_PICKS);
      // one kind picked: topped up with that kind's ledgers, so Capital or Scrap sale shows without typing
      if (kindWhere && picks.length < RECENT_PICKS) {
        const more = await this.summariesWhere(and(eq(ledgersTable.isActive, true), kindWhere), RECENT_PICKS + 10);
        for (const l of more) if (picks.length < RECENT_PICKS && allowed(l) && !picks.some((p) => p.id === l.id)) picks.push(l);
      }
      return this.withParties(picks);
    }

    // typed: the ledger's name, its party's full name or phone holds it, or the party's name is spelt close to it
    // (trigrams: "ramaswamy" finds "sri ramswamy traders"); the closest come first
    const typed = input.search.toLowerCase();
    const like = `%${typed.replace(/[%_\\]/g, "\\$&")}%`;
    const closeness = sql`greatest(word_similarity(${typed}, lower(coalesce(${partiesTable.name}, ''))), word_similarity(${typed}, lower(${ledgersTable.name})))`;
    const matches = await this.summariesWhere(
      and(
        eq(ledgersTable.isActive, true),
        sql`(lower(${ledgersTable.name}) like ${like} or lower(coalesce(${partiesTable.name}, '')) like ${like} or coalesce(${partiesTable.phone}, '') like ${like} or (length(${typed}) >= 3 and ${closeness} >= ${FUZZY_FLOOR}))`,
        kindWhere,
      ),
      PICK_LIMIT + 10,
      sql`${closeness} desc`,
    );
    return this.withParties(matches.filter(allowed).slice(0, PICK_LIMIT));
  }

  // one ledger as the picker shows it (its balance today and the party behind it), for a form opened on a saved pick
  async pickedById(id: string): Promise<PickedLedgerModel | null> {
    const [l] = await this.withParties(await this.summariesWhere(eq(ledgersTable.id, id)));
    return l ?? null;
  }

  // each ledger with the party behind it (its default address's town), for the picker to show who it is
  private async withParties(ledgers: LedgerSummaryModel[]): Promise<PickedLedgerModel[]> {
    const ids = ledgers.map((l) => l.referenceId).filter((id): id is string => id !== null);
    const rows = ids.length
      ? await db
          .select({ id: partiesTable.id, name: partiesTable.name, shortName: partiesTable.shortName, phone: partiesTable.phone, types: partiesTable.types, pan: partiesTable.pan, city: partyAddressesTable.city })
          .from(partiesTable)
          .leftJoin(partyAddressesTable, and(eq(partyAddressesTable.partyId, partiesTable.id), eq(partyAddressesTable.isActive, true), eq(partyAddressesTable.isDefault, true)))
          .where(inArray(partiesTable.id, ids))
      : [];
    const upis = ids.length
      ? await db.select({ partyId: partyUpiIdsTable.partyId, upiId: partyUpiIdsTable.upiId }).from(partyUpiIdsTable).where(inArray(partyUpiIdsTable.partyId, ids)).orderBy(asc(partyUpiIdsTable.createdAt))
      : [];
    const byId = new Map(rows.map(({ id, pan, ...p }) => [id, { ...p, hasPan: !!pan, types: rolesOf(p.types), upiIds: upis.filter((u) => u.partyId === id).map((u) => u.upiId) }]));
    return ledgers.map((l) => ({ ...l, party: (l.referenceId && byId.get(l.referenceId)) || null }));
  }

  // the ledgers of one receipt kind, in SQL, so a search only fetches those (fitsReceiptKind has the final say)
  private receiptKindWhere(kind: ReceiptKind): SQL | undefined {
    const inMaster = (...keys: MasterKey[]) => inArray(ledgerMastersTable.name, keys.map((k) => MASTERS[k].name));
    const own = and(
      isNull(ledgersTable.ledgerMasterId),
      isNull(ledgersTable.referenceId),
      notInArray(ledgersTable.name, OWN_SCREEN_LEDGERS.map((k) => LEDGERS[k as LedgerKey].name)),
    );
    switch (kind) {
      // someone buying from us: anyone a sale can be made to (BUYER_MASTERS)
      case "customer":
        return inMaster(...(BUYER_MASTERS as MasterKey[]));
      // a loan, from any individual: customers, suppliers, employees and other parties
      case "loanTaken":
      case "loanReturned":
      case "interestReceived":
        return inMaster("debtors", "creditors", "parties", "lenders", "agents", "employees");
      case "capital":
        return and(own, eq(ledgersTable.name, LEDGERS.capital.name));
      // (never Trading, which goods drawn post to on their own screen, nor Interest received, a receipt kind of its own)
      case "otherIncome":
        return and(own, eq(ledgerGroupsTable.type, "income"), notInArray(ledgersTable.name, [LEDGERS.trading.name, LEDGERS.interestReceived.name]));
    }
  }

  // the ledgers of one payment kind, in SQL (fitsPaymentKind has the final say)
  private paymentKindWhere(kind: PaymentKind): SQL | undefined {
    const inMaster = (...keys: MasterKey[]) => inArray(ledgerMastersTable.name, keys.map((k) => MASTERS[k].name));
    switch (kind) {
      // someone we buy from: any party but an employee, a landlord or a lender (SELLER_MASTERS)
      case "supplier":
        return inMaster(...(SELLER_MASTERS as MasterKey[]));
      // a loan, to any individual: customers, suppliers, employees and other parties
      case "loanRepaid":
      case "interestPaid":
      case "loanGiven":
        return inMaster("debtors", "creditors", "parties", "lenders", "agents", "employees");
      case "taxPaid":
        return and(
          isNull(ledgersTable.ledgerMasterId),
          isNull(ledgersTable.referenceId),
          inArray(ledgersTable.name, TAX_LEDGERS.map((k) => LEDGERS[k as LedgerKey].name)),
        );
      case "expense":
        return and(
          isNull(ledgersTable.ledgerMasterId),
          isNull(ledgersTable.referenceId),
          eq(ledgerGroupsTable.type, "expense"),
          notInArray(ledgersTable.name, OWN_SCREEN_LEDGERS.map((k) => LEDGERS[k as LedgerKey].name)),
        );
    }
  }

  // where a ledger sits (its head, sub-group and built-in key), read inside a save
  async placeIn(tx: Tx, ledgerId: string) {
    const [row] = await tx
      .select({ name: ledgersTable.name, head: ledgerGroupsTable.type, masterName: ledgerMastersTable.name, referenceId: ledgersTable.referenceId, referenceTable: ledgersTable.referenceTable })
      .from(ledgersTable)
      .innerJoin(ledgerGroupsTable, eq(ledgerGroupsTable.id, ledgersTable.ledgerGroupId))
      .leftJoin(ledgerMastersTable, eq(ledgerMastersTable.id, ledgersTable.ledgerMasterId))
      .where(eq(ledgersTable.id, ledgerId));
    if (!row) throw notFound();
    const key = row.referenceId === null && !row.masterName ? (LEDGER_KEY.get(`${row.head}|${row.name}`) ?? null) : null;
    return {
      head: row.head,
      masterKey: row.masterName ? (MASTER_KEY.get(`${row.head}|${row.masterName}`) ?? null) : null,
      key,
      referenceId: row.referenceId,
      bankLender: row.referenceTable === "lenders",
      tdsType: tdsTypeOf(key),
    };
  }

  // a ledger the admin added is made inactive only at a zero balance (post-dated entries included); built-in
  // ones always stay
  async setLedgerActive(rawInput: SetLedgerActiveInputModel): Promise<LedgerModel> {
    const input = setLedgerActiveInputModel.parse(rawInput);
    const current = await this.ledger({ id: input.id });
    if (!current.custom) throw new TRPCError({ code: "BAD_REQUEST", message: "Only ledgers you added can be made inactive here." });
    await db.transaction(async (tx) => {
      const [row] = await tx.select({ balance: ledgersTable.balance }).from(ledgersTable).where(eq(ledgersTable.id, input.id)).for("update");
      if (!input.isActive && Number(row!.balance) !== 0) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This ledger still has a balance. Bring it to zero first." });
      }
      await tx.update(ledgersTable).set({ isActive: input.isActive }).where(eq(ledgersTable.id, input.id));
    });
    return this.ledger({ id: input.id });
  }

  // whether a ledger can be deleted, and if not why: the delete is tried and always rolled back, so every record that
  // still points to it (or to its party, bank account or lender) is caught the same way the real delete would be
  async ledgerDeletable(id: string, actor: ActorModel): Promise<LedgerDeletableModel> {
    try {
      await db.transaction(async (tx) => {
        await this.removeLedger(tx, id, actor);
        throw new DryRun();
      });
    } catch (err) {
      if (err instanceof DryRun) return { ok: true, reason: null };
      if (err instanceof Refused) return { ok: false, reason: err.reason };
      throw err;
    }
    return { ok: true, reason: null };
  }

  // deletes a ledger with no transactions (its opening balance is removed with it), and the party, bank account or
  // lender it belongs to; refused (PRECONDITION_FAILED, the reason as its message) when anything still uses them
  async deleteLedger(id: string, actor: ActorModel): Promise<void> {
    try {
      await db.transaction((tx) => this.removeLedger(tx, id, actor));
    } catch (err) {
      if (err instanceof Refused) throw new TRPCError({ code: "PRECONDITION_FAILED", message: err.reason });
      throw err;
    }
  }

  // the delete itself, inside a transaction: refuses a built-in ledger or one with transactions, removes the opening
  // balance (Capital takes it back, the OB stays cancelled in History), then the ledger and what it belongs to
  private async removeLedger(tx: Tx, id: string, actor: ActorModel) {
    const [ledger] = await tx.select().from(ledgersTable).where(eq(ledgersTable.id, id)).for("update");
    if (!ledger) throw notFound();
    // the admin's own ledgers (no master, no record behind it, not built in) and those of a party, bank account or lender
    const builtIn = LEDGER_KEY.get(`${await this.headOf(tx, ledger.ledgerGroupId)}|${ledger.name}`) !== undefined;
    const owner = ledger.referenceTable;
    if (owner === null ? builtIn || ledger.ledgerMasterId !== null : !["parties", "bank_details", "lenders"].includes(owner))
      throw new Refused("builtIn");
    if ((await this.withEntries([id])).size > 0) throw new Refused("entries");
    // every row the delete removes, by table: the ledger, then its party (and the party's addresses, UPI IDs, paid
    // before, employee record), bank account (and its UPI IDs) or lender
    const ref = ledger.referenceId;
    const idsOf = async (table: string, column: string) =>
      ref ? ((await tx.execute(sql`select id from ${sql.identifier(table)} where ${sql.identifier(column)} = ${ref}`)).rows as { id: string }[]).map((r) => r.id) : [];
    const removed: { table: string; ids: string[] }[] = [{ table: "ledgers", ids: [id] }];
    if (owner === "parties" && ref)
      removed.push(
        { table: "parties", ids: [ref] },
        { table: "party_addresses", ids: await idsOf("party_addresses", "party_id") },
        { table: "party_upi_ids", ids: await idsOf("party_upi_ids", "party_id") },
        { table: "party_paid_before", ids: await idsOf("party_paid_before", "party_id") },
        { table: "employees", ids: await idsOf("employees", "party_id") },
      );
    if (owner === "bank_details" && ref)
      removed.push({ table: "bank_details", ids: [ref] }, { table: "bank_upi_ids", ids: await idsOf("bank_upi_ids", "bank_details_id") });
    if (owner === "lenders" && ref) removed.push({ table: "lenders", ids: [ref] });
    // a link that wouldn't refuse the delete (one that blanks itself or goes along: a godown's landlord, a sale's
    // party or bill-to address) is checked here, read from the database itself so a new one is never missed; a link
    // that refuses is caught by the delete below
    await this.refuseSoftLinks(tx, removed);
    // an employee who logs in: deleting them would leave the login behind
    if (owner === "parties" && ref) {
      const [login] = (await tx.execute(sql`select 1 from employees where party_id = ${ref} and user_id is not null limit 1`)).rows;
      if (login) throw new Refused("login");
    }

    try {
      // a savepoint, so a record still pointing to them is read as a refusal and nothing is left half done
      await tx.transaction(async (sp) => {
        await this.setOpeningBalance(sp, { id, name: ledger.name }, null, actor);
        await sp.delete(ledgersTable).where(eq(ledgersTable.id, id));
        if (owner === "parties" && ref) {
          await sp.delete(partyAddressesTable).where(eq(partyAddressesTable.partyId, ref));
          await sp.delete(partyUpiIdsTable).where(eq(partyUpiIdsTable.partyId, ref));
          await sp.delete(partyPaidBeforeTable).where(eq(partyPaidBeforeTable.partyId, ref));
          await sp.delete(employeesTable).where(eq(employeesTable.partyId, ref));
          await sp.delete(partiesTable).where(eq(partiesTable.id, ref));
        } else if (owner === "bank_details" && ref) {
          await sp.delete(bankUpiIdsTable).where(eq(bankUpiIdsTable.bankDetailsId, ref));
          await sp.delete(bankDetailsTable).where(eq(bankDetailsTable.id, ref));
        } else if (owner === "lenders" && ref) {
          await sp.delete(lendersTable).where(eq(lendersTable.id, ref));
        }
      });
    } catch (err) {
      const table = referrer(err);
      if (table === null) throw err;
      throw new Refused(reasonOf(table));
    }
  }

  // refuses when a row still points to any row about to be removed through a foreign key that wouldn't stop the delete
  // (SET NULL, CASCADE, SET DEFAULT): the godown rented from a landlord, the sale or purchase of a party paid in cash
  private async refuseSoftLinks(tx: Tx, removed: { table: string; ids: string[] }[]) {
    const targets = removed.filter((r) => r.ids.length > 0);
    if (targets.length === 0) return;
    const links = (
      await tx.execute(sql`
        select kcu.table_name as from_table, kcu.column_name as from_column, ccu.table_name as to_table
        from information_schema.referential_constraints rc
        join information_schema.key_column_usage kcu on kcu.constraint_name = rc.constraint_name and kcu.constraint_schema = rc.constraint_schema
        join information_schema.constraint_column_usage ccu on ccu.constraint_name = rc.constraint_name and ccu.constraint_schema = rc.constraint_schema
        where rc.constraint_schema = 'public' and rc.delete_rule <> 'RESTRICT' and rc.delete_rule <> 'NO ACTION'
          and ccu.table_name in (${sql.join(targets.map((t) => sql`${t.table}`), sql`, `)})`)
    ).rows as { from_table: string; from_column: string; to_table: string }[];
    for (const link of links) {
      // a link between rows that are all being removed (none today) doesn't count
      if (targets.some((t) => t.table === link.from_table)) continue;
      const ids = targets.find((t) => t.table === link.to_table)!.ids;
      const used = await tx.execute(
        sql`select 1 from ${sql.identifier(link.from_table)} where ${sql.identifier(link.from_column)} in (${sql.join(ids.map((x) => sql`${x}`), sql`, `)}) limit 1`,
      );
      if (used.rows.length > 0) throw new Refused(reasonOf(link.from_table));
    }
  }

  // the head (asset, liability ...) a ledger group is
  private async headOf(tx: Tx, ledgerGroupId: string) {
    const [g] = await tx.select({ type: ledgerGroupsTable.type }).from(ledgerGroupsTable).where(eq(ledgerGroupsTable.id, ledgerGroupId));
    return g?.type ?? null;
  }

  // a ledger's id from the record it belongs to (a bank account, party or employee)
  async ledgerOf(tx: Tx, referenceTable: string, referenceId: string) {
    const [row] = await tx
      .select({ id: ledgersTable.id, name: ledgersTable.name, balance: ledgersTable.balance })
      .from(ledgersTable)
      .where(and(eq(ledgersTable.referenceTable, referenceTable), eq(ledgersTable.referenceId, referenceId)));
    if (!row) throw notFound();
    return row;
  }
}
