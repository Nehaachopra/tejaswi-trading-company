import { TRPCError } from "@trpc/server";
import { rolesOf } from "../party/model";
import { and, asc, db, eq, inArray, ne, or, type SQL, sql } from "@repo/database";
import { duesTable, dueSettlementsTable, lendersTable, partiesTable, partyAddressesTable, transactionsTable } from "@repo/database/schema";

import AccountsService from "../accounts";
import type { ActorModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import LenderService from "../lender";
import PartyService from "../party";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import { counterLedger } from "../transaction/settle";
import {
  type AddOldDueInputModel,
  addOldDueInputModel,
  type LenderLoanInputModel,
  DUE_KIND_DB,
  type DueKind,
  type DueModel,
  type DuePartyModel,
  type DuesBoardModel,
  isLoan,
  type ListDuesInputModel,
  type LoanTermsInputModel,
  type OpenLoansInputModel,
  type PartyDuesInputModel,
  type PartyDuesModel,
  partyDuesInputModel,
  type UpdateLoanTermsInputModel,
  updateLoanTermsInputModel,
  type WriteOffInputModel,
  writeOffInputModel,
} from "./model";

// the kind back from how the database keeps it
const KIND_OF = Object.fromEntries(Object.entries(DUE_KIND_DB).map(([k, v]) => [v, k])) as Record<string, DueKind>;

// today in India, "2026-10-28"
const todayInIndia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// days from each due's date to the payment or receipt that settled it, weighted by what it settled (write-offs left
// out: they aren't a payment), over one kind and, when given, one party
async function averageDays(kind: string, partyId: string | null) {
  const r = await db.execute<{ days: string | null }>(sql`
    select sum(s.amount * extract(epoch from (st.date_time - dt.date_time)) / 86400) / nullif(sum(s.amount), 0) as days
    from due_settlements s
    join dues d on d.id = s.due_id
    join transactions st on st.id = s.transaction_id and st.status = 'active' and st.sub_type is distinct from 'bad_debt'
    join transactions dt on dt.id = d.transaction_id and dt.status = 'active'
    where d.kind = ${kind} ${partyId ? sql`and coalesce(d.party_id, d.lender_id) = ${partyId}` : sql``}`);
  const days = r.rows[0]?.days;
  return days == null ? null : Math.max(0, Math.round(Number(days)));
}

// what's been settled of a due, by payments and receipts that still stand (a cancelled one stops counting)
const settledPaise = sql<string>`(select coalesce(sum(s.amount), 0) from due_settlements s join transactions st on st.id = s.transaction_id where s.due_id = ${duesTable.id} and st.status = 'active')`;

type Party = { id: string; name: string; phone: string | null };
type DueLender = { id: string; name: string; type: "bank" | "nbfc" | "individual"; loanAccountNumber: string; emiAmount: number | null };

// what's owed both ways: debtors, creditors, loans given and taken. A due is made by the transaction that creates it
// (inside that save) or added as an old one from before the app. Debtors and creditors are one running amount per
// party, settled oldest first; a loan is settled by naming it. What's left is the amount less its settlements
export default class DueService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly parties = new PartyService(accounts),
    private readonly lenders = new LenderService(accounts),
  ) {}

  // inside a save: a bank or NBFC's loan's lender, already added or made now, with what the due and its posting need
  async lenderIn(tx: Tx, input: LenderLoanInputModel) {
    const { lender, ledgerId } = input.newLender ? await this.lenders.createIn(tx, input.newLender) : await this.lenders.existingIn(tx, input.lenderId!);
    return { ledgerId, due: { id: lender.id, name: lender.name, type: lender.type, loanAccountNumber: input.loanAccountNumber, emiAmount: input.emiAmount } };
  }

  // inside a save: a new due on a party or lender, made by that transaction
  // (an EMI loan, a bank's or NBFC's: `emiCount` EMIs of the lender's EMI amount, and no interest terms)
  async createIn(tx: Tx, input: { kind: DueKind; party: Party | null; lender?: DueLender | null; transactionId: string; amount: number; dueOn: string | null; terms: Omit<LoanTermsInputModel, "dueOn"> | null; emiCount?: number | null }) {
    const loan = input.kind === "loanGiven" || input.kind === "loanTaken";
    const emi = loan && (input.emiCount ?? null) !== null;
    const [due] = await tx
      .insert(duesTable)
      .values({
        kind: DUE_KIND_DB[input.kind],
        partyId: input.party?.id ?? null,
        lenderId: input.lender?.id ?? null,
        partyName: (input.party ?? input.lender)!.name.slice(0, 150),
        partyPhone: input.party?.phone ?? null,
        loanAccountNumber: input.lender?.loanAccountNumber ?? null,
        emiAmount: input.lender?.emiAmount != null ? fromPaise(toPaise(input.lender.emiAmount)) : null,
        transactionId: input.transactionId,
        amount: fromPaise(toPaise(input.amount)),
        dueOn: input.dueOn,
        repayment: !loan ? null : emi ? "emi" : "interest",
        emiCount: emi ? input.emiCount! : null,
        interestRate: input.terms && !emi ? input.terms.interestRate.toFixed(2) : null,
        frequency: !emi ? (input.terms?.frequency ?? null) : null,
        lenderType: input.kind === "loanTaken" ? (input.lender?.type ?? input.terms?.lenderType ?? null) : null,
      })
      .returning({ id: duesTable.id });
    return due!.id;
  }

  // the bank or NBFC behind a loan (one it made, or one it's on), for a voucher's Received from / Paid to: its name,
  // branch and the loan's account there; none for a party's loan
  async lenderOf(q: Tx | typeof db, on: { dueId: string } | { madeBy: string }) {
    const [row] = await q
      .select({ name: lendersTable.name, branch: lendersTable.branch, loanAccountNumber: duesTable.loanAccountNumber })
      .from(duesTable)
      .innerJoin(lendersTable, eq(lendersTable.id, duesTable.lenderId))
      .where("dueId" in on ? eq(duesTable.id, on.dueId) : eq(duesTable.transactionId, on.madeBy))
      .limit(1);
    return row ?? null;
  }

  // a loan given's due written again by an edit of the payment that made it: the same row (what came back on it, and
  // interest named on it, stay with it), with who it's with, the amount and the terms as now saved
  async rewriteGivenIn(tx: Tx, dueId: string, input: { party: Party; amount: number; dueOn: string | null; terms: Omit<LoanTermsInputModel, "dueOn"> }) {
    await tx
      .update(duesTable)
      .set({
        partyId: input.party.id,
        partyName: input.party.name.slice(0, 150),
        partyPhone: input.party.phone ?? null,
        amount: fromPaise(toPaise(input.amount)),
        dueOn: input.dueOn,
        interestRate: input.terms.interestRate.toFixed(2),
        frequency: input.terms.frequency,
        updatedAt: new Date(),
      })
      .where(eq(duesTable.id, dueId));
  }

  // a loan received's due written again by an edit of the receipt that made it: the same row (what we've repaid on it,
  // and interest named on it, stay with it; who it's with stays too), with the amount and the terms as now saved
  async rewriteTakenIn(tx: Tx, dueId: string, input: { amount: number; dueOn: string | null; terms: Omit<LoanTermsInputModel, "dueOn"> | null; emiCount: number | null; lender: DueLender | null }) {
    const emi = input.emiCount !== null;
    await tx
      .update(duesTable)
      .set({
        amount: fromPaise(toPaise(input.amount)),
        dueOn: input.dueOn,
        repayment: emi ? "emi" : "interest",
        emiCount: emi ? input.emiCount : null,
        interestRate: input.terms && !emi ? input.terms.interestRate.toFixed(2) : null,
        frequency: !emi ? (input.terms?.frequency ?? null) : null,
        lenderType: input.lender?.type ?? input.terms?.lenderType ?? null,
        ...(input.lender ? { loanAccountNumber: input.lender.loanAccountNumber, emiAmount: input.lender.emiAmount != null ? fromPaise(toPaise(input.lender.emiAmount)) : null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(duesTable.id, dueId));
  }

  // the dues still open, oldest first, with what's left of each; locked when inside a save, so two payments can't
  // settle the same rupee
  private async open(q: Tx | typeof db, where: SQL | undefined, lock = false) {
    return (await this.dues(q, where, lock)).filter((d) => d.left > 0);
  }

  // one loan as it stands, open or settled (an edited repayment may have closed it): what's left without `besides`'s
  // own settlement of it, so the edit sees the loan as it was before that payment
  async loanWithout(q: Tx | typeof db, dueId: string, besides: string) {
    const [due] = await this.dues(q, eq(duesTable.id, dueId));
    if (!due) return null;
    const [own] = await q.select({ amount: dueSettlementsTable.amount }).from(dueSettlementsTable).where(and(eq(dueSettlementsTable.dueId, dueId), eq(dueSettlementsTable.transactionId, besides)));
    const left = Number(fromPaise(toPaise(String(due.left)) + toPaise(own?.amount ?? "0")));
    return { ...due, left, overdue: left > 0 && due.dueOn !== null && due.dueOn < todayInIndia() };
  }

  // inside a save: an open loan given new terms (Others: Edit terms on the loan it settles, a lender's or a
  // borrower's), its account and either its interest (rate, how often, due back by) or its EMIs
  async retermIn(tx: Tx, dueId: string, t: { loanAccountNumber: string | null; interestRate: number | null; frequency: "monthly" | "quarterly" | "half_yearly" | "yearly" | null; dueOn: string | null; emiAmount: number | null; emiCount: number | null }) {
    const [due] = await this.open(tx, eq(duesTable.id, dueId), true);
    if (!due || (due.kind !== "loanTaken" && due.kind !== "loanGiven")) throw new TRPCError({ code: "NOT_FOUND", message: "That loan isn't open." });
    const emi = t.emiCount !== null;
    // a bank's or NBFC's has its account there and may be on EMIs; an individual's has neither
    if (due.lenderId !== null && !t.loanAccountNumber) throw new TRPCError({ code: "BAD_REQUEST", message: "Type the loan account number." });
    if (due.lenderId === null && (emi || t.loanAccountNumber)) throw new TRPCError({ code: "BAD_REQUEST", message: "An individual's loan has only its interest." });
    // never another of the lender's loans' account number (one that still stands, open or paid off)
    if (due.lenderId !== null && t.loanAccountNumber) {
      const [used] = await tx
        .select({ id: duesTable.id })
        .from(duesTable)
        .innerJoin(transactionsTable, eq(transactionsTable.id, duesTable.transactionId))
        .where(and(eq(duesTable.lenderId, due.lenderId), ne(duesTable.id, dueId), eq(transactionsTable.status, "active"), sql`upper(${duesTable.loanAccountNumber}) = ${t.loanAccountNumber.toUpperCase()}`))
        .limit(1);
      if (used) throw new TRPCError({ code: "BAD_REQUEST", message: "This lender already has a loan with that account number." });
    }
    const taken = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(due.dated);
    if (!emi && t.dueOn !== null && t.dueOn < taken) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was taken." });
    await tx
      .update(duesTable)
      .set({
        loanAccountNumber: t.loanAccountNumber,
        repayment: emi ? "emi" : "interest",
        emiAmount: emi && t.emiAmount !== null ? fromPaise(toPaise(t.emiAmount)) : null,
        emiCount: emi ? t.emiCount : null,
        interestRate: !emi && t.interestRate !== null ? t.interestRate.toFixed(2) : null,
        frequency: emi ? null : t.frequency,
        dueOn: emi ? null : t.dueOn,
      })
      .where(eq(duesTable.id, dueId));
  }

  // the dues matching `where`, with what's left of each (settled ones too)
  private async dues(q: Tx | typeof db, where: SQL | undefined, lock = false) {
    const query = q
      .select({ d: duesTable, branch: lendersTable.branch, t: { assignedId: transactionsTable.assignedId, dateTime: transactionsTable.dateTime, subType: transactionsTable.subType }, settled: settledPaise })
      .from(duesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, duesTable.transactionId))
      .leftJoin(lendersTable, eq(lendersTable.id, duesTable.lenderId))
      .where(and(eq(transactionsTable.status, "active"), where))
      .orderBy(asc(transactionsTable.dateTime), asc(duesTable.createdAt));
    const rows = lock ? await query.for("update", { of: duesTable }) : await query;
    const today = todayInIndia();
    return rows
      .map(({ d, t, settled, branch }): DueModel => {
        const left = Number(fromPaise(toPaise(d.amount) - toPaise(settled)));
        return {
          id: d.id,
          kind: KIND_OF[d.kind]!,
          partyId: (d.partyId ?? d.lenderId)!,
          partyName: d.partyName,
          partyPhone: d.partyPhone,
          lenderId: d.lenderId,
          branch,
          loanAccountNumber: d.loanAccountNumber,
          emiAmount: d.emiAmount === null ? null : Number(d.emiAmount),
          emiCount: d.emiCount,
          transactionId: d.transactionId,
          assignedId: t.assignedId,
          dated: t.dateTime,
          old: t.subType === "old_due",
          amount: Number(d.amount),
          left,
          dueOn: d.dueOn,
          overdue: left > 0 && d.dueOn !== null && d.dueOn < today,
          lenderType: d.lenderType,
          interestRate: d.interestRate === null ? null : Number(d.interestRate),
          frequency: d.frequency,
        };
      });
  }

  // inside a save: a party's dues of one kind settled oldest first, up to the amount; what's beyond them is on
  // account (it stays on the party's ledger, with no due)
  async settleOldestIn(tx: Tx, input: { kind: "debtor" | "creditor"; partyId: string; transactionId: string; amount: number }) {
    let rest = toPaise(input.amount);
    for (const due of await this.open(tx, and(eq(duesTable.kind, DUE_KIND_DB[input.kind]), eq(duesTable.partyId, input.partyId)), true)) {
      if (rest <= 0) break;
      const take = Math.min(rest, toPaise(due.left));
      // (a transaction that already settled part of this due, as an edited sale, adds to its own settlement)
      await tx
        .insert(dueSettlementsTable)
        .values({ dueId: due.id, transactionId: input.transactionId, amount: fromPaise(take) })
        .onConflictDoUpdate({
          target: [dueSettlementsTable.dueId, dueSettlementsTable.transactionId],
          set: { amount: sql`${dueSettlementsTable.amount} + excluded.amount`, updatedAt: new Date() },
        });
      rest -= take;
    }
    return Number(fromPaise(rest));
  }

  // inside a save: what a party still owes us on open dues (sales and loans we gave), in rupees
  async owedIn(tx: Tx, partyId: string) {
    const dues = await this.open(tx, and(inArray(duesTable.kind, [DUE_KIND_DB.debtor, DUE_KIND_DB.loanGiven]), eq(duesTable.partyId, partyId)));
    return Number(fromPaise(dues.reduce((sum, d) => sum + toPaise(d.left), 0)));
  }

  // inside a save: a bad debt (Others: Bad debts debited, a party credited) writing off the party's open dues, what
  // they owe us on sales and the loans we gave them, oldest first, up to the amount; what's beyond them stays on account
  async writeOffOldestIn(tx: Tx, input: { partyId: string; transactionId: string; amount: number }) {
    let rest = toPaise(input.amount);
    const dues = await this.open(tx, and(inArray(duesTable.kind, [DUE_KIND_DB.debtor, DUE_KIND_DB.loanGiven]), eq(duesTable.partyId, input.partyId)), true);
    for (const due of dues) {
      if (rest <= 0) break;
      const take = Math.min(rest, toPaise(due.left));
      await tx.insert(dueSettlementsTable).values({ dueId: due.id, transactionId: input.transactionId, amount: fromPaise(take) });
      rest -= take;
    }
    return Number(fromPaise(rest));
  }

  // inside a save: the loan a repayment or interest is on, of that kind and still open
  async loanIn(tx: Tx, dueId: string, kind: "loanGiven" | "loanTaken") {
    const [due] = await this.open(tx, and(eq(duesTable.id, dueId), eq(duesTable.kind, DUE_KIND_DB[kind])), true);
    if (!due) throw new TRPCError({ code: "NOT_FOUND", message: "That loan isn't open." });
    return { due, ledgerId: (await this.accounts.ledgerOf(tx, due.lenderId ? "lenders" : "parties", due.partyId)).id };
  }

  // inside a save: a loan settled by this much, never more than is left of it
  async settleLoanIn(tx: Tx, due: DueModel, transactionId: string, amount: number) {
    if (toPaise(amount) > toPaise(due.left)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "That's more than is left on the loan." });
    await tx.insert(dueSettlementsTable).values({ dueId: due.id, transactionId, amount: fromPaise(toPaise(amount)) });
  }

  // /dues: one kind's totals and how long settling takes, then each party's open dues (with the party as it is now:
  // short name, phone, town), the most overdue and then the largest first
  async list(input: ListDuesInputModel): Promise<DuesBoardModel> {
    const kind = DUE_KIND_DB[input.kind];
    const [dues, days] = await Promise.all([this.open(db, eq(duesTable.kind, kind)), averageDays(kind, null)]);
    const ids = [...new Set(dues.filter((d) => !d.lenderId).map((d) => d.partyId))];
    const now = new Map(
      (ids.length
        ? await db
            .select({ id: partiesTable.id, name: partiesTable.name, shortName: partiesTable.shortName, phone: partiesTable.phone, city: partyAddressesTable.city })
            .from(partiesTable)
            .leftJoin(partyAddressesTable, and(eq(partyAddressesTable.partyId, partiesTable.id), eq(partyAddressesTable.isDefault, true), eq(partyAddressesTable.isActive, true)))
            .where(inArray(partiesTable.id, ids))
        : []
      ).map((p) => [p.id, p]),
    );
    const byParty = new Map<string, DuePartyModel>();
    for (const d of dues) {
      const party = now.get(d.partyId);
      const p = byParty.get(d.partyId) ?? {
        partyId: d.partyId,
        partyName: party?.name ?? d.partyName,
        shortName: party?.shortName ?? null,
        partyPhone: party?.phone ?? d.partyPhone,
        city: party?.city ?? d.branch,
        left: 0,
        overdue: 0,
        nextDueOn: null,
        dues: [],
      };
      p.left = Number(fromPaise(toPaise(p.left) + toPaise(d.left)));
      if (d.overdue) p.overdue = Number(fromPaise(toPaise(p.overdue) + toPaise(d.left)));
      if (d.dueOn && (p.nextDueOn === null || d.dueOn < p.nextDueOn)) p.nextDueOn = d.dueOn;
      p.dues.push(d);
      byParty.set(d.partyId, p);
    }
    const list = [...byParty.values()].sort((a, b) => b.overdue - a.overdue || b.left - a.left);
    return {
      total: Number(fromPaise(list.reduce((sum, p) => sum + toPaise(p.left), 0))),
      overdue: Number(fromPaise(list.reduce((sum, p) => sum + toPaise(p.overdue), 0))),
      parties: list.length,
      overdueParties: list.filter((p) => p.overdue > 0).length,
      averageDays: days,
      list,
    };
  }

  // one party's dues page: the party as it is now, its open dues of the kind oldest first, what settled them newest
  // first, and its own pace and last payment
  async party(rawInput: PartyDuesInputModel): Promise<PartyDuesModel> {
    const input = partyDuesInputModel.parse(rawInput);
    const kind = DUE_KIND_DB[input.kind];
    const [[party], dues, days, settled] = await Promise.all([
      db
        .select({
          id: partiesTable.id,
          name: partiesTable.name,
          shortName: partiesTable.shortName,
          phone: partiesTable.phone,
          countryCode: partiesTable.countryCode,
          types: partiesTable.types,
          city: partyAddressesTable.city,
        })
        .from(partiesTable)
        .leftJoin(partyAddressesTable, and(eq(partyAddressesTable.partyId, partiesTable.id), eq(partyAddressesTable.isDefault, true), eq(partyAddressesTable.isActive, true)))
        .where(eq(partiesTable.id, input.partyId)),
      this.open(db, and(eq(duesTable.kind, kind), or(eq(duesTable.partyId, input.partyId), eq(duesTable.lenderId, input.partyId)))),
      averageDays(kind, input.partyId),
      db.execute<{ transaction_id: string; assigned_id: string; type: string; sub_type: string | null; date_time: string; amount: string; due_assigned_id: string }>(sql`
        select st.id as transaction_id, st.assigned_id, st.type, st.sub_type, st.date_time, s.amount, dt.assigned_id as due_assigned_id
        from due_settlements s
        join dues d on d.id = s.due_id
        join transactions st on st.id = s.transaction_id and st.status = 'active'
        join transactions dt on dt.id = d.transaction_id and dt.status = 'active'
        where d.kind = ${kind} and coalesce(d.party_id, d.lender_id) = ${input.partyId}
        order by st.date_time desc, st.created_at desc`),
    ]);
    // a bank or NBFC stands where a party would, with its branch as the place
    const [lender] = party ? [] : await db.select({ id: lendersTable.id, name: lendersTable.name, city: lendersTable.branch }).from(lendersTable).where(eq(lendersTable.id, input.partyId));
    const holder = party ? { ...party, types: rolesOf(party.types) } : (lender ? { ...lender, shortName: null, phone: null, countryCode: "+91", types: [] } : null);
    if (!holder) throw new TRPCError({ code: "NOT_FOUND", message: "Party not found." });
    const settlements = settled.rows.map((r) => ({
      transactionId: r.transaction_id,
      assignedId: r.assigned_id,
      type: r.type,
      badDebt: r.sub_type === "bad_debt",
      dated: new Date(r.date_time),
      amount: Number(r.amount),
      dueAssignedId: r.due_assigned_id,
    }));
    const paid = settlements.find((x) => !x.badDebt);
    // a payment that settled several dues counts once, in full
    const lastPaid = paid ? { dated: paid.dated, amount: settlements.filter((x) => x.transactionId === paid.transactionId).reduce((sum, x) => sum + x.amount, 0) } : null;
    return {
      party: holder,
      left: Number(fromPaise(dues.reduce((sum, d) => sum + toPaise(d.left), 0))),
      overdue: Number(fromPaise(dues.filter((d) => d.overdue).reduce((sum, d) => sum + toPaise(d.left), 0))),
      averageDays: days,
      lastPaid,
      dues,
      settlements,
    };
  }

  // a debtor's or borrower's due they'll never pay (or all of them): what's left, posted today from their ledger to Bad
  // debts (an OT, "bad_debt") and settling the due, so it leaves /dues
  async writeOff(rawInput: WriteOffInputModel, actor: ActorModel): Promise<PartyDuesModel> {
    const input = writeOffInputModel.parse(rawInput);
    await db.transaction(async (tx) => {
      const dues = await this.open(
        tx,
        and(eq(duesTable.kind, DUE_KIND_DB[input.kind]), eq(duesTable.partyId, input.partyId), input.dueId ? eq(duesTable.id, input.dueId) : undefined),
        true,
      );
      if (dues.length === 0) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Nothing is left to write off." });
      const total = Number(fromPaise(dues.reduce((sum, d) => sum + toPaise(d.left), 0)));
      const ledger = await this.accounts.ledgerOf(tx, "parties", input.partyId);
      const t = await this.transactions.create(
        tx,
        {
          type: "other",
          subType: "bad_debt",
          dateTime: new Date(),
          amount: total,
          remarks: input.remarks,
          lines: [
            { ledgerId: await this.accounts.ledgerId(tx, "badDebts"), side: "debit", amount: total },
            { ledgerId: ledger.id, side: "credit", amount: total },
          ],
        },
        actor,
      );
      for (const d of dues) await tx.insert(dueSettlementsTable).values({ dueId: d.id, transactionId: t.id, amount: fromPaise(toPaise(d.left)) });
    });
    return this.party({ kind: input.kind, partyId: input.partyId });
  }

  // the open loans of one kind, oldest first, for the chat to pick the one being repaid or paid interest on
  // (`besides`: an entry being edited: its own settlement given back, so a loan it closed is open again here)
  async openLoans(input: OpenLoansInputModel): Promise<DueModel[]> {
    const where = and(eq(duesTable.kind, DUE_KIND_DB[input.kind]), input.partyId ? eq(duesTable.partyId, input.partyId) : undefined);
    if (!input.besides) return this.open(db, where);
    const own = new Map(
      (await db.select({ dueId: dueSettlementsTable.dueId, amount: dueSettlementsTable.amount }).from(dueSettlementsTable).where(eq(dueSettlementsTable.transactionId, input.besides))).map((s) => [s.dueId, toPaise(s.amount)]),
    );
    return (await this.dues(db, where))
      .map((d) => ({ ...d, left: Number(fromPaise(toPaise(String(d.left)) + (own.get(d.id) ?? 0))) }))
      .filter((d) => d.left > 0);
  }

  // an open loan's terms changed, from now on (interest paid before keeps what it was): its rate, how often the interest
  // is paid, when it's due back; a lender's loan its account number and EMI too, a party's loan has neither
  async updateTerms(rawInput: UpdateLoanTermsInputModel): Promise<DueModel> {
    const input = updateLoanTermsInputModel.parse(rawInput);
    await db.transaction(async (tx) => {
      const [due] = await this.open(tx, eq(duesTable.id, input.dueId), true);
      if (!due) throw new TRPCError({ code: "NOT_FOUND", message: "That loan isn't open." });
      if (!isLoan(due.kind)) throw new TRPCError({ code: "BAD_REQUEST", message: "Only a loan has terms." });
      const lender = due.lenderId !== null;
      if (lender && input.loanAccountNumber === null)
        throw new TRPCError({ code: "BAD_REQUEST", message: "A lender's loan needs its account number." });
      if (!lender && (input.loanAccountNumber !== null || input.emiAmount !== null))
        throw new TRPCError({ code: "BAD_REQUEST", message: "Only a lender's loan has an account number and EMI." });
      // never due back before the day it was taken
      const taken = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(due.dated);
      if (input.dueOn !== null && input.dueOn < taken)
        throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was taken." });
      await tx
        .update(duesTable)
        .set({
          interestRate: String(input.interestRate),
          frequency: input.frequency,
          dueOn: input.dueOn,
          loanAccountNumber: lender ? input.loanAccountNumber : null,
          emiAmount: lender && input.emiAmount !== null ? String(input.emiAmount) : null,
        })
        .where(eq(duesTable.id, input.dueId));
    });
    const [due] = await this.open(db, eq(duesTable.id, input.dueId));
    return due!;
  }

  // a due from before the app: posted against Capital on the day it was taken or billed (what we're owed up, Capital
  // up; what we owe up, Capital down), numbered OT, and made a due. A new party is made in the same save
  async addOld(rawInput: AddOldDueInputModel, actor: ActorModel): Promise<DueModel> {
    const id = await db.transaction((tx) => this.addOldIn(tx, rawInput, actor));
    const [due] = await this.open(db, eq(duesTable.id, id));
    return due!;
  }

  // inside a save: the same, giving back the new due's id (Others adds an old loan it settles right away)
  async addOldIn(tx: Tx, rawInput: AddOldDueInputModel, actor: ActorModel): Promise<string> {
    const input = addOldDueInputModel.parse(rawInput);
    {
      const lent = input.lender ? await this.lenderIn(tx, input.lender) : null;
      const ledgerId =
        lent?.ledgerId ??
        input.partyLedgerId ??
        (await this.parties.createIn(tx, input.newParty!, input.kind === "debtor" ? "customer" : input.kind === "creditor" ? "supplier" : input.kind === "loanTaken" ? "lender" : null)).ledgerId;
      const { ledger, party } = await counterLedger(tx, this.accounts, ledgerId);
      if (!party && !lent) throw new TRPCError({ code: "BAD_REQUEST", message: "A due is on a party." });

      // we're owed it (a debtor, a loan we gave): the party is debited; we owe it: the party is credited
      const owedToUs = input.kind === "debtor" || input.kind === "loanGiven";
      const capital = await this.accounts.ledgerId(tx, "capital");
      const t = await this.transactions.create(
        tx,
        {
          type: "other",
          subType: "old_due",
          dateTime: new Date(`${input.dated}T12:00:00+05:30`),
          amount: input.amount,
          remarks: input.remarks,
          lines: [
            { ledgerId: ledger.id, side: owedToUs ? "debit" : "credit", amount: input.amount },
            { ledgerId: capital, side: owedToUs ? "credit" : "debit", amount: input.amount },
          ],
        },
        actor,
      );
      return this.createIn(tx, {
        kind: input.kind,
        party,
        lender: lent?.due ?? null,
        transactionId: t.id,
        amount: input.amount,
        dueOn: input.emiCount === null ? input.dueOn : null,
        // interest terms, or (a bank's or NBFC's) EMIs
        terms: isLoan(input.kind) && input.emiCount === null ? { interestRate: input.interestRate!, frequency: input.frequency!, lenderType: input.lenderType } : null,
        emiCount: input.emiCount,
      });
    }
  }
}
