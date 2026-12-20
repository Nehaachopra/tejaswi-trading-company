import { z } from "zod";

import { isBankName } from "./bank-name";

const idModel = z.string().uuid();

export const sideModel = z.enum(["debit", "credit"]);

export type Side = z.infer<typeof sideModel>;

// rupees and paise; numeric(15,2) holds up to 13 digits before the point
export const amountModel = z.number().positive().max(9_999_999_999_999).multipleOf(0.01);

// one debit or credit line of a transaction
export const postingLineModel = z.object({ ledgerId: idModel, side: sideModel, amount: amountModel });

export type PostingLine = z.infer<typeof postingLineModel>;

// everything a transaction posts, all on its date
export type Posting = { transactionId: string; dateTime: Date; lines: PostingLine[]; isContra?: boolean };

export type Reversal = { transactionId: string; dateTime: Date };

// an opening balance: what the ledger stood at on a date, and which side (debit: it owes us or we hold it)
export const openingBalanceModel = z.object({
  amount: amountModel,
  side: sideModel,
  date: z.coerce.date(),
});

export type OpeningBalanceModel = z.infer<typeof openingBalanceModel>;

// an amount and its side, as lists and details show a balance
export const balanceModel = z.object({ amount: z.number(), side: sideModel });

export type BalanceModel = z.infer<typeof balanceModel>;

// a ledger's balance as of today, and what post-dated entries will add (null when there are none)
export const ledgerBalanceModel = z.object({ today: balanceModel, postDated: balanceModel.nullable() });

export type LedgerBalanceModel = z.infer<typeof ledgerBalanceModel>;

// the opening balance as saved, with its OB number
export const savedOpeningBalanceModel = openingBalanceModel.extend({ assignedId: z.string() });

export type SavedOpeningBalanceModel = z.infer<typeof savedOpeningBalanceModel>;

export const transactionTypeModel = z.enum(["sale", "purchase", "sale_return", "purchase_return", "payment", "receipt", "drawing", "deposit", "withdrawal", "transfer", "salary", "other", "stock_adjustment", "opening_balance"]);

// a statement for a date range (all of it when none is given), narrowed down if asked: some transaction types,
// an amount range, and a search over the transaction's number and remarks
export const statementInputModel = z.object({
  ledgerId: idModel,
  from: z.coerce.date().nullable().default(null),
  to: z.coerce.date().nullable().default(null),
  types: z.array(transactionTypeModel).max(13).default([]),
  minAmount: z.number().nonnegative().max(9_999_999_999_999).nullable().default(null),
  maxAmount: z.number().nonnegative().max(9_999_999_999_999).nullable().default(null),
  search: z.string().trim().max(50).default(""),
});

export type StatementInputModel = z.infer<typeof statementInputModel>;

// one line of a ledger statement, with the balance after it
export const statementLineModel = z.object({
  id: idModel,
  transactionId: idModel,
  type: z.string(),
  assignedId: z.string(),
  remarks: z.string().nullable(),
  dateTime: z.date(),
  side: sideModel,
  amount: z.number(),
  isReversal: z.boolean(),
  // an edit's correction ("edited") or an entry moved to a new day by one ("date_changed"); null otherwise
  editNote: z.enum(["edited", "date_changed"]).nullable(),
  // the day (in India) the line was written: an edit's correction sits on its transaction's day, so its narration names
  // the day it was really made (and any money really moved)
  recordedOn: z.string(),
  // the other side of this line in its transaction: each ledger and how much, largest first
  // the other side: each ledger, a party's full name (null for any other ledger) and how much
  contras: z.array(z.object({ key: z.string().nullable(), name: z.string(), partyName: z.string().nullable(), amount: z.number() })),
  balance: balanceModel,
});

// a ledger's statement in date order (same date: in the order saved): the balance brought forward from
// before the range, each line with the balance after it, and the balance at the end of the range
export const statementModel = z.object({
  ledgerId: idModel,
  name: z.string(),
  broughtForward: balanceModel,
  lines: z.array(statementLineModel),
  closing: balanceModel,
  // when types, amounts or a search hide some lines: only the lines that match are returned, each still with
  // the true balance after it, and these are their totals
  narrowed: z.object({ debit: z.number(), credit: z.number() }).nullable(),
});

