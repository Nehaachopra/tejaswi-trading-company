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
  partyAddressesTable,
  partyUpiIdsTable,
  paymentsTable,
  receiptsTable,
  transactionEditLogsTable,
  transactionsTable,
} from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import { type ActorModel, fitsJournal } from "../accounts/model";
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
// a loan as the edit log keeps it
type LoggedLoan = { id: string; name: string; terms: ReturnType<typeof termsOf> };
// a loan's terms, each its own row in the edit log
const TERM_FIELDS = ["loanAccountNumber", "interestRate", "frequency", "dueOn", "emiAmount", "emiCount"] as const;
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
// a ledger's party or lender details as the Edits log shows them (null for any other ledger): a party's name, short
// name, phone, email, PAN, billing address, GSTIN and UPI ID; a lender's name, branch and PAN
async function detailsOf(q: Tx, ledgerId: string) {
  const [l] = await q.select({ table: ledgersTable.referenceTable, id: ledgersTable.referenceId }).from(ledgersTable).where(eq(ledgersTable.id, ledgerId));
  if (!l?.id) return null;
  if (l.table === "lenders") {
    const [x] = await q.select({ name: lendersTable.name, branch: lendersTable.branch, pan: lendersTable.pan }).from(lendersTable).where(eq(lendersTable.id, l.id));
    return x ? { name: x.name, branch: x.branch, pan: x.pan, shortName: null, phone: null, email: null, address: null, gstin: null, upiId: null } : null;
  }
  if (l.table !== "parties") return null;
  const [p] = await q
    .select({ name: partiesTable.name, shortName: partiesTable.shortName, phone: partiesTable.phone, email: partiesTable.email, pan: partiesTable.pan })
    .from(partiesTable)
    .where(eq(partiesTable.id, l.id));
  if (!p) return null;
  const [a] = await q
    .select({ line1: partyAddressesTable.addressLine1, line2: partyAddressesTable.addressLine2, city: partyAddressesTable.city, pin: partyAddressesTable.postalCode, gstin: partyAddressesTable.gstin })
    .from(partyAddressesTable)
    .where(and(eq(partyAddressesTable.partyId, l.id), eq(partyAddressesTable.isActive, true)))
    .orderBy(sql`${partyAddressesTable.isDefault} desc`, asc(partyAddressesTable.createdAt))
    .limit(1);
  const [u] = await q.select({ upiId: partyUpiIdsTable.upiId }).from(partyUpiIdsTable).where(eq(partyUpiIdsTable.partyId, l.id)).limit(1);
  const address = a ? [a.line1, a.line2, a.city, a.pin].filter((x) => x && x.trim() !== "").join(", ") : null;
  return { name: p.name, branch: null, pan: p.pan, shortName: p.shortName, phone: p.phone, email: p.email, address, gstin: a?.gstin ?? null, upiId: u?.upiId ?? null };
}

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
    // a product's opening stock is changed from the product, a ledger's opening balance in its Edit details: not here
    if (t.subType === "opening_stock") throw new TRPCError({ code: "BAD_REQUEST", message: "Opening stock is changed from its product." });
    if (t.subType === "opening_balance") throw new TRPCError({ code: "BAD_REQUEST", message: "Change an opening balance in its ledger's Edit details." });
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
  // (`first`: the earliest day anything still standing names it, which the entry can never move past)
  private async usedOf(q: Tx, due: Due) {
    const others = await q
      .select({ amount: dueSettlementsTable.amount, status: transactionsTable.status, at: transactionsTable.dateTime })
      .from(dueSettlementsTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, dueSettlementsTable.transactionId))
      .where(and(eq(dueSettlementsTable.dueId, due.id), ne(dueSettlementsTable.transactionId, due.transactionId)));
    const interestOut = await q
      .select({ at: transactionsTable.dateTime, status: transactionsTable.status })
      .from(paymentsTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, paymentsTable.transactionId))
      .where(eq(paymentsTable.interestOnDueId, due.id));
    const interestIn = await q
      .select({ at: transactionsTable.dateTime, status: transactionsTable.status })
      .from(receiptsTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, receiptsTable.transactionId))
      .where(eq(receiptsTable.interestOnDueId, due.id));
    const paidBack = others.filter((o) => o.status === "active").reduce((sum, o) => sum + toPaise(o.amount), 0);
    const days = [...others, ...interestOut, ...interestIn].filter((o) => o.status === "active").map((o) => indiaDay(o.at)).sort();
    return { paidBack, used: others.length > 0 || interestOut.length > 0 || interestIn.length > 0, first: days[0] ?? null };
  }

  // what each side is: the loan or due it made, the one it settled, how it was picked and whether it's fixed
  private async sidesOf(q: Tx, loaded: Awaited<ReturnType<OtherEditService["load"]>>) {
    const { t, kind } = loaded;
    const made = await q.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
    // (what it settled or wrote off, oldest first, each with the day it was taken, given or billed)
    const settled = await q
      .select({ due: duesTable, at: transactionsTable.dateTime })
      .from(dueSettlementsTable)
      .innerJoin(duesTable, eq(duesTable.id, dueSettlementsTable.dueId))
      .innerJoin(transactionsTable, eq(transactionsTable.id, duesTable.transactionId))
      .where(eq(dueSettlementsTable.transactionId, t.id))
      .orderBy(asc(transactionsTable.dateTime), asc(duesTable.createdAt));
    const datedOf = new Map(settled.map((x) => [x.due.id, indiaDay(x.at)]));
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
      const use = madeDue ? await this.usedOf(q, madeDue) : { paidBack: 0, used: false, first: null };
      const settles = kind === "journal" ? (settledDues[0] ?? null) : null;
      const loan = madeDue ?? settles;
      const as: SideForEditModel["as"] =
        kind !== "journal" || !loan ? null : loan.kind === "loan_given" ? "borrower" : loan.lenderId ? "lender" : "individual";
      // its name as History shows it (a party's short name, a lender's name), its own key and Type
      const l = loaded[side];
      const [party] = l.referenceTable === "parties" && l.referenceId ? await q.select({ name: partiesTable.name, shortName: partiesTable.shortName, type: partiesTable.type }).from(partiesTable).where(eq(partiesTable.id, l.referenceId)) : [];
      const [lender] = l.referenceTable === "lenders" && l.referenceId ? await q.select({ name: lendersTable.name }).from(lendersTable).where(eq(lendersTable.id, l.referenceId)) : [];
      const place = await this.accounts.placeIn(q, l.id);
      return {
        ledgerId: l.id,
        name: party ? (party.shortName ?? party.name) : (lender?.name ?? l.name),
        key: place.key,
        head: place.head,
        as,
        made: kind === "journal" && madeDue ? termsOf(madeDue) : null,
        settles: settles ? { dueId: settles.id, left: (await this.leftWithout(q, settles.id, t.id)) / 100, dated: datedOf.get(settles.id)! } : null,
        // fixed: a loan made that something else names; an old due's due; both sides of a bad debt (Bad debts and the
        // party whose dues it wrote off)
        locked: (kind === "journal" && use.used) || (kind === "oldDue" && !!madeDue) || kind === "badDebt",
        paidBack: use.paidBack / 100,
        interestOnly: kind === "journal" && use.used && use.paidBack === 0,
        // (as Others' list leaves it out: inactive, one with its own page, or a landlord's)
        inactive: !l.isActive || !fitsJournal({ masterKey: place.masterKey, key: place.key, referenceId: place.referenceId }) || party?.type === "landlord",
        madeDue,
        settledDues,
        // the days it can't go before (what it settles or writes off was taken, given or billed) or after (anything
        // else naming a due it made and keeps)
        notBefore: settledDues.map((d) => datedOf.get(d.id)!).sort().at(-1) ?? null,
        notAfter: (kind === "journal" && use.used) || kind === "oldDue" ? use.first : null,
      };
    };
    return { debit: await sideOf("debit"), credit: await sideOf("credit") };
  }

  // the days it can move to: its own month, never after today, never before what it settles or writes off, never after
  // anything that names a due it made (a repayment, interest paid on it) or after a kept loan's due date
  private boundsOf(t: { dateTime: Date }, sides: Awaited<ReturnType<OtherEditService["sidesOf"]>>) {
    const month = indiaMonth(t.dateTime);
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const lows = [`${month}-01`, sides.debit.notBefore, sides.credit.notBefore].filter((d): d is string => !!d);
    const highs = [last, indiaDay(new Date()), sides.debit.notAfter, sides.credit.notAfter].filter((d): d is string => !!d);
    // (a kept loan's due date, when it has one)
    for (const s of [sides.debit, sides.credit]) if (s.locked && s.madeDue?.dueOn) highs.push(s.madeDue.dueOn);
    return { dayMin: lows.sort().at(-1)!, dayMax: highs.sort()[0]! };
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
      const { dayMin, dayMax } = this.boundsOf(t, sides);
      const side = ({ madeDue: _m, settledDues: _s, notBefore: _b, notAfter: _a, ...s }: (typeof sides)["debit"]) => s;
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
        dayMin,
        dayMax,
        editBlockedBy: t.status === "cancelled" ? ("cancelled" as const) : null,
      };
    });
  }

  // a journal's loans as the edit log keeps them: the loan taken and the loan given it made, the lender's loan it repaid
  // and the borrower's loan paid back to us; each with its name (its account, or the ID of what made it) and terms
  private async loansOf(q: Tx, transactionId: string, kind: "journal" | "oldDue" | "badDebt") {
    if (kind !== "journal") return {} as Partial<Record<"taken" | "given" | "repaid" | "returned", LoggedLoan>>;
    const made = await q.select().from(duesTable).where(eq(duesTable.transactionId, transactionId));
    const settled = (
      await q.select({ due: duesTable }).from(dueSettlementsTable).innerJoin(duesTable, eq(duesTable.id, dueSettlementsTable.dueId)).where(eq(dueSettlementsTable.transactionId, transactionId))
    ).map((x) => x.due);
    const makers = [...new Set([...made, ...settled].map((d) => d.transactionId))];
    const ids = new Map(
      (makers.length ? await q.select({ id: transactionsTable.id, assignedId: transactionsTable.assignedId }).from(transactionsTable).where(inArray(transactionsTable.id, makers)) : []).map((r) => [r.id, r.assignedId]),
    );
    const of = (d: Due | undefined): LoggedLoan | undefined => d && { id: d.id, name: d.loanAccountNumber ?? ids.get(d.transactionId) ?? "", terms: termsOf(d) };
    return {
      taken: of(made.find((d) => d.kind === "loan_taken")),
      given: of(made.find((d) => d.kind === "loan_given")),
      repaid: of(settled.find((d) => d.kind === "loan_taken")),
      returned: of(settled.find((d) => d.kind === "loan_given")),
    };
  }

  // saves an edit: taken back, written again, the fixed sides' dues rewritten, and logged
  async edit(rawInput: EditOtherInputModel, actor: ActorModel) {
    const { transactionId, other, rename } = editOtherInputModel.parse(rawInput);
    const id = await db.transaction(async (tx) => {
      const loaded = await this.load(tx, transactionId, true);
      const { t, kind } = loaded;
      if (t.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "This is cancelled." });
      if (indiaMonth(other.dateTime) !== indiaMonth(t.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "The date stays in its own month." });
      const sides = await this.sidesOf(tx, loaded);
      const amount = toPaise(other.amount);
      // never before what it settles or writes off, never after a repayment or interest on a loan it made
      const { dayMin, dayMax } = this.boundsOf(t, sides);
      const day = indiaDay(other.dateTime);
      if (day < dayMin) throw new TRPCError({ code: "BAD_REQUEST", message: `It can't be before ${dayMin}: the loan or due it settles is dated then.` });
      if (day > dayMax) throw new TRPCError({ code: "BAD_REQUEST", message: `It can't be after ${dayMax}.` });

      // both sides stay the ledgers they were (a plain one can be renamed, not swapped), with nothing new made
      const picked = { debit: other.debitLedgerId, credit: other.creditLedgerId };
      const added = other.newDebitLedger || other.newCreditLedger || other.newDebitEntity || other.newCreditEntity;
      if (added || picked.debit !== sides.debit.ledgerId || picked.credit !== sides.credit.ledgerId)
        throw new TRPCError({ code: "BAD_REQUEST", message: "The debit and credit stay as saved." });
      for (const s of ["debit", "credit"] as const) {
        if (!sides[s].locked) continue;
        if (picked[s] !== sides[s].ledgerId)
          throw new TRPCError({ code: "BAD_REQUEST", message: "That side stays as saved." });
        // and never less than what's been paid back on its loan or due
        if (amount < toPaise(sides[s].paidBack))
          throw new TRPCError({ code: "BAD_REQUEST", message: `${rupeesOf(toPaise(sides[s].paidBack))} is already paid back, so the amount can't be less.` });
      }
      // a bad debt: never more than was left on the dues it wrote off
      const written = kind === "badDebt" ? sides.credit.settledDues : [];
      let most = 0;
      for (const d of written) most += await this.leftWithout(tx, d.id, t.id);
      if (written.length > 0 && amount > most) throw new TRPCError({ code: "BAD_REQUEST", message: `Only ${rupeesOf(most)} was left to write off.` });

      // what it was, for the edit log: the loans it made and the ones it settled too
      const madeBefore = await tx.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
      const loansBefore = await this.loansOf(tx, t.id, kind);
      // (and each side's party or lender details, which its popup may change with the edit)
      const detailsBefore = { debit: await detailsOf(tx, loaded.debit.id), credit: await detailsOf(tx, loaded.credit.id) };
      const before = {
        date: indiaDay(t.dateTime),
        debit: loaded.debit.name,
        credit: loaded.credit.name,
        total: Number(t.amount),
        remarks: t.remarks,
      };

      // a side the admin named, renamed with the edit (never to a name another ledger has, cash and banks too)
      for (const s of ["debit", "credit"] as const) {
        const name = rename[s];
        if (name === null || name === loaded[s].name) continue;
        const [taken] = await tx.select({ id: ledgersTable.id }).from(ledgersTable).where(and(sql`lower(${ledgersTable.name}) = ${name}`, ne(ledgersTable.id, loaded[s].id))).limit(1);
        if (taken) throw new TRPCError({ code: "CONFLICT", message: "A ledger with that name already exists." });
        await this.accounts.renameLedgerIn(tx, loaded[s].id, name);
      }

      // taken away: its ledger effect (on its own day), what it settled, the loans it made that nothing else names, and
      // its row; then written again by the form's own save, a fixed side as only its ledger
      const mark = await this.engine.startEdit(tx, { transactionId: t.id, dateTime: t.dateTime });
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
        // (a bad debt made in Others has its own row too)
        { id: t.id, plain, journal: !!loaded.row, asSaved: { debit: sides.debit.inactive, credit: sides.credit.inactive } },
      );
      // the undo and what was posted again: one correction entry, only what changed (a new day: the entries move)
      await this.engine.finishEdit(tx, mark);

      // a fixed side's loan or due, kept in place (what came back on it stays with it): its amount as now, and a
      // journal's loan its terms as the form has them
      for (const s of ["debit", "credit"] as const) {
        const due = sides[s].locked ? sides[s].madeDue : null;
        if (!due) continue;
        const terms = kind !== "journal" ? null : s === "credit" ? other.newLoan : other.newGiven;
        // (a kept loan is never due back before its new day)
        if (terms && terms.emiCount === null && terms.dueOn && terms.dueOn < day) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was taken." });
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

      // as it now stands, for the edit log
      const now = await this.load(tx, t.id, false);

      // the edit log: what changed, from what to what
      const after = {
        date: indiaDay(other.dateTime),
        debit: now.debit.name,
        credit: now.credit.name,
        total: other.amount,
        remarks: other.remarks,
      };
      const loansAfter = await this.loansOf(tx, t.id, kind);
      // each loan it made or settled, under its own group ("taken.interestRate"): which loan it settles when that
      // changed, otherwise each of its terms that did
      const loanChanges = (["taken", "given", "repaid", "returned"] as const).flatMap((g) => {
        const [was, is] = [loansBefore[g], loansAfter[g]];
        if (!was && !is) return [];
        if (g !== "taken" && g !== "given" && was?.id !== is?.id) return [{ field: `${g}.loan`, old: was?.name ?? null, new: is?.name ?? null }];
        return TERM_FIELDS.map((f) => ({ field: `${g}.${f}`, old: was?.terms[f] ?? null, new: is?.terms[f] ?? null }));
      });
      // each side's party or lender details that changed ("creditDetails.phone")
      const detailChanges = [];
      for (const s of ["debit", "credit"] as const) {
        const [was, is] = [detailsBefore[s], await detailsOf(tx, now[s].id)];
        if (!was || !is) continue;
        for (const f of Object.keys(was) as (keyof typeof was)[]) detailChanges.push({ field: `${s}Details.${f}`, old: was[f], new: is[f] });
      }
      const changes = [
        { field: "date", old: before.date, new: after.date },
        { field: "debit", old: before.debit, new: after.debit },
        { field: "credit", old: before.credit, new: after.credit },
        { field: "total", old: before.total, new: after.total },
        ...loanChanges,
        ...detailChanges,
        { field: "remarks", old: before.remarks, new: after.remarks },
      ].filter((c) => JSON.stringify(c.old) !== JSON.stringify(c.new));
      // nothing changed: no edit is recorded
      if (changes.length > 0) await tx.insert(transactionEditLogsTable).values({ transactionId: t.id, editedById: actor.id, editedByName: actor.name.slice(0, 30), changes });
      return t.id;
    });
    return { transactionId: id };
  }
}
