import { TRPCError } from "@trpc/server";
import { and, asc, db, eq, inArray, sql } from "@repo/database";
import { duesTable, dueSettlementsTable, ledgerEntriesTable, ledgersTable, lendersTable, othersTable, partiesTable, partyAddressesTable, transactionEditLogsTable, transactionsTable } from "@repo/database/schema";

import AccountsService from "../accounts";
import LedgerEngine from "../accounts/engine";
import DueService from "../due";
import LenderService from "../lender";
import PartyService from "../party";
import SettingService from "../setting";
import { type ActorModel, fitsJournal, type LedgerSummaryModel } from "../accounts/model";
import { fromPaise, toPaise } from "../accounts/money";
import type { Tx } from "../stock/engine";
import TransactionService from "../transaction";
import { type CreateOtherInputModel, createOtherInputModel, type EntityEditModel, type LenderLoanTermsModel, type NewEntityModel, type NewLedgerModel, type OtherIdInputModel, type OtherModel, type OtherVoucherModel, type SavedOtherModel } from "./model";

// a day in India, as YYYY-MM-DD
// a clash with something already saved (a new entity's short name, phone, GSTIN, or a lender's branch)
const isUniqueViolation = (error: unknown) =>
  ((error as { cause?: { code?: string } })?.cause ?? (error as { code?: string }))?.code === "23505";

// 1 April of the financial year we're in (India), when every opening balance is struck
const fyStart = () => {
  const [y, m] = indiaDay(new Date()).split("-").map(Number) as [number, number];
  return new Date(`${m >= 4 ? y : y - 1}-04-01T00:00:00+05:30`);
};

const indiaDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(d);

// a lender loan's terms as the dues take them: interest (rate, how often, due back by), or EMIs
const termsOf = (l: LenderLoanTermsModel) => ({
  dueOn: l.emiCount === null ? l.dueOn : null,
  interestRate: l.emiCount === null ? l.interestRate : null,
  frequency: l.emiCount === null ? l.frequency : null,
  emiCount: l.emiCount,
});

// Others: a journal entry for anything no other page covers (depreciation, a provision, GST set off, a correction): one
// ledger debited and another credited with the same amount: our own heads or any entity's. Dated as a receipt is
// (checked where it's asked for); never cash or a bank account, nor a ledger only its own page posts to. A new ledger
// (not an entity: those are added in their own form first) is made in the same save, never with a name a ledger has
export default class OtherService {
  constructor(
    private readonly accounts = new AccountsService(),
    private readonly transactions = new TransactionService(),
    private readonly dues = new DueService(),
    private readonly parties = new PartyService(accounts),
    private readonly lenders = new LenderService(accounts),
    private readonly settings = new SettingService(),
    private readonly engine = new LedgerEngine(),
  ) {}

  // inside the save: a picked entity's details changed in its popup, changed now (only the ledger's own entity)
  private async editIn(tx: Tx, ledgerId: string, e: EntityEditModel, actor: ActorModel) {
    const id = e.kind === "party" ? e.party.id : e.lender.id;
    const [ledger] = await tx.select({ referenceId: ledgersTable.referenceId }).from(ledgersTable).where(eq(ledgersTable.id, ledgerId));
    if (ledger?.referenceId !== id) throw new TRPCError({ code: "BAD_REQUEST", message: "Those details aren't this ledger's." });
    if (e.kind === "party") {
      await this.parties.updateIn(tx, e.party, actor);
      if (e.openingBalance !== undefined) {
        const [l] = await tx.select({ name: ledgersTable.name }).from(ledgersTable).where(eq(ledgersTable.id, ledgerId));
        await this.accounts.setOpeningBalance(tx, { id: ledgerId, name: l!.name }, e.openingBalance && { ...e.openingBalance, date: fyStart() }, actor);
      }
      return;
    }
    await this.lenders.updateIn(tx, e.lender);
  }

  // inside the save: a new ledger, with its balance on 1 April when one was given (an asset's held, a liability's owed)
  private async ledgerIn(tx: Tx, l: NewLedgerModel, actor: ActorModel) {
    const id = await this.accounts.createLedgerIn(tx, { name: l.name, head: l.head });
    if (l.openingBalance !== null)
      await this.accounts.setOpeningBalance(tx, { id, name: l.name }, { amount: l.openingBalance, side: l.head === "asset" ? "debit" : "credit", date: fyStart() }, actor);
    return id;
  }