export type StatementModel = z.infer<typeof statementModel>;

export const ledgerIdInputModel = z.object({ id: idModel });

export type LedgerIdInputModel = z.infer<typeof ledgerIdInputModel>;

export const headModel = z.enum(["asset", "liability", "income", "expense", "profit", "loss"]);

// one ledger with where it sits and its balance as of today
// the TDS a built-in expense head's payments carry (the website's, never picked): rent (194I), contract work like
// transport and labour (194C), brokerage or commission (194H), professional and legal fees (194J)
export const headTdsModel = z.enum(["rent", "contract", "brokerage", "professional"]);

export type TdsType = z.infer<typeof headTdsModel>;

export const ledgerSummaryModel = z.object({
  id: idModel,
  name: z.string(),
  head: headModel,
  // the sub-group it belongs to (Bank, Debtors ...), if any
  masterKey: z.string().nullable(),
  // a built-in ledger's key (cash, sale ...), so screens can show its name in the reader's language;
  // null for ledgers people name themselves
  key: z.string().nullable(),
  // a ledger the admin added (a loan, other income ...): it can be renamed and made inactive
  custom: z.boolean(),
  // the bank account, party or employee it belongs to, if any
  referenceId: idModel.nullable(),
  // a bank's or NBFC's (in Lenders with the people who lent to us)
  bankLender: z.boolean(),
  isActive: z.boolean(),
  // an expense head's TDS (the built-in Rent is rent), null for none
  tdsType: headTdsModel.nullable(),
  balance: ledgerBalanceModel,
});

export type LedgerSummaryModel = z.infer<typeof ledgerSummaryModel>;

// one ledger on its own page: also its opening balance, and whether anything else has been posted (then that is fixed)
export const ledgerModel = ledgerSummaryModel.extend({
  openingBalance: savedOpeningBalanceModel.nullable(),
  hasEntries: z.boolean(),
});

export type LedgerModel = z.infer<typeof ledgerModel>;

// /account: the six heads. Asset, Liability, Income and Expense hold sub-groups (with the total of their
// ledgers) and the ledgers that sit directly under them; Profit and Loss are worked out from income and
// expense, so only one of them has an amount
export const overviewModel = z.object({
  heads: z.array(
    z.object({
      head: headModel,
      total: balanceModel,
      masters: z.array(z.object({ key: z.string(), name: z.string(), total: balanceModel, ledgers: z.number().int() })),
      ledgers: z.array(ledgerSummaryModel),
    }),
  ),
});

export type OverviewModel = z.infer<typeof overviewModel>;

// a ledger group's balance at the close of each of its last few days (today last), for a group page's line
export const groupTrendInputModel = z.object({ master: z.string().min(1).max(40), days: z.number().int().min(2).max(31).default(5) });

export type GroupTrendInputModel = z.input<typeof groupTrendInputModel>;

// one ledger's balance at the end of each month from 1 April, the financial year's start (this month's: today), for its
// page's line
export const ledgerTrendInputModel = z.object({ ledgerId: idModel });

export type LedgerTrendInputModel = z.input<typeof ledgerTrendInputModel>;

export const groupTrendModel = z.array(z.object({ day: z.string(), balance: balanceModel }));

export type GroupTrendModel = z.infer<typeof groupTrendModel>;

// the sub-groups with no list of their own elsewhere in /account (bank accounts and parties have theirs): bank loans,
// rent payable to landlords, employees
export const GROUP_PAGES = ["lenders", "agents", "rentPayable", "employees", "gstPayable", "gstInput"] as const;

// the GST owed, gathered on /account as one group under Liability (they stay built-in ledgers under the head itself):
// output GST, then reverse-charge GST
export const GST_PAYABLE_KEYS = ["outputCgst", "outputSgst", "outputIgst", "rcmCgstPayable", "rcmSgstPayable", "rcmIgstPayable"];

// the GST we can claim, gathered on /account as one group under Asset the same way: input CGST, SGST, IGST
export const GST_INPUT_KEYS = ["inputCgst", "inputSgst", "inputIgst"];

export const groupLedgersInputModel = z.object({ master: z.enum(GROUP_PAGES) });

