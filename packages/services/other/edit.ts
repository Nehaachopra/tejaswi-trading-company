import { TRPCError } from "@trpc/server";
import { and, asc, db, eq, inArray, ne, sql } from "@repo/database";
import {
  duesTable,
  dueSettlementsTable,
  ledgerEntriesTable,
  ledgersTable,
  lendersTable,
  othersTable,
  partiesTable,
  paymentsTable,
  receiptsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import type { ActorModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import DueService from "../due";
import type { Tx } from "../stock/engine";
import OtherService from ".";
import { type EditOtherInputModel, editOtherInputModel, type OtherForEditModel, type SideForEditModel } from "./edit-model";
import type { OtherIdInputModel } from "./model";

// a moment's day and month, in India
const indiaDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
const indiaMonth = (at: Date) => indiaDay(at).slice(0, 7);
const rupeesOf = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

type Due = typeof duesTable.$inferSelect;
type Side = "debit" | "credit";

// a due's terms as the form and the edit log take them
const termsOf = (d: Due) => ({
  loanAccountNumber: d.loanAccountNumber,
  repayment: d.repayment,
  interestRate: d.interestRate === null ? null : Number(d.interestRate),
  frequency: d.frequency,
  dueOn: d.dueOn,
  emiAmount: d.emiAmount === null ? null : Number(d.emiAmount),
  emiCount: d.emiCount,
});

// Editing an Others entry (the admin's): a journal entry, an old due or a bad debt, in the Others form again over the
// saved one. Its ledger effect is reversed (on its own day), what it settled and the loans it made taken away, and the
// form's own save writes it again under its own number, on its own month's day. A side whose loan or due is partly paid
// back (and an old due's party, a bad debt's party) stays as saved, its due kept and rewritten in place. Each edit is
// kept in the edit log
export default class OtherEditService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly others = new OtherService(),
    private readonly dues = new DueService(),
    private readonly engine = new LedgerEngine(),
  ) {}

  // the transaction, what kind of entry it is, and its two ledgers (a journal's from its row, the others' from its lines)
  private async load(q: Tx, transactionId: string, lock: boolean) {
    const base = q.select().from(transactionsTable).where(eq(transactionsTable.id, transactionId));
    const [t] = lock ? await base.for("update") : await base;
    if (!t || t.type !== "other") throw new TRPCError({ code: "NOT_FOUND", message: "Entry not found." });
    const kind = t.subType === "old_due" ? ("oldDue" as const) : t.subType === "bad_debt" ? ("badDebt" as const) : ("journal" as const);
    const [row] = await q.select().from(othersTable).where(eq(othersTable.transactionId, t.id));
    // (what each ledger moves now, debit as plus: an edited one's reversals netted out)
    const entries = await q.select().from(ledgerEntriesTable).where(eq(ledgerEntriesTable.transactionId, t.id)).orderBy(asc(ledgerEntriesTable.createdAt));
    const net = new Map<string, number>();
    for (const e of entries) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.transactionType === "debit" ? 1 : -1) * toPaise(e.amount));
    const debitId = row?.debitLedgerId ?? [...net].find(([, p]) => p > 0)?.[0];
    const creditId = row?.creditLedgerId ?? [...net].find(([, p]) => p < 0)?.[0];
    if (!debitId || !creditId) throw new TRPCError({ code: "NOT_FOUND", message: "Entry not found." });
    const ledgers = await q.select().from(ledgersTable).where(inArray(ledgersTable.id, [debitId, creditId]));
    const ledger = (id: string) => ledgers.find((l) => l.id === id)!;
    return { t, kind, row: row ?? null, debit: ledger(debitId), credit: ledger(creditId) };
  }

  // a due as it stands, less its own settlement by `besides`: what's left on it (paise)
  private async leftWithout(q: Tx, dueId: string, besides: string) {
    const [r] = await q
      .select({ amount: duesTable.amount, settled: sql<string>`coalesce(sum(${dueSettlementsTable.amount}) filter (where ${transactionsTable.status} = 'active' and ${dueSettlementsTable.transactionId} <> ${besides}), 0)` })
      .from(duesTable)
      .leftJoin(dueSettlementsTable, eq(dueSettlementsTable.dueId, duesTable.id))
      .leftJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
      .where(eq(duesTable.id, dueId))
      .groupBy(duesTable.id);
    return r ? toPaise(r.amount) - toPaise(r.settled) : 0;
  }

  // a due this entry made: what's come back on it from other transactions still standing (paise), and whether anything
  // else names it at all (a repayment, even a cancelled one, or interest paid on it): then it's kept as it is
  private async usedOf(q: Tx, due: Due) {
    const others = await q
      .select({ amount: dueSettlementsTable.amount, status: transactionsTable.status })
      .from(dueSettlementsTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
      .where(and(eq(dueSettlementsTable.dueId, due.id), ne(dueSettlementsTable.transactionId, due.transactionId)));
    const [interestOut] = await q.select({ id: paymentsTable.id }).from(paymentsTable).where(eq(paymentsTable.interestOnDueId, due.id)).limit(1);
    const [interestIn] = await q.select({ id: receiptsTable.id }).from(receiptsTable).where(eq(receiptsTable.interestOnDueId, due.id)).limit(1);
    const paidBack = others.filter((o) => o.status === "active").reduce((sum, o) => sum + toPaise(o.amount), 0);
    return { paidBack, used: others.length > 0 || !!interestOut || !!interestIn };
  }

  // what each side is: the loan or due it made, the one it settled, how it was picked and whether it's fixed
  private async sidesOf(q: Tx, loaded: Awaited<ReturnType<OtherEditService["load"]>>) {
    const { t, kind } = loaded;
    const made = await q.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
    const settled = await q
      .select({ due: duesTable })
      .from(dueSettlementsTable)
      .innerJoin(duesTable, eq(duesTable.id, dueSettlementsTable.dueId))
      .where(eq(dueSettlementsTable.transactionId, t.id));
    // the plain ledgers this entry made with + Add new ledger
    const madeLedgers = (await q.select({ ledgerId: ledgersTable.id }).from(ledgersTable).where(eq(ledgersTable.madeByTransactionId, t.id))).map((m) => m.ledgerId);
    // the due on a side's ledger (its party or lender)
    const on = (side: Side) => (d: Due) => {
      const l = loaded[side];
      return !!l.referenceId && (d.partyId === l.referenceId || d.lenderId === l.referenceId);
    };
    const sideOf = async (side: Side) => {
      const mine = on(side);
      // a journal: a loan taken made on the credit, given on the debit; settled the other way round. An old due: its due
      // on the party's side. A bad debt: the dues written off, on the party credited
      const madeDue =
        made.find((d) => mine(d) && (kind !== "journal" || (side === "credit" ? d.kind === "loan_taken" : d.kind === "loan_given"))) ?? null;
      const settledDues = settled.map((x) => x.due).filter((d) => mine(d) && (kind !== "journal" || (side === "debit" ? d.kind === "loan_taken" : d.kind === "loan_given")));
      const use = madeDue ? await this.usedOf(q, madeDue) : { paidBack: 0, used: false };
      const settles = kind === "journal" ? (settledDues[0] ?? null) : null;
      const loan = madeDue ?? settles;
      const as: SideForEditModel["as"] =
        kind !== "journal" || !loan ? null : loan.kind === "loan_given" ? "borrower" : loan.lenderId ? "lender" : "individual";
      // its name as History shows it (a party's short name, a lender's name), its own key and Type
      const l = loaded[side];
      const [party] = l.referenceTable === "parties" && l.referenceId ? await q.select({ name: partiesTable.name, shortName: partiesTable.shortName }).from(partiesTable).where(eq(partiesTable.id, l.referenceId)) : [];
      const [lender] = l.referenceTable === "lenders" && l.referenceId ? await q.select({ name: lendersTable.name }).from(lendersTable).where(eq(lendersTable.id, l.referenceId)) : [];
      const place = await this.accounts.placeIn(q, l.id);
      return {
        ledgerId: l.id,
        name: party ? (party.shortName ?? party.name) : (lender?.name ?? l.name),
        key: place.key,
        head: place.head,
        as,
        made: kind === "journal" && madeDue ? termsOf(madeDue) : null,
        // made by this entry (its "New" chip in the form)
        madeHere: madeLedgers.includes(l.id),
        settles: settles ? { dueId: settles.id, left: (await this.leftWithout(q, settles.id, t.id)) / 100 } : null,
        // fixed: a loan made that something else names; an old due's due; both sides of a bad debt (Bad debts and the
        // party whose dues it wrote off)
        locked: (kind === "journal" && use.used) || (kind === "oldDue" && !!madeDue) || kind === "badDebt",
        paidBack: use.paidBack / 100,
        madeDue,
        settledDues,
      };
    };
    return { debit: await sideOf("debit"), credit: await sideOf("credit") };
  }

  // a ledger this entry made and left: its own lines from this entry (posted and taken back, so nothing on balance)
  // and the ledger itself go, only when no other transaction has a line on it (its opening balance counts). Anything
  // else that names it keeps it, as it is
  private async dropIfUnused(tx: Tx, transactionId: string, ledgerId: string) {
    const [other] = await tx
      .select({ id: ledgerEntriesTable.id })
      .from(ledgerEntriesTable)
      .where(and(eq(ledgerEntriesTable.ledgerId, ledgerId), ne(ledgerEntriesTable.transactionId, transactionId)))
      .limit(1);
    if (other) return;
    try {
      // (a savepoint: a refusal leaves the rest of the edit as it is)
      await tx.transaction(async (sp) => {
        await sp.delete(ledgerEntriesTable).where(and(eq(ledgerEntriesTable.ledgerId, ledgerId), eq(ledgerEntriesTable.transactionId, transactionId)));
        await sp.delete(ledgersTable).where(eq(ledgersTable.id, ledgerId));
      });
    } catch {
      // something else still names it: kept
    }
  }

  // the one being edited, as its form opens it
  async forEdit(input: OtherIdInputModel): Promise<OtherForEditModel> {
    return db.transaction(async (tx) => {
      const loaded = await this.load(tx, input.transactionId, false);
      const { t, kind } = loaded;
      const sides = await this.sidesOf(tx, loaded);
      // a bad debt: never more than was left on the dues it wrote off
      const bad = kind === "badDebt" ? sides.credit.settledDues : [];
      let most = 0;
      for (const d of bad) most += await this.leftWithout(tx, d.id, t.id);
      // its own month, never after today
      const month = indiaMonth(t.dateTime);
      const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const today = indiaDay(new Date());
      const side = ({ madeDue: _m, settledDues: _s, ...s }: (typeof sides)["debit"]) => s;
      return {
        transactionId: t.id,
        assignedId: t.assignedId,
        kind,
        dateTime: t.dateTime,
        amount: Number(t.amount),
        remarks: t.remarks,
        debit: side(sides.debit),
        credit: side(sides.credit),
        most: bad.length > 0 ? most / 100 : null,
        dayMin: `${month}-01`,
        dayMax: last < today ? last : today,
        editBlockedBy: t.status === "cancelled" ? ("cancelled" as const) : null,
      };
    });
  }

  // saves an edit: taken back, written again, the fixed sides' dues rewritten, and logged
  async edit(rawInput: EditOtherInputModel, actor: ActorModel) {
    const { transactionId, other } = editOtherInputModel.parse(rawInput);
    const id = await db.transaction(async (tx) => {
      const loaded = await this.load(tx, transactionId, true);
      const { t, kind } = loaded;
      if (t.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This is cancelled." });
      if (indiaMonth(other.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in its own month." });
      const sides = await this.sidesOf(tx, loaded);
      const amount = toPaise(other.amount);

      // a fixed side stays the ledger it was, with nothing new made for it
      const picked = { debit: other.debitLedgerId, credit: other.creditLedgerId };
      for (const s of ["debit", "credit"] as const) {
        if (!sides[s].locked) continue;
        if (picked[s] !== sides[s].ledgerId)
          throw new TRPCError({ code: "BAD_REQUEST", message: kind === "journal" ? "Part of this loan is paid back, so that side stays as saved." : "That side stays as saved." });
        // and never less than what's been paid back on its loan or due
        if (amount < toPaise(sides[s].paidBack))
          throw new TRPCError({ code: "BAD_REQUEST", message: `${rupeesOf(toPaise(sides[s].paidBack))} is already paid back, so the amount can't be less.` });
      }
      // a bad debt: never more than was left on the dues it wrote off
      const written = kind === "badDebt" ? sides.credit.settledDues : [];
      let most = 0;
      for (const d of written) most += await this.leftWithout(tx, d.id, t.id);
      if (written.length > 0 && amount > most) throw new TRPCError({ code: "BAD_REQUEST", message: `Only ${rupeesOf(most)} was left to write off.` });

      // what it was, for the edit log
      const madeBefore = await tx.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
      const before = {
        date: indiaDay(t.dateTime),
        debit: loaded.debit.name,
        credit: loaded.credit.name,
        total: Number(t.amount),
        remarks: t.remarks,
        loan: madeBefore[0] ? termsOf(madeBefore[0]) : null,
      };

      // taken away: its ledger effect (on its own day), what it settled, the loans it made that nothing else names, and
      // its row; then written again by the form's own save, a fixed side as only its ledger
      await this.engine.reverse(tx, { transactionId: t.id, dateTime: t.dateTime });
      await tx.delete(dueSettlementsTable).where(eq(dueSettlementsTable.transactionId, t.id));
      const kept = [sides.debit, sides.credit].filter((s) => s.locked && s.madeDue).map((s) => s.madeDue!.id);
      const dropped = madeBefore.filter((d) => !kept.includes(d.id)).map((d) => d.id);
      if (dropped.length > 0) await tx.delete(duesTable).where(inArray(duesTable.id, dropped));
      if (loaded.row) await tx.delete(othersTable).where(eq(othersTable.id, loaded.row.id));
      const plain = { debit: sides.debit.locked, credit: sides.credit.locked };
      await this.others.saveIn(
        tx,
        {
          ...other,
          ...(plain.debit ? { settleLoan: null, newGiven: null, newDebitLedger: null, newDebitEntity: null } : {}),
          ...(plain.credit ? { newLoan: null, settleGiven: null, newCreditLedger: null, newCreditEntity: null } : {}),
        },
        actor,
        { id: t.id, plain, journal: kind === "journal" },
      );

      // a fixed side's loan or due, kept in place (what came back on it stays with it): its amount as now, and a
      // journal's loan its terms as the form has them
      for (const s of ["debit", "credit"] as const) {
        const due = sides[s].locked ? sides[s].madeDue : null;
        if (!due) continue;
        const terms = kind !== "journal" ? null : s === "credit" ? other.newLoan : other.newGiven;
        if (!terms) {
          await tx.update(duesTable).set({ amount: fromPaise(amount), updatedAt: new Date() }).where(eq(duesTable.id, due.id));
          continue;
        }
        const emi = terms.emiCount !== null;
        if (due.kind === "loan_given") {
          const [party] = await tx.select({ id: partiesTable.id, name: partiesTable.name, phone: partiesTable.phone }).from(partiesTable).where(eq(partiesTable.id, due.partyId!));
          await this.dues.rewriteGivenIn(tx, due.id, { party: party!, amount: other.amount, dueOn: terms.dueOn, terms: { interestRate: terms.interestRate!, frequency: terms.frequency!, lenderType: null } });
          continue;
        }
        // a bank's or NBFC's: never another of its loans' account number
        const [lender] = due.lenderId ? await tx.select().from(lendersTable).where(eq(lendersTable.id, due.lenderId)) : [];
        if (lender && terms.loanAccountNumber) {
          const [used] = await tx
            .select({ id: duesTable.id })
            .from(duesTable)
            .innerJoin(transactionsTable, eq(transactionsTable.id, duesTable.transactionId))
            .where(and(eq(duesTable.lenderId, lender.id), ne(duesTable.id, due.id), eq(transactionsTable.status, "active"), sql`upper(${duesTable.loanAccountNumber}) = ${terms.loanAccountNumber.toUpperCase()}`))
            .limit(1);
          if (used) throw new TRPCError({ code: "BAD_REQUEST", message: "This lender already has a loan with that account number." });
        }
        await this.dues.rewriteTakenIn(tx, due.id, {
          amount: other.amount,
          dueOn: emi ? null : terms.dueOn,
          terms: emi ? null : { interestRate: terms.interestRate!, frequency: terms.frequency!, lenderType: lender?.type ?? "individual" },
          emiCount: terms.emiCount,
          lender: lender ? { id: lender.id, name: lender.name, type: lender.type, loanAccountNumber: terms.loanAccountNumber!, emiAmount: terms.emiAmount } : null,
        });
      }
      // a bad debt: the same dues written off again, oldest first, up to the amount
      let rest = amount;
      for (const d of written) {
        if (rest <= 0) break;
        const take = Math.min(rest, await this.leftWithout(tx, d.id, t.id));
        if (take > 0) await tx.insert(dueSettlementsTable).values({ dueId: d.id, transactionId: t.id, amount: fromPaise(take) });
        rest -= take;
      }

      // a plain ledger this entry made and no longer uses: deleted, unless something else has used it
      const now = await this.load(tx, t.id, false);
      const made = await tx.select({ ledgerId: ledgersTable.id }).from(ledgersTable).where(eq(ledgersTable.madeByTransactionId, t.id));
      for (const m of made) if (m.ledgerId !== now.debit.id && m.ledgerId !== now.credit.id) await this.dropIfUnused(tx, t.id, m.ledgerId);

      // the edit log: what changed, from what to what
      const [madeAfter] = await tx.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
      const after = {
        date: indiaDay(other.dateTime),
        debit: now.debit.name,
        credit: now.credit.name,
        total: other.amount,
        remarks: other.remarks,
        loan: madeAfter ? termsOf(madeAfter) : null,
      };
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "debit", old: before.debit, new: after.debit },
        { field: "credit", old: before.credit, new: after.credit },
        { field: "total", old: before.total, new: after.total },
        // a loan it made: its terms, each on its own
        { field: "loanAccountNumber", old: before.loan?.loanAccountNumber ?? null, new: after.loan?.loanAccountNumber ?? null },
        { field: "interestRate", old: before.loan?.interestRate ?? null, new: after.loan?.interestRate ?? null },
        { field: "frequency", old: before.loan?.frequency ?? null, new: after.loan?.frequency ?? null },
        { field: "dueOn", old: before.loan?.dueOn ?? null, new: after.loan?.dueOn ?? null },
        { field: "emiAmount", old: before.loan?.emiAmount ?? null, new: after.loan?.emiAmount ?? null },
        { field: "emiCount", old: before.loan?.emiCount ?? null, new: after.loan?.emiCount ?? null },
        { field: "remarks", old: before.remarks, new: after.remarks },
      ].filter((c) => JSON.stringify(c.old) !== JSON.stringify(c.new));
      // nothing changed: no edit is recorded
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId: id };
  }
}