  // inside the save: an entity added in its popup, made now with its ledger, whose id comes back
  // (`lends`: a new party added as an individual lender, given the lender role as a receipt's loan from them does)
  private async entityIn(tx: Tx, e: NewEntityModel, actor: ActorModel, lends = false) {
    // a party or transporter, with what's between us on 1 April when given
    if (e.kind === "party") {
      const made = await this.parties.createIn(tx, e.party, lends ? "lender" : null, true);
      if (e.openingBalance)
        await this.accounts.setOpeningBalance(tx, { id: made.ledgerId, name: e.party.details.shortName ?? e.party.details.name }, { ...e.openingBalance, date: fyStart() }, actor);
      return made.ledgerId;
    }
    return (await this.lenders.createIn(tx, e.lender)).ledgerId;
  }

  // the bank or NBFC a ledger is, if it's a lender's
  private async lenderOf(tx: Tx, ledger: { referenceTable: string | null; referenceId: string | null }) {
    if (ledger.referenceTable !== "lenders" || !ledger.referenceId) return null;
    const [lender] = await tx.select().from(lendersTable).where(eq(lendersTable.id, ledger.referenceId));
    return lender ?? null;
  }

  // the individual a ledger is, if it's a party's (never a landlord's): one who may lend to us, as a receipt allows
  private async individualOf(tx: Tx, ledger: { referenceTable: string | null; referenceId: string | null }) {
    if (ledger.referenceTable !== "parties" || !ledger.referenceId) return null;
    const [party] = await tx
      .select({ id: partiesTable.id, name: partiesTable.name, phone: partiesTable.phone, type: partiesTable.type })
      .from(partiesTable)
      .where(eq(partiesTable.id, ledger.referenceId));
    return party && party.type !== "landlord" ? { id: party.id, name: party.name, phone: party.phone } : null;
  }