// a head's balance at each month end from 1 April, for its page's line
export const headMonthsInputModel = z.object({ head: z.enum(["asset", "liability", "income", "expense", "profit", "loss"]) });

export type HeadMonthsInputModel = z.infer<typeof headMonthsInputModel>;

export type GroupLedgersInputModel = z.infer<typeof groupLedgersInputModel>;

// a ledger in such a sub-group: its summary and, for a party (a landlord), its full name
// a party's full name, phone and town (its default address's); null for any other ledger
// (a bank loan's: the bank or NBFC's name and branch, apart, as its ledger is named by both)
export const groupLedgerModel = ledgerSummaryModel.extend({
  fullName: z.string().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  lender: z.object({ name: z.string(), branch: z.string().nullable() }).nullable(),
});

export type GroupLedgerModel = z.infer<typeof groupLedgerModel>;

// the heads a ledger the admin adds can sit under: all six (a profit or loss ledger counts in the worked-out result)
export const customHeadModel = z.enum(["asset", "liability", "income", "expense", "profit", "loss"]);

// names are stored in lowercase; screens start each word with a capital. Never a bank's name (a bank is a bank
// account or a lender, not a plain ledger)
export const ledgerNameModel = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(150)
  .refine((n) => !isBankName(n), { message: "A bank can't be a plain ledger." });

// a ledger the admin adds under a head; its opening balance is set on the Opening balances page. Never under Asset:
// every asset comes with details of its own (a bank account, a party, a fixed asset), made where those are asked
export const createLedgerInputModel = z
  .object({
    head: customHeadModel,
    name: ledgerNameModel,
  })
  .refine((l) => l.head !== "asset", { message: "An asset is added where its details are asked, not as a plain ledger.", path: ["head"] });

export type CreateLedgerInputModel = z.input<typeof createLedgerInputModel>;

// a new name for a ledger the admin added; an expense head (built-in ones too) can change its TDS
// a ledger the admin added: its name and (left out: unchanged; null: none) its Balance, the opening balance on 1 April.
// TDS is never picked: only built-in heads carry it (see BUILT_IN_TDS)
export const updateLedgerInputModel = z.object({
  id: idModel,
  name: ledgerNameModel,
  openingBalance: z.object({ amount: amountModel, side: sideModel }).nullable().optional(),
});

export type UpdateLedgerInputModel = z.infer<typeof updateLedgerInputModel>;

export const setLedgerActiveInputModel = z.object({ id: idModel, isActive: z.boolean() });

export type SetLedgerActiveInputModel = z.infer<typeof setLedgerActiveInputModel>;

// whether a ledger can be deleted, and if not why: a built-in one (Cash, GST, Capital ...) never; one with transactions
// (its opening balance aside) never; one whose party, bank account or lender still has orders, dues, a godown, salary,
// a login or other records never
export const ledgerDeletableModel = z.object({
  ok: z.boolean(),
  reason: z.enum(["builtIn", "entries", "orders", "dues", "godown", "salary", "login", "records"]).nullable(),
});

export type LedgerDeletableModel = z.infer<typeof ledgerDeletableModel>;

// the ledgers a receipt can come from or a payment go to: every active one but cash and the bank accounts (a payment
// also leaves out employees and Drawings, which have their own pages)
// what money comes in for: a customer's payment, a loan received or a loan repaid to us (all three credit the party's
// own ledger), the owner putting money in (Capital), or other income (scrap sale, insurance claim, interest). A receipt keeps which it was
export const receiptKindModel = z.enum(["customer", "loanTaken", "loanReturned", "interestReceived", "capital", "otherIncome"]);

export type ReceiptKind = z.infer<typeof receiptKindModel>;

// built-in ledgers that only their own screens post to (a sale, a purchase, their returns, salary, a bad debt written
// off on Dues, a discount given with a sale or receipt), never a receipt or payment: no money moves for them by itself
// the sub-groups a party's ledger can sit in (a landlord's Rent payable aside, which its own pages use)
export const PARTY_MASTERS = ["debtors", "creditors", "parties", "lenders", "agents", "employees"];

// who a sale can be made to: any party we deal with (customers, suppliers, both, Others, agents, employees), never a
// landlord or a lender. Selling to them never changes what they are to us
export const BUYER_MASTERS = ["debtors", "creditors", "parties", "agents", "employees"];

// who a supplier payment can go to: any party we deal with (suppliers, customers, both, Others, agents), never an
// employee (salary has its own screen), a landlord or a lender
export const SELLER_MASTERS = ["debtors", "creditors", "parties", "agents"];

// Round off too: only the paise a tax payment is rounded by go there, never picked as an expense
export const OWN_SCREEN_LEDGERS = ["sale", "purchase", "saleReturn", "purchaseReturn", "salary", "badDebts", "discountGiven", "interestPaid", "roundOff"];

// whether a journal entry (Others) can use a ledger: our own heads and every entity's (a party, landlord, lender or
// employee). Never cash or a bank account (their own pages move money), never one only its own page posts to, nor
// Drawings (its own page)
// one the Others form lists: a ledger, and whether its party is a transporter
// (with the party behind it, as a payment's list shows them: names, types, phone and town)
// (`owedDues`: a party's open dues with us, sales and loans we gave, oldest first: its day and what's left; a bad
// debt's credit reads them)
export const journalLedgerModel = ledgerSummaryModel.extend({
  transporter: z.boolean(),
  party: z.lazy(() => pickedPartyModel).nullable(),
  owedDues: z.array(z.object({ day: z.string(), left: z.number() })),
});

export type JournalLedgerModel = z.infer<typeof journalLedgerModel>;

export function fitsJournal(l: { masterKey: string | null; key: string | null; referenceId: string | null }) {
  if (l.masterKey === "bank") return false;
  // (Bad debts: only Others posts to it, a party's dues written off)
  return l.key === null || l.key === "badDebts" || !(OWN_SCREEN_LEDGERS.includes(l.key) || l.key === "cash" || l.key === "drawings");
}

// the kinds that come from a party (its own ledger, whatever its type); a loan returned and its interest come from the
// party of the loan picked
export const PARTY_RECEIPT_KINDS: ReceiptKind[] = ["customer", "loanTaken", "loanReturned", "interestReceived"];

// the kinds that name a loan instead of a ledger: the loan given back, or the interest on it
export const LOAN_RECEIPT_KINDS: ReceiptKind[] = ["loanReturned", "interestReceived"];

// whether a ledger can take money in for a kind: a party's ledger for a payment or a loan; Capital for capital; any
// income head of our own for other income
export function fitsReceiptKind(kind: ReceiptKind, l: { head: string; masterKey: string | null; key: string | null; referenceId: string | null; bankLender: boolean }) {
  // (a bank's or NBFC's ledger sits in Lenders too, but is never a party's)
  const party = PARTY_MASTERS.includes(l.masterKey ?? "") && !l.bankLender;
  // a loan received can come from a bank or NBFC
  if (kind === "loanTaken" && l.bankLender) return true;
  // money from someone buying from us: anyone a sale can be made to (a supplier, an employee… too)
  if (kind === "customer") return BUYER_MASTERS.includes(l.masterKey ?? "");
  if (PARTY_RECEIPT_KINDS.includes(kind)) return party;
  if (l.masterKey !== null || l.referenceId !== null || (l.key !== null && OWN_SCREEN_LEDGERS.includes(l.key))) return false;
  if (kind === "capital") return l.key === "capital";
  // (never Trading, which goods drawn post to on their own screen, nor Interest received, a receipt kind of its own)
  return kind === "otherIncome" && l.head === "income" && l.key !== "trading" && l.key !== "interestReceived";
}

// what a payment can be for: a supplier, a loan we repay, the interest on one, a loan we give, an expense, a tax
export const paymentKindModel = z.enum(["supplier", "loanRepaid", "interestPaid", "loanGiven", "expense", "taxPaid"]);

export type PaymentKind = z.infer<typeof paymentKindModel>;

// the payment kinds that go to a party's ledger
export const PARTY_PAYMENT_KINDS: PaymentKind[] = ["supplier", "loanRepaid", "interestPaid", "loanGiven"];

// the kinds that name a loan instead of a ledger: the loan we repay, or the interest on it
export const LOAN_PAYMENT_KINDS: PaymentKind[] = ["loanRepaid", "interestPaid"];