  // a bank's or NBFC's loan account number it already has (any of its loans that still stands, open or paid off):
  // never given to another loan of it
  private async assertAccountFree(tx: Tx, lenderId: string, account: string) {
    const [used] = await tx
      .select({ id: duesTable.id })
      .from(duesTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, duesTable.transactionId))
      .where(and(eq(duesTable.lenderId, lenderId), eq(transactionsTable.status, "active"), sql`upper(${duesTable.loanAccountNumber}) = ${account.toUpperCase()}`))
      .limit(1);
    if (used) throw new TRPCError({ code: "BAD_REQUEST", message: "This lender already has a loan with that account number." });
  }

  // a ledger an entry can use: active, one of our own heads, and never a landlord's
  // (`check` off: a side an edit keeps as saved, taken as it is)
  private async journalLedgerIn(tx: Tx, id: string, check = true) {
    const [ledger] = await tx.select().from(ledgersTable).where(eq(ledgersTable.id, id));
    if (!ledger) throw new TRPCError({ code: "NOT_FOUND", message: "Ledger not found." });
    if (!check) return ledger;
    if (!ledger.isActive) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `${ledger.name} is inactive.` });
    if (!fitsJournal(await this.accounts.placeIn(tx, id))) throw new TRPCError({ code: "BAD_REQUEST", message: "That ledger has its own page." });
    // never a landlord's (they're kept in Entities → Landlords)
    if (ledger.referenceTable === "parties" && ledger.referenceId) {
      const [party] = await tx.select({ type: partiesTable.type }).from(partiesTable).where(eq(partiesTable.id, ledger.referenceId));
      if (party?.type === "landlord") throw new TRPCError({ code: "BAD_REQUEST", message: "A landlord can't be used in this entry." });
    }
    return ledger;
  }

  // a new ledger's name: refused when any ledger has it already, under any head (cash and banks too)
  private async assertNameUnused(tx: Tx, name: string) {
    const [used] = await tx.select({ id: ledgersTable.id }).from(ledgersTable).where(sql`lower(${ledgersTable.name}) = lower(${name.trim()})`).limit(1);
    if (used) throw new TRPCError({ code: "CONFLICT", message: "A ledger with that name already exists." });
  }

  // whether a ledger already has the name (cash and banks too), asked when a new one's name is saved in the form
  async nameUsed(name: string): Promise<boolean> {
    const [used] = await db.select({ id: ledgersTable.id }).from(ledgersTable).where(sql`lower(${ledgersTable.name}) = lower(${name.trim()})`).limit(1);
    return !!used;
  }

  async create(rawInput: CreateOtherInputModel, actor: ActorModel): Promise<SavedOtherModel> {
    const input = createOtherInputModel.parse(rawInput);
    const saved = await db.transaction((tx) => this.saveIn(tx, input, actor, null)).catch((error: unknown) => {
      throw isUniqueViolation(error) ? new TRPCError({ code: "CONFLICT", message: "Something new in this entry is already saved." }) : error;
    });
    const [other, balances] = await Promise.all([this.get({ transactionId: saved.id }), this.balances({ transactionId: saved.id })]);
    return { ...other, balances };
  }

  // the save itself, inside a database transaction: a new entry, or (`over`, an edit) the same one written again under
  // its own id and number. `plain`: a side the edit keeps as saved (its loan or due is looked after by the edit), so
  // here it's only its ledger, with no loan asked or made. `journal`: a journal entry keeps its own row (an old due or a
  // bad debt never had one)
  // `asSaved`: a side whose ledger is inactive now (or can't be picked in Others), kept as it is: not checked again
  async saveIn(tx: Tx, input: CreateOtherInputModel, actor: ActorModel, over: { id: string; plain: { debit: boolean; credit: boolean }; journal: boolean; asSaved?: { debit: boolean; credit: boolean } } | null) {
    {
      // each side: the ledger picked, or a new one made now under the head chosen (a name its head already has is refused)
      if (input.newDebitLedger) await this.assertNameUnused(tx, input.newDebitLedger.name);
      if (input.newCreditLedger) await this.assertNameUnused(tx, input.newCreditLedger.name);
      // (an entity from its popup is made only now, with the entry)
      const debitId =
        input.debitLedgerId ??
        (input.newDebitEntity ? await this.entityIn(tx, input.newDebitEntity, actor, !!input.settleLoan) : await this.ledgerIn(tx, input.newDebitLedger!, actor));
      // the same new bank or NBFC on both sides (name and branch): made once, a new loan credited and another settled
      const dc = [input.newDebitEntity, input.newCreditEntity];
      const sameNewLender =
        dc[0]?.kind === "lender" &&
        dc[1]?.kind === "lender" &&
        dc[0].lender.name.toLowerCase() === dc[1].lender.name.toLowerCase() &&
        (dc[0].lender.branch ?? "").toLowerCase() === (dc[1].lender.branch ?? "").toLowerCase();
      if (sameNewLender && (dc[0] as { lender: { type: string } }).lender.type !== (dc[1] as { lender: { type: string } }).lender.type)
        throw new TRPCError({ code: "BAD_REQUEST", message: "The same lender can't be a bank on one side and an NBFC on the other." });
      const creditId =
        input.creditLedgerId ??
        (sameNewLender ? debitId : null) ??
        (input.newCreditEntity ?await this.entityIn(tx, input.newCreditEntity, actor, !!input.newLoan) : await this.ledgerIn(tx, input.newCreditLedger!, actor));
      // a picked entity's details changed in its popup: changed now, before its name is read
      if (input.debitEntityEdit) await this.editIn(tx, debitId, input.debitEntityEdit, actor);
      if (input.creditEntityEdit) await this.editIn(tx, creditId, input.creditEntityEdit, actor);
      // (a side an edit keeps as saved is the ledger it was: a bad debt's Bad debts too)
      const [debit, credit] = [
        await this.journalLedgerIn(tx, debitId, !over?.plain.debit && !over?.asSaved?.debit),
        await this.journalLedgerIn(tx, creditId, !over?.plain.credit && !over?.asSaved?.credit),
      ];
      // a lender credited takes a new loan (its account and terms asked); a lender debited settles one of its loans.
      // A party may be an individual lender: credited with a loan's terms (no account, no EMIs) it takes a new loan,
      // debited with a loan named it settles one; without them it's a plain entry
      // (a side the edit keeps as saved is only its ledger here)
      const [debitLender, creditLender] = [over?.plain.debit ? null : await this.lenderOf(tx, debit), over?.plain.credit ? null : await this.lenderOf(tx, credit)];
      const debitPerson = !debitLender && input.settleLoan ? await this.individualOf(tx, debit) : null;
      const creditPerson = !creditLender && input.newLoan ? await this.individualOf(tx, credit) : null;
      if (creditLender ? !input.newLoan?.loanAccountNumber : input.newLoan && !creditPerson)
        throw new TRPCError({ code: "BAD_REQUEST", message: creditLender ? "A loan from a lender needs its account number and terms." : "Only a lender credited takes a loan." });
      if (debitLender ? !input.settleLoan : input.settleLoan && !debitPerson)
        throw new TRPCError({ code: "BAD_REQUEST", message: debitLender ? "Pick the loan this settles." : "Only a lender debited settles a loan." });
      // an individual's loan: interest only, never an account or EMIs
      const personal = (l: LenderLoanTermsModel | null | undefined) => !l || (l.loanAccountNumber === null && l.emiCount === null);
      if ((creditPerson && !personal(input.newLoan)) || (debitPerson && !personal(input.settleLoan?.terms ?? input.settleLoan?.oldLoan?.terms)))
        throw new TRPCError({ code: "BAD_REQUEST", message: "An individual's loan has only its interest." });
      // a borrower (any party or employee, never a landlord): debited with a loan's terms we give them a loan; credited
      // with a loan named it pays one of theirs back. Interest only, never an account or EMIs
      const debitBorrower = input.newGiven ? await this.individualOf(tx, debit) : null;
      const creditBorrower = input.settleGiven ? await this.individualOf(tx, credit) : null;
      if ((input.newGiven && (!debitBorrower || debitLender)) || (input.settleGiven && (!creditBorrower || creditLender)))
        throw new TRPCError({ code: "BAD_REQUEST", message: "A loan is given to a party or an employee." });
      if (!personal(input.newGiven) || !personal(input.settleGiven?.terms ?? input.settleGiven?.oldLoan?.terms))
        throw new TRPCError({ code: "BAD_REQUEST", message: "A loan we give has only its interest." });
      if (input.newGiven?.dueOn && input.newGiven.dueOn < indiaDay(input.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was given." });
      const oldGiven = input.settleGiven?.oldLoan;
      if (oldGiven && oldGiven.dated > indiaDay(input.dateTime)) throw new TRPCError({ code: "BAD_REQUEST", message: "An old loan is given on or before the entry's day." });
      if (oldGiven?.terms.dueOn && oldGiven.terms.dueOn < oldGiven.dated) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was given." });
      // one ledger on both sides: only a lender's (or an individual's), a new loan credited and another of its loans
      // settled; or a borrower's, a new loan given and another of theirs paid back
      if (debit.id === credit.id && !(input.newLoan && input.settleLoan) && !(input.newGiven && input.settleGiven))
        throw new TRPCError({ code: "BAD_REQUEST", message: "Pick two different ledgers." });
      const day = indiaDay(input.dateTime);
      if (input.newLoan?.dueOn && input.newLoan.dueOn < day) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was taken." });
      const old = input.settleLoan?.oldLoan;
      if (old && old.dated > day) throw new TRPCError({ code: "BAD_REQUEST", message: "An old loan is taken on or before the entry's day." });
      if (old?.terms.dueOn && old.terms.dueOn < old.dated) throw new TRPCError({ code: "BAD_REQUEST", message: "It can't be due before it was taken." });
      // a new loan (credited) or an old one added (debited): an account number the lender has never used
      if (creditLender && input.newLoan?.loanAccountNumber) await this.assertAccountFree(tx, creditLender.id, input.newLoan.loanAccountNumber);
      if (debitLender && input.settleLoan?.oldLoan?.terms.loanAccountNumber)
        await this.assertAccountFree(tx, debitLender.id, input.settleLoan.oldLoan.terms.loanAccountNumber);
      // (one lender on both sides: the new loan and the old one added never share one either)
      if (
        creditLender &&
        creditLender.id === debitLender?.id &&
        input.newLoan?.loanAccountNumber &&
        input.newLoan.loanAccountNumber.toUpperCase() === input.settleLoan?.oldLoan?.terms.loanAccountNumber?.toUpperCase()
      )
        throw new TRPCError({ code: "BAD_REQUEST", message: "The new loan can't be the loan it settles." });
      const lines = [
        { ledgerId: debit.id, side: "debit" as const, amount: input.amount },
        { ledgerId: credit.id, side: "credit" as const, amount: input.amount },
      ];
      // (an edit: the same transaction, its day, amount and narration as now, posted again)
      // Bad debts debited: a bad debt (its party's dues written off below)
      const badDebt = (await this.accounts.placeIn(tx, debit.id)).key === "badDebts";
      // (its credit: always a party, never a lender, a landlord, a loan or a plain ledger)
      if (badDebt && !over && (!(await this.individualOf(tx, credit)) || input.newLoan || input.settleGiven))
        throw new TRPCError({ code: "BAD_REQUEST", message: "A bad debt is written off a party." });
      // (their ledger must show they owe us, from open dues or (a debtor under Asset) a balance from 1 April: never an
      // advance we paid a supplier or an employee, never a new party with no balance)
      const creditPlace = badDebt && !over ? await this.accounts.placeIn(tx, credit.id) : null;
      const owesOnDues = badDebt && !over && credit.referenceId ? (await this.dues.owedIn(tx, credit.referenceId)) > 0 : false;
      if (badDebt && !over && (credit.balanceType !== "debit" || toPaise(credit.balance) <= 0 || (creditPlace?.head !== "asset" && !owesOnDues)))
        throw new TRPCError({ code: "BAD_REQUEST", message: "They owe us nothing to write off." });
      // (never more than they owe us)
      if (badDebt && !over && toPaise(input.amount) > toPaise(credit.balance))
        throw new TRPCError({ code: "BAD_REQUEST", message: `Only ₹${credit.balance} is owed.` });
      const t =
        over ??
        (await this.transactions.create(tx, { type: "other", ...(badDebt ? { subType: "bad_debt" } : {}), dateTime: input.dateTime, amount: input.amount, remarks: input.remarks, lines }, actor));
      if (over) {
        await tx.update(transactionsTable).set({ dateTime: input.dateTime, amount: fromPaise(toPaise(input.amount)), remarks: input.remarks }).where(eq(transactionsTable.id, over.id));
        await this.engine.post(tx, { transactionId: over.id, dateTime: input.dateTime, lines });
      }
      // a lender (or an individual) credited: the loan it took, made by this entry
      if ((creditLender || creditPerson) && input.newLoan) {
        const l = input.newLoan;
        const terms = termsOf(l);
        await this.dues.createIn(tx, {
          kind: "loanTaken",
          party: creditPerson,
          lender: creditLender && { id: creditLender.id, name: creditLender.name, type: creditLender.type, loanAccountNumber: l.loanAccountNumber!, emiAmount: l.emiAmount },
          transactionId: t.id,
          amount: input.amount,
          dueOn: terms.dueOn,
          terms: terms.emiCount === null ? { interestRate: terms.interestRate!, frequency: terms.frequency!, lenderType: creditLender?.type ?? "individual" } : null,
          emiCount: terms.emiCount,
        });
      }
      // a lender debited: the loan it settles (one from before the app added first), never by more than is left
      if ((debitLender || debitPerson) && input.settleLoan) {
        const s = input.settleLoan;
        const dueId =
          s.dueId ??
          (await this.dues.addOldIn(
            tx,
            {
              kind: "loanTaken",
              // an individual's: on their own ledger; a bank's or NBFC's: on the lender, with its account
              partyLedgerId: debitPerson ? debit.id : null,
              newParty: null,
              lender: debitLender && { lenderId: debitLender.id, newLender: null, loanAccountNumber: s.oldLoan!.terms.loanAccountNumber!, emiAmount: s.oldLoan!.terms.emiAmount },
              amount: s.oldLoan!.amount,
              dated: s.oldLoan!.dated,
              ...termsOf(s.oldLoan!.terms),
              lenderType: debitLender?.type ?? "individual",
              remarks: null,
            },
            actor,
          ));
        const { due } = await this.dues.loanIn(tx, dueId, "loanTaken");
        // never paid back before the day it was taken
        if (indiaDay(due.dated) > day) throw new TRPCError({ code: "BAD_REQUEST", message: "That loan was taken after this day." });
        if (debitLender ? due.lenderId !== debitLender.id : due.lenderId !== null || due.partyId !== debitPerson!.id)
          throw new TRPCError({ code: "BAD_REQUEST", message: "That loan isn't this lender's." });
        // the same lender credited: its new loan is never the one this settles (an individual's new loan is always another)
        const settledAccount = (s.terms?.loanAccountNumber ?? due.loanAccountNumber ?? "").toUpperCase();
        if (debitLender && debit.id === credit.id && input.newLoan && (input.newLoan.loanAccountNumber ?? "").toUpperCase() === settledAccount)
          throw new TRPCError({ code: "BAD_REQUEST", message: "The new loan can't be the loan it settles." });
        // its terms changed with Edit terms in the form: rewritten now, with the entry
        if (s.dueId && s.terms) await this.dues.retermIn(tx, s.dueId, { ...s.terms, ...termsOf(s.terms) });
        await this.dues.settleLoanIn(tx, due, t.id, input.amount);
      }
      // a borrower debited: the loan we gave them, made by this entry
      if (debitBorrower && input.newGiven) {
        const terms = termsOf(input.newGiven);
        await this.dues.createIn(tx, {
          kind: "loanGiven",
          party: debitBorrower,
          transactionId: t.id,
          amount: input.amount,
          dueOn: terms.dueOn,
          terms: { interestRate: terms.interestRate!, frequency: terms.frequency!, lenderType: null },
        });
      }
      // a borrower credited: the loan of theirs it pays back (one from before the app added first), never by more than is left
      if (creditBorrower && input.settleGiven) {
        const s = input.settleGiven;
        const dueId =
          s.dueId ??
          (await this.dues.addOldIn(
            tx,
            {
              kind: "loanGiven",
              partyLedgerId: credit.id,
              newParty: null,
              lender: null,
              amount: s.oldLoan!.amount,
              dated: s.oldLoan!.dated,
              ...termsOf(s.oldLoan!.terms),
              lenderType: null,
              remarks: null,
            },
            actor,
          ));
        const { due } = await this.dues.loanIn(tx, dueId, "loanGiven");
        // never paid back before the day it was given
        if (indiaDay(due.dated) > day) throw new TRPCError({ code: "BAD_REQUEST", message: "That loan was given after this day." });
        if (due.lenderId !== null || due.partyId !== creditBorrower.id) throw new TRPCError({ code: "BAD_REQUEST", message: "That loan isn't this borrower's." });
        // its terms changed with Edit terms in the form: rewritten now, with the entry
        if (s.dueId && s.terms) await this.dues.retermIn(tx, s.dueId, { ...s.terms, ...termsOf(s.terms) });
        await this.dues.settleLoanIn(tx, due, t.id, input.amount);
      }
      // a bad debt: the party credited has its dues written off, oldest first (an edit writes off the same ones again
      // itself)
      if (badDebt && !over && credit.referenceTable === "parties" && credit.referenceId)
        await this.dues.writeOffOldestIn(tx, { partyId: credit.referenceId, transactionId: t.id, amount: input.amount, day: indiaDay(input.dateTime) });
      // the two ledgers' names as they are now, so it reads the same on any later date
      if (over === null || over.journal)
        await tx.insert(othersTable).values({
          transactionId: t.id,
          debitLedgerId: debit.id,
          debitLedgerNameSnapshot: debit.name.slice(0, 150),
          creditLedgerId: credit.id,
          creditLedgerNameSnapshot: credit.name.slice(0, 150),
          total: fromPaise(toPaise(input.amount)),
        });
      return { id: t.id };
    }
  }

  // one entry's own details
  async get(input: OtherIdInputModel): Promise<OtherModel> {
    const [row] = await db
      .select({ o: othersTable, t: transactionsTable })
      .from(othersTable)
      .innerJoin(transactionsTable, eq(transactionsTable.id, othersTable.transactionId))
      .where(eq(othersTable.transactionId, input.transactionId));
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Entry not found." });
    const { o, t } = row;
    return {
      transactionId: t.id,
      assignedId: t.assignedId,
      dateTime: t.dateTime,
      status: t.status,
      amount: Number(o.total),
      debit: { id: o.debitLedgerId, name: o.debitLedgerNameSnapshot },
      credit: { id: o.creditLedgerId, name: o.creditLedgerNameSnapshot },
      remarks: t.remarks,
      createdByName: t.createdByName,
    };
  }

  // an Others entry as History shows it: a journal entry, an old due added or a bad debt written off. Its lines are
  // what it moves now (entries less their reversals, so an edited one reads as it stands), the debits first, each with
  // what it is and the loans or dues it made or settled
  async voucher(input: OtherIdInputModel): Promise<OtherVoucherModel> {
    const [t] = await db.select().from(transactionsTable).where(eq(transactionsTable.id, input.transactionId));
    if (!t || t.type !== "other") throw new TRPCError({ code: "NOT_FOUND", message: "Entry not found." });
    const entries = await db
      .select({ ledgerId: ledgerEntriesTable.ledgerId, amount: ledgerEntriesTable.amount, side: ledgerEntriesTable.transactionType })
      .from(ledgerEntriesTable)
      .where(eq(ledgerEntriesTable.transactionId, t.id))
      .orderBy(asc(ledgerEntriesTable.createdAt));
    // each ledger's net: debits less credits (paise), in the order first posted
    const net = new Map<string, number>();
    for (const e of entries) net.set(e.ledgerId, (net.get(e.ledgerId) ?? 0) + (e.side === "debit" ? 1 : -1) * toPaise(Number(e.amount)));
    const moved = [...net].filter(([, p]) => p !== 0);
    const [other] = await db.select().from(othersTable).where(eq(othersTable.transactionId, t.id));
    // a journal: its two lines from its own row (as saved, or as edited), so one ledger on both sides (two of a lender's
    // or borrower's loans) stays two lines. An old due or a bad debt: what it moves now; a cancelled one nets to
    // nothing: its lines as first posted
    const shown: [string, number, "debit" | "credit"][] = other
      ? [
          [other.debitLedgerId, toPaise(other.total), "debit"],
          [other.creditLedgerId, -toPaise(other.total), "credit"],
        ]
      : (moved.length > 0 ? moved : [...new Map(entries.map((e) => [e.ledgerId, (e.side === "debit" ? 1 : -1) * toPaise(Number(e.amount))]))]).map(
          ([id, p]) => [id, p, p > 0 ? "debit" : "credit"] as [string, number, "debit" | "credit"],
        );
    const snapshot = new Map(other ? [[other.debitLedgerId, other.debitLedgerNameSnapshot], [other.creditLedgerId, other.creditLedgerNameSnapshot]] : []);

    // the dues it made, and the ones it settled or wrote off
    const made = await db.select().from(duesTable).where(eq(duesTable.transactionId, t.id));
    const settled = await db
      .select({ due: duesTable, amount: dueSettlementsTable.amount })
      .from(dueSettlementsTable)
      .innerJoin(duesTable, eq(duesTable.id, dueSettlementsTable.dueId))
      .where(eq(dueSettlementsTable.transactionId, t.id));
    // a due's name: its account at a bank or NBFC, otherwise the ID of what made it
    const makers = [...new Set([...made, ...settled.map((x) => x.due)].map((d) => d.transactionId))];
    const makerRows = makers.length
      ? await db.select({ id: transactionsTable.id, assignedId: transactionsTable.assignedId, subType: transactionsTable.subType, createdAt: transactionsTable.createdAt }).from(transactionsTable).where(inArray(transactionsTable.id, makers))
      : [];
    const ids = new Map(makerRows.map((r) => [r.id, r.assignedId]));
    // an old loan added in this same entry (made in the same save as it, or as one of its edits)
    const saves = new Set([
      t.createdAt.getTime(),
      ...(await db.select({ at: transactionEditLogsTable.createdAt }).from(transactionEditLogsTable).where(eq(transactionEditLogsTable.transactionId, t.id))).map((e) => e.at.getTime()),
    ]);
    const addedHere = new Set(makerRows.filter((r) => r.subType === "old_due" && saves.has(r.createdAt.getTime())).map((r) => r.id));
    const kind = t.subType === "old_due" ? "oldDue" : t.subType === "bad_debt" ? "badDebt" : "journal";
    const DUE_KIND = { debtor: "debtor", creditor: "creditor", loan_given: "loanGiven", loan_taken: "loanTaken" } as const;
    const loanOf = (d: typeof duesTable.$inferSelect, action: "new" | "added" | "settles" | "addedSettles" | "writtenOff") => ({
      action,
      kind: DUE_KIND[d.kind],
      name: d.loanAccountNumber ?? ids.get(d.transactionId) ?? "",
      repayment: d.repayment,
      interestRate: d.interestRate === null ? null : Number(d.interestRate),
      frequency: d.frequency,
      dueOn: d.dueOn,
      emiAmount: d.emiAmount === null ? null : Number(d.emiAmount),
      emiCount: d.emiCount,
    });

    const lines = await Promise.all(
      shown.map(async ([ledgerId, paise, side]) => {
        const [ledger] = await db.select().from(ledgersTable).where(eq(ledgersTable.id, ledgerId));
        const place = await this.accounts.placeIn(db as unknown as Tx, ledgerId);
        const ref = ledger!.referenceId;
        const [party] =
          ledger!.referenceTable === "parties" && ref
            ? await db
                .select({ name: partiesTable.name, shortName: partiesTable.shortName, phone: partiesTable.phone, type: partiesTable.type, types: partiesTable.types, city: partyAddressesTable.city })
                .from(partiesTable)
                .leftJoin(partyAddressesTable, and(eq(partyAddressesTable.partyId, partiesTable.id), eq(partyAddressesTable.isDefault, true), eq(partyAddressesTable.isActive, true)))
                .where(eq(partiesTable.id, ref))
            : [];
        const [lender] = ledger!.referenceTable === "lenders" && ref ? await db.select().from(lendersTable).where(eq(lendersTable.id, ref)) : [];
        const entity = lender
          ? lender.type === "nbfc" ? ("nbfc" as const) : ("bank" as const)
          : party
            ? party.type === "landlord"
              ? ("landlord" as const)
              : place.masterKey === "employees"
                ? ("employee" as const)
                : (party.types ?? []).includes("transporter")
                  ? ("transporter" as const)
                  : ("party" as const)
            : null;
        // the dues on this ledger's party or lender (a journal's by side: a loan taken made on the credit, given on the
        // debit; settled the other way round)
        const onSide = (d: typeof duesTable.$inferSelect, made: boolean) =>
          kind !== "journal" || (side === "credit") === (made ? d.kind === "loan_taken" : d.kind === "loan_given");
        const mine = (d: typeof duesTable.$inferSelect) => !!ref && (d.partyId === ref || d.lenderId === ref);
        const loans = [
          ...made.filter((d) => mine(d) && onSide(d, true)).map((d) => loanOf(d, kind === "journal" ? "new" : "added")),
          ...settled.filter((x) => mine(x.due) && onSide(x.due, false)).map((x) => loanOf(x.due, kind === "badDebt" ? "writtenOff" : addedHere.has(x.due.transactionId) ? "addedSettles" : "settles")),
        ];
        return {
          side,
          ledgerId,
          name: party ? (party.shortName ?? party.name) : lender ? lender.name : (snapshot.get(ledgerId) ?? ledger!.name),
          key: place.key,
          head: place.head,
          entity,
          phone: party?.phone ?? null,
          city: party?.city ?? null,
          branch: lender?.branch ?? null,
          amount: Math.abs(paise) / 100,
          loans,
        };
      }),
    );
    lines.sort((a, b) => (a.side === b.side ? 0 : a.side === "debit" ? -1 : 1));
    return {
      transactionId: t.id,
      assignedId: t.assignedId,
      kind,
      dateTime: t.dateTime,
      status: t.status === "cancelled" ? "cancelled" : "active",
      total: lines.filter((l) => l.side === "debit").reduce((sum, l) => sum + toPaise(l.amount), 0) / 100,
      remarks: t.remarks,
      createdByName: t.createdByName ?? "",
      company: t.companySnapshot ?? (await this.settings.get("company")),
      lines,
    };
  }

  // the two ledgers it moved (the debit first), each with its balance now
  async balances(input: OtherIdInputModel): Promise<LedgerSummaryModel[]> {
    const lines = await db
      .select({ ledgerId: ledgerEntriesTable.ledgerId })
      .from(ledgerEntriesTable)
      .where(eq(ledgerEntriesTable.transactionId, input.transactionId))
      .orderBy(sql`case when ${ledgerEntriesTable.transactionType} = 'debit' then 0 else 1 end`, asc(ledgerEntriesTable.createdAt));
    const ids = [...new Set(lines.map((l) => l.ledgerId))];
    const ledgers = await Promise.all(ids.map((id) => this.accounts.ledger({ id })));
    return ledgers.map(({ openingBalance: _o, hasEntries: _h, ...l }) => l);
  }
}