// the built-in ledgers a tax is paid into: TDS we deducted, TCS, output GST and reverse-charge GST
export const TAX_LEDGERS = ["tdsPayable", "tcs", "outputCgst", "outputSgst", "outputIgst", "rcmCgstPayable", "rcmSgstPayable", "rcmIgstPayable"];

// whether a ledger can take money paid out for a kind: a party's ledger for a supplier or a loan; a tax
// ledger for a tax; any expense head of our own (not salary, purchase or a sale return) for an expense
export function fitsPaymentKind(kind: PaymentKind, l: { head: string; masterKey: string | null; key: string | null; referenceId: string | null; bankLender: boolean }) {
  // (a bank's or NBFC's ledger sits in Lenders too, but is never a party's)
  const party = PARTY_MASTERS.includes(l.masterKey ?? "") && !l.bankLender;
  // a loan from a bank or NBFC, and its interest, go to that lender
  if (LOAN_PAYMENT_KINDS.includes(kind) && l.bankLender) return true;
  // money to someone we buy from: any party but an employee, a landlord or a lender (a customer too)
  if (kind === "supplier") return SELLER_MASTERS.includes(l.masterKey ?? "");
  if (PARTY_PAYMENT_KINDS.includes(kind)) return party;
  if (kind === "taxPaid") return l.key !== null && TAX_LEDGERS.includes(l.key);
  if (l.masterKey !== null || l.referenceId !== null || (l.key !== null && OWN_SCREEN_LEDGERS.includes(l.key))) return false;
  return l.head === "expense";
}

// what a receipt can come from or a payment go to: the ones used last, or those matching what's typed (a party's
// name, short name or phone); a receipt narrowed to one kind
export const pickLedgersInputModel = z.object({
  purpose: z.enum(["receipt", "payment"]),
  receiptKind: receiptKindModel.nullable().default(null),
  paymentKind: paymentKindModel.nullable().default(null),
  // who an expense was paid to, not customers or suppliers: for rent the landlords, otherwise (a transporter, a broker)
  // parties with no sale or purchase
  // (or "employee": the salary form's search, the ledgers in Employees; "buyer": a sale's customer search, BUYER_MASTERS)
  payee: z.enum(["other", "employee", "buyer"]).nullable().default(null),
  search: z.string().trim().max(60).default(""),
  // one party's own ledger only (a sale order's customer, picked for its dispatch): the search is left aside
  partyId: z.string().uuid().nullable().default(null),
});

export type PickLedgersInputModel = z.infer<typeof pickLedgersInputModel>;

// the party behind a ledger, so a pick shows who it is: full and short name, phone, town (its default address) and
// type (null until its first sale or purchase)
export const pickedPartyModel = z.object({
  name: z.string(),
  shortName: z.string().nullable(),
  phone: z.string().nullable(),
  city: z.string().nullable(),
  // what it is to us (any of customer, supplier, landlord, lender, agent)
  types: z.array(z.enum(["customer", "supplier", "employee", "landlord", "lender", "agent"])),
  // what they're paid on, for a payment's UPI QR
  upiIds: z.array(z.string()),
  // whether a PAN is saved (a sale asks for one when the customer deducted TDS and has none)
  hasPan: z.boolean(),
});

export type PickedPartyModel = z.infer<typeof pickedPartyModel>;

// a ledger to pick: its party when it has one; its balance only for the admin (staff see
// one only of a customer they're selling to, see customerBalance)
export const pickedLedgerModel = ledgerSummaryModel.extend({ balance: ledgerBalanceModel.nullable(), party: pickedPartyModel.nullable() });

export type PickedLedgerModel = z.infer<typeof pickedLedgerModel>;

// who is saving
export type ActorModel = { id: string; name: string };

// the Trial balance: every ledger with a balance today (post-dated entries left out), a party's with its full name
// (as a ledger's particulars show it), and each side's total
export const trialBalanceModel = z.object({
  rows: z.array(ledgerSummaryModel.extend({ partyName: z.string().nullable() })),
  debit: z.number(),
  credit: z.number(),
});

export type TrialBalanceModel = z.infer<typeof trialBalanceModel>;
