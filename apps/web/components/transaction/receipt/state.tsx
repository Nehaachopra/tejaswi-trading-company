"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useId, useRef, useState } from "react";

import { dayInWords } from "~/components/ui/date-input";
import { bankNameIn } from "~/lib/bank-names";

import { type QrItem } from "../shared/qr-spot";
import { type NewUpi } from "../shared/new-upi-rows";
import { type GridPlace } from "../shared/split-grid";
import { rupees, titleCase } from "~/lib/format";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { usePickableLedgers } from "~/providers/accounts";
import { useOpenLoansOf } from "~/providers/dues";
import { useLoansGiven, useReceipt } from "~/providers/receipt";
import { type ReceiptForEdit } from "~/providers/receipt-edit";
import {
  appOfUpi,
  type BankMode,
  gstOutOf,
  SCRAP_GST,
  type UpiApp,
  upiFormatOk,
  upiProblem,
} from "@repo/trpc/client";

import { indiaDay } from "../../account/balance";
import { useLedgerName } from "../../account/ledger-name";
import { useSameNameConfirm } from "../../account/party/same-name";
import {
  draftInput as partyInput,
  draftOk as partyOk,
  emptyDraft as emptyParty,
  type PartyDraft,
} from "../../account/party/party-fields";
import {
  type BankLender,
  emptyLender,
  lenderInput,
  type LenderDraft,
  ACCOUNT_RE,
  lenderChosen,
} from "../loans/lender-fields";
import { type PendingEntity } from "../other/pending-entity";
import { emptyLoan, type LoanDraft, loanInput, loanProblems } from "../loans/loan-terms";
import { type HeldLoanTerms } from "../loans/loan-terms-edit";
import { useOldLoan } from "../loans/old-loan-form";
import { type LedgerChoice, type ReceiptKind } from "../pickers/ledger-picker";
import { usePhoneMatches } from "../pickers/party-finder";
import { refOkFor } from "../shared/bank-mode";
import { asBalanceParts, balanceNowOf, balanceSeen } from "../shared/balance-moved";
import { earliestDay } from "../shared/form-basics";
import { type HeldPartyEdit } from "../../account/party/party-sheet";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type SummaryItem } from "../shared/entry-frame";
import {
  isParty,
  type Lender,
  type Loan,
  LOAN_KINDS,
  momentOf,
  type MorePart,
  PARTY_KINDS,
  type Step,
  TDS_RATE,
  tdsOn,
} from "./shared";

let morePartKeys = 0;

// a loan received's lender's details changed in an edit, kept till its Save: a person's (name and phone as saved), or a
// bank's or NBFC's (its name as saved)
export type HeldLenderEdits = {
  partyEdit: HeldPartyEdit["input"] | null;
  lenderEdit: { id: string; name: string; branch: string; pan: string } | null;
  // a loan received's new amount: only the difference, into cash and the banks or paid back out of them
  moved: {
    total: number;
    back: boolean;
    cashAmount: number;
    bankParts: { bankDetailsId: string; amount: number; mode: BankMode; referenceNumber: string | null }[];
    lenderUpiId: string | null;
  } | null;
};

// a saved receipt being edited (from History): the receipt as saved, and its own save over it
export type ReceiptEdit = {
  saved: ReceiptForEdit;
  // (`held`: a loan received's lender's details changed in the edit, saved with it)
  save: (input: Parameters<ReturnType<typeof useReceipt>["saveReceipt"]>[0], held: HeldLenderEdits) => Promise<unknown>;
  saving: boolean;
  done: boolean;
  // reopened after someone else's edit: what was typed here that stays (the rest as saved now)
  typed?: ReceiptTyped;
};

// what an edit form keeps of its own when it reopens on someone else's edit
export type ReceiptTyped = Partial<{ day: string; amount: string; remarks: string; cashRef: string }>;

// an effect for a change only: it skips the first render, so what an edit starts from isn't wiped as the form opens
// (for a new receipt nothing is there yet, so skipping it changes nothing). It runs only when a dep's value really
// differs from the last seen, so React running effects twice as the form opens never counts as a change
function useOnChange(effect: () => void, deps: unknown[]) {
  const last = useRef(deps);
  useEffect(() => {
    const changed = deps.some((d, i) => !Object.is(d, last.current[i]));
    last.current = deps;
    if (changed) effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the deps are the caller's
  }, deps);
}

// what an edit starts from: the saved answers, in the form's own shapes
function seedOf(e: ReceiptEdit | undefined) {
  if (!e) return null;
  const s = e.saved;
  const into: "cash" | "bank" | "both" = s.banks.length === 0 ? "cash" : s.cashAmount > 0 ? "both" : "bank";
  // a customer's and interest's amount is before the TDS they deducted; anyone else's is what came in
  const typed =
    s.receivedFor === "customer" || s.receivedFor === "interestReceived"
      ? Math.round((s.amount + s.tdsAmount) * 100) / 100
      : s.amount;
  const lt = s.loanTerms;
  // (a loan received: the money already in stays as saved, the Source table holds only what moves now)
  const moneyStays = s.receivedFor === "loanTaken";
  return {
    into,
    gridTexts: moneyStays ? {} : {
      // (all cash: its one card holds all of it)
      ...(into === "both" ? { cash: String(s.cashAmount) } : into === "cash" ? { cash: String(s.amount) } : {}),
      ...Object.fromEntries(s.banks.map((b) => [b.bankDetailsId, String(b.amount)])),
    } as Record<string, string>,
    gridModes: (moneyStays ? {} : Object.fromEntries(s.banks.map((b) => [b.bankDetailsId, b.mode]))) as Record<string, BankMode | null>,
    refs: (moneyStays ? {} : Object.fromEntries(
      s.banks.filter((b) => b.mode && b.referenceNumber).map((b) => [b.bankDetailsId, { mode: b.mode!, text: b.referenceNumber! }]),
    )) as Record<string, { mode: BankMode; text: string }>,
    // (a loan received's Want to receive: never filled in, always typed; anyone else's stays as saved)
    amount: e.typed?.amount ?? (s.receivedFor === "loanTaken" ? "" : String(typed)),
    from: s.from ? ({ kind: "ledger", ledger: s.from } as LedgerChoice) : null,
    buyer: s.buyer ? ({ kind: "ledger", ledger: s.buyer } as LedgerChoice) : null,
    lender: (s.receivedFor === "loanTaken" ? (s.lender ? s.lender.lender.type : "individual") : null) as Lender | null,
    bankLender: s.lender
      ? {
          ...emptyLender(),
          picked: s.lender.lender,
          account: s.lender.loanAccountNumber,
          emi: s.lender.emiAmount != null ? String(s.lender.emiAmount) : "",
        }
      : emptyLender(),
    terms: lt && lt.interestRate !== null ? { rate: String(lt.interestRate), frequency: lt.frequency } : emptyLoan(),
    repayment: (lt?.emiCount != null ? "emi" : "interest") as "interest" | "emi",
    emiCount: lt?.emiCount != null ? String(lt.emiCount) : "",
    dueOn: lt?.dueOn ?? "",
    tdsOnIt: s.tdsAmount > 0,
    tdsRate: s.tdsRate !== null ? String(s.tdsRate) : "",
    day: e.typed?.day ?? indiaDay(s.dateTime),
  };
}

// a loan received refused because what we owe the person on their loans grew meanwhile: the server's message starts
// with this, then the loan due now. Null for any other failure
const LOAN_DUE_CHANGED = "LOAN_DUE_CHANGED:";
function loanDueNowOf(err: unknown): number | null {
  const message = (err as { message?: string }).message ?? "";
  return message.startsWith(LOAN_DUE_CHANGED) ? Number(message.slice(LOAN_DUE_CHANGED.length)) : null;
}

// an edit's loan received below what's been repaid on it (repaid meanwhile, elsewhere): the server says how much
const BELOW_REPAID = "BELOW_REPAID:";
function repaidNowOf(err: unknown): number | null {
  const message = (err as { message?: string }).message ?? "";
  return message.startsWith(BELOW_REPAID) ? Number(message.slice(BELOW_REPAID.length)) : null;
}

// everything the receipt form holds and works out: what's typed, what the server says, and the moves between cards.
// Made once in ReceiptEntry; every card reads it with useReceiptEntry()
export function useReceiptEntryState({
  isAdmin,
  onDiscard,
  edit,
}: {
  isAdmin: boolean;
  onDiscard: () => void;
  edit?: ReceiptEdit;
}) {
  // editing: the saved receipt and what the form starts from
  const editing = !!edit;
  const ed = edit?.saved;
  const [seed] = useState(() => seedOf(edit));
  const t = useTranslations("transactions.receipt.form");
  const tr = useTranslations("transactions.receipt");
  const tk = useTranslations("transactions.receipt.kinds");
  // words both forms use: the bank, its accounts and how money moved
  const tpf = useTranslations("transactions.payment.form");
  const tc = useTranslations("transactions.chat");
  const tl = useTranslations("transactions.loan");
  const tol = useTranslations("transactions.other.loan");
  const locale = useLocale();
  const nameOf = useLedgerName();
  const sameName = useSameNameConfirm();
  const router = useRouter();
  const tdsLabel = useId();
  // the bank accounts, what cash and each account hold today (null for staff), and the save
  const {
    banks,
    sources: sourcesNow,
    loading,
    loadFailed,
    retryLoad,
    saveReceipt,
    saving: newSaving,
    saved: newSaved,
  } = useReceipt();
  const creating = edit ? edit.saving : newSaving;
  const saved = edit ? edit.done : newSaved;
  // editing: cash and each account hold what they do today less what this receipt put into them
  const sources =
    ed && sourcesNow
      ? {
          ...sourcesNow,
          cash: sourcesNow.cash === null ? null : Math.round((sourcesNow.cash - ed.cashAmount) * 100) / 100,
          banks: sourcesNow.banks.map((b) => {
            const own = ed.banks.find((x) => x.bankDetailsId === b.id)?.amount ?? 0;
            return { ...b, available: b.available === null ? null : Math.round((b.available - own) * 100) / 100 };
          }),
        }
      : sourcesNow;

  // the answers
  const [kind, setKind] = useState<ReceiptKind | null>(ed?.receivedFor ?? null);
  // capital: the Capital ledger's balance loaded as soon as it's picked, so the Amount stage's Capital breakup is
  // there when it opens (the admin only: staff see no balances)
  usePickableLedgers({ purpose: "receipt", receiptKind: "capital" }, isAdmin && kind === "capital");
  const [fromPicked, setFrom] = useState<LedgerChoice>(seed?.from ?? null);
  // editing: the ledger it came from shows its balance as it was before this receipt, however it's picked
  const from: LedgerChoice = ((c) => {
    if (!ed?.from || c?.kind !== "ledger" || c.ledger.id !== ed.from.id || !c.ledger.balance) return c;
    const today = c.ledger.balance.today;
    const signed = Math.round(((today.side === "debit" ? 1 : -1) * today.amount - ed.fromEffect) * 100) / 100;
    return {
      kind: "ledger",
      ledger: {
        ...c.ledger,
        balance: { ...c.ledger.balance, today: { ...today, amount: Math.abs(signed), side: signed < 0 ? "credit" : "debit" } },
      },
    };
  })(fromPicked);
  // the party picked, as one key that holds through Change (which empties the pick for a moment) and through the same
  // one's details being edited: it moves only when another party is picked
  const partyKey = fromPicked?.kind === "ledger" ? fromPicked.ledger.id : (fromPicked?.kind ?? null);
  const [partyNow, setPartyNow] = useState(partyKey);
  if (partyKey !== null && partyKey !== partyNow) setPartyNow(partyKey);
  // a scrap sale: the party who bought it, picked under Scrap sale, or a new one's details
  const [buyer, setBuyer] = useState<LedgerChoice>(seed?.buyer ?? null);
  const [buyerDraft, setBuyerDraft] = useState<PartyDraft>(() => emptyParty());
  const [newParty, setNewParty] = useState<PartyDraft>(() => emptyParty());
  const [lender, setLender] = useState<Lender | null>(seed?.lender ?? null);
  const [bankLender, setBankLender] = useState<LenderDraft>(() => seed?.bankLender ?? emptyLender());
  // a loan received: a new bank or NBFC, or a new individual (a party), added in Others' own popup; kept as typed (Edit
  // opens the popup again with it) and made only when the receipt is saved
  const [pendingLender, setPendingLender] = useState<PendingEntity | null>(null);
  const [pendingParty, setPendingParty] = useState<PendingEntity | null>(null);
  // the open loan picked from the list (see `loan` below: an old one being added instead, and the changes held)
  const [pickedLoan, setLoan] = useState<Loan | null>(ed?.loan ?? null);
  const [terms, setTerms] = useState<LoanDraft>(() => seed?.terms ?? emptyLoan());
  const [dueOn, setDueOn] = useState(seed?.dueOn ?? "");
  // a bank's or NBFC's loan: paid back with interest and repayments, or a number of EMIs (its EMI amount kept with the
  // lender, as the lender's loan has it)
  const [repayment, setRepayment] = useState<"interest" | "emi" | null>(seed?.repayment ?? null);
  const [emiCount, setEmiCount] = useState(seed?.emiCount ?? "");
  const [amount, setAmount] = useState(seed?.amount ?? "");
  const [tdsOnIt, setTdsOnIt] = useState(seed?.tdsOnIt ?? false);
  const [tdsRate, setTdsRate] = useState(seed?.tdsRate ?? "");
  // where it came into: cash, the bank, or cash and the bank together
  const [into, setInto] = useState<"cash" | "bank" | "both" | null>(seed?.into ?? null);
  const [bankId, setBankId] = useState<string | null>(null);
  // into both: the cash part (the bank takes the rest), and which part's field is being typed in with the bank's as
  // typed (the cash part is kept; the bank's follows)
  const [cashPart, setCashPart] = useState("");
  const [partTyping, setPartTyping] = useState<"cash" | "bank" | null>(null);
  const [bankTyped, setBankTyped] = useState("");
  // how the first account's part came in
  const [bankMode, setBankMode] = useState<BankMode | null>(null);
  // more accounts after the first, each with what came in and how; the first account takes the rest
  const [moreParts, setMoreParts] = useState<MorePart[]>([]);
  const [firstAmount, setFirstAmount] = useState("");
  // a UPI ID typed for an account with none, for its QR (by account; added to it with the receipt), and the boxes left
  // (their mistakes show then, not while the handle is still being typed)
  const [ourUpis, setOurUpis] = useState<Record<string, string>>({});
  const [ourUpisLeft, setOurUpisLeft] = useState<string[]>([]);
  // the app each typed UPI ID is in (by account): picked, or picked by itself from a known handle (@ybl → PhonePe)
  const [ourUpiApps, setOurUpiApps] = useState<Record<string, UpiApp | null>>({});
  // the account whose typed UPI ID is being changed (the pen above its QR brings its box back)
  const [ourUpiEditing, setOurUpiEditing] = useState<string | null>(null);
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  // Bank picked: the accounts' list opens by itself (back to 0 once an account is picked, so it doesn't open again)
  const [accountsOpen, setAccountsOpen] = useState(0);
  // the account cards folded to their one-line summary (by key; the first is "first")
  const [foldedCards, setFoldedCards] = useState<string[]>([]);
  const setMorePart = (key: string, patch: Partial<MorePart>) =>
    setMoreParts((all) => all.map((m) => (m.key === key ? { ...m, ...patch } : m)));
  const [day, setDay] = useState(() => seed?.day ?? indiaDay(new Date()));
  // the days it can be dated: an edit within its own month; a new one today or before (staff a few days back)
  const dayMin = ed?.dayMin ?? earliestDay(isAdmin) ?? "";
  const dayMax = ed?.dayMax ?? indiaDay(new Date());
  // each bank account's UTR or cheque number (by card key; the first is "first"), with how it came in when typed: one
  // typed for another way is dropped. A box left shows what's wrong with it
  const [refs, setRefs] = useState<Record<string, { mode: BankMode; text: string }>>(seed?.refs ?? {});
  const [refLeft, setRefLeft] = useState<string[]>([]);
  // the cash part's own reference (a bill or voucher number)
  const [cashRef, setCashRef] = useState(edit?.typed?.cashRef ?? ed?.cashReferenceNumber ?? "");
  const [remarks, setRemarks] = useState(edit?.typed?.remarks ?? ed?.remarks ?? "");
  // the amount's breakdown, opened from the arrow beside its field
  // interest received: the months it's for, or what was typed in from a statement instead
  const [interestMonths, setInterestMonths] = useState("12");
  // (an edited interest receipt starts with what was received, as typed)
  const [interestTyped, setInterestTyped] = useState<string | null>(
    ed?.receivedFor === "interestReceived" && seed ? seed.amount : null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  // Save refused because the customer's balance changed meanwhile (another sale or receipt of theirs saved first): it
  // before and now (₹, owed +, advance −), told in an alert before going back to Amount
  const [balanceMoved, setBalanceMoved] = useState<{ was: number; now: number } | null>(null);
  // Save refused because what we owe the person on their loans grew meanwhile (another loan of theirs saved first): it
  // before and now, told in an alert before going back to Amount
  const [loanDueMoved, setLoanDueMoved] = useState<{ was: number; now: number } | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  // the red marks clear once anything on the amount card changes; they come back only on the next tap
  useEffect(() => setTried(false), [amount, into, bankId, bankMode, cashPart, moreParts]);
  // another place starts with the first account alone
  useOnChange(() => setMoreParts([]), [into]);
  // the picked party, lender or ledger being changed right here
  const [editingFrom, setEditingFrom] = useState(false);
  // an edit: a loan received's lender's details changed here, kept till Save (a person's, or a bank's or NBFC's)
  const [partyEdit, setPartyEdit] = useState<HeldPartyEdit | null>(null);
  const [lenderEdit, setLenderEdit] = useState<HeldLenderEdits["lenderEdit"]>(null);
  const fromLedgerId = from?.kind === "ledger" ? from.ledger.id : null;
  useEffect(() => setEditingFrom(false), [kind, fromLedgerId, pickedLoan?.id]);
  // loans' new terms (Edit loan terms), by loan, kept till Save (interest received: the picked loan's; a loan repaid:
  // any of the borrower's)
  const [termsEdits, setTermsEdits] = useState<Record<string, HeldLoanTerms>>({});
  // a loan repaid: the borrower, picked as who it came from (a party), whose open loans it settles oldest first; an
  // edit keeps its borrower
  const borrowerId =
    kind === "loanReturned" && fromPicked?.kind === "ledger" ? (fromPicked.ledger.referenceId ?? null) : null;
  // a scrap sale: Scrap sale picked as the ledger; another ledger asks for no buyer
  const scrap = from?.kind === "ledger" && from.ledger.key === "scrapSale";
  // the buyer starts again for another ledger or another kind; Change on the ledger and Scrap sale picked again keeps
  // a buyer already filled in
  // (an edit starts with its saved buyer's ledger seen, so the buyer stays)
  const buyerLedger = useRef<string | null>(seed?.from?.kind === "ledger" ? seed.from.ledger.id : null);
  useEffect(() => {
    if (fromLedgerId === null || fromLedgerId === buyerLedger.current) return;
    buyerLedger.current = fromLedgerId;
    setBuyer(null);
    setBuyerDraft(emptyParty());
  }, [fromLedgerId]);
  useOnChange(() => {
    buyerLedger.current = null;
    setBuyer(null);
    setBuyerDraft(emptyParty());
  }, [kind]);
  // a new buyer's phone someone already has: they're used instead, or the phone is changed
  const buyerPhoneMatches = usePhoneMatches(buyerDraft.phone, "customer");
  const buyerMatched =
    buyer?.kind === "party" && buyerPhoneMatches.length > 0 ? buyerPhoneMatches[0]! : null;
  const [loanSearch, setLoanSearch] = useState("");
  // an old loan given being added in the card (made only with the receipt)
  const [addingOldLoan, setAddingOldLoan] = useState(false);

  // what's typed, worked out (a customer's: Receive, before any TDS they deducted; see `value` below)
  const typed = Number(amount) || 0;
  const bank = banks?.find((b) => b.id === bankId);
  const cashHeld = sources?.cash ?? null;
  const bankHeld = (id: string) => sources?.banks.find((b) => b.id === id)?.available ?? null;
  const allBanks = sources?.banks ?? [];
  const banksHeld =
    allBanks.length > 0 && allBanks.every((b) => b.available !== null)
      ? allBanks.reduce((sum, b) => sum + (b.available ?? 0), 0)
      : null;
  const loanOf = kind !== null && LOAN_KINDS.includes(kind);
  // an old loan we gave, being added: who on Received from, the rest on Loan terms; made only with the receipt
  const oldLoan = useOldLoan(true);
  const oldLoanOn = loanOf && addingOldLoan;
  // another loan, another person or an old loan started or left: the details and terms held for the one before go
  // (an edit keeps its loan, so what it holds stays)
  const oldWhoId = oldLoan.who?.kind === "ledger" ? oldLoan.who.ledger.id : null;
  useOnChange(() => {
    if (editing) return;
    setPartyEdit(null);
    setTermsEdits({});
  }, [kind, pickedLoan?.id, borrowerId, addingOldLoan, oldWhoId]);
  // the loan as the rest of the form reads it: an old one being added, as typed (once who and its terms are done), or
  // the one picked; with its new terms and the person's new name, held till Save
  const oldWho = oldLoan.who;
  const oldLoanDraft: Loan | null =
    oldLoanOn && oldLoan.whoDone && oldLoan.termsDone
      ? {
          id: "old",
          kind: "loanGiven",
          partyId: oldWho?.kind === "ledger" ? (oldWho.ledger.referenceId ?? "") : "",
          partyName: oldWho?.kind === "ledger" ? (oldWho.ledger.party?.name ?? oldWho.ledger.name) : oldLoan.newParty.name,
          partyPhone: oldWho?.kind === "ledger" ? (oldWho.ledger.party?.phone ?? null) : oldLoan.newParty.phone || null,
          lenderId: null,
          branch: null,
          loanAccountNumber: null,
          emiAmount: null,
          emiCount: null,
          transactionId: "",
          assignedId: "",
          dated: new Date(`${oldLoan.dated}T00:00:00+05:30`).toISOString(),
          old: true,
          amount: oldLoan.value,
          left: oldLoan.value,
          dueOn: oldLoan.dueOn || null,
          overdue: false,
          lenderType: null,
          interestRate: Number(oldLoan.terms.rate),
          frequency: oldLoan.terms.frequency,
        }
      : null;
  const fromParty = kind !== null && PARTY_KINDS.includes(kind);
  const { loans, loansLoading, loansFailed, retryLoans } = useLoansGiven(loanOf);
  // a loan's new terms and its person's new name, held till Save, as the form shows it
  const withHeld = (l: Loan): Loan => ({
    ...l,
    ...(termsEdits[l.id] ?? {}),
    ...(partyEdit && partyEdit.input.id === l.partyId ? { partyName: partyEdit.draft.name } : {}),
  });
  // a loan repaid: the borrower's open loans, oldest first (an edit: as they stood before this receipt), with an old
  // one being added among them by its day; the borrower an old loan names (someone already saved) or the one picked
  const repaid = kind === "loanReturned";
  const repaidPartyId = repaid
    ? oldLoanOn
      ? oldWho?.kind === "ledger"
        ? (oldWho.ledger.referenceId ?? null)
        : null
      : borrowerId
    : null;
  const { loans: editLoans } = useOpenLoansOf(
    { kind: "loanGiven", partyId: repaidPartyId, besides: ed?.transactionId ?? null },
    editing && repaid && repaidPartyId !== null,
  );
  const borrowerLoans: Loan[] = repaid
    ? [
        ...((editing ? editLoans : loans) ?? [])
          .filter((l) => repaidPartyId !== null && l.partyId === repaidPartyId)
          .map(withHeld),
        ...(oldLoanDraft ? [oldLoanDraft] : []),
      ].sort((a, b) => new Date(a.dated).getTime() - new Date(b.dated).getTime())
    : [];
  const borrowerDue = Math.round(borrowerLoans.reduce((sum, l) => sum + l.left, 0) * 100) / 100;
  // the loan as the rest of the form reads it. Interest received: the one picked (or an old one being added, as
  // typed, once who and its terms are done). A loan repaid: the borrower as one loan, all they owe on their loans as
  // what's left (an old one being added counts once it's typed)
  const loan: Loan | null = repaid
    ? borrowerLoans.length > 0 && (!oldLoanOn || oldLoanDraft !== null)
      ? { ...borrowerLoans[0]!, id: `borrower-${repaidPartyId ?? "new"}`, amount: borrowerDue, left: borrowerDue }
      : null
    : oldLoanOn
      ? oldLoanDraft
      : pickedLoan && withHeld(pickedLoan);
  // a loan we took from a bank or NBFC: the lender's details instead of a party's, and only into a bank account
  const bankLoan: BankLender | null =
    kind === "loanTaken" && (lender === "bank" || lender === "nbfc") ? lender : null;
  // a bank's or NBFC's loan paid back in EMIs
  const emiLoan = bankLoan !== null && repayment === "emi";
  // a loan received from a person picked: what we still owe them on their open loans before this one (a new person, a
  // bank's or NBFC's: nothing). Asked about at Next on the Amount, and checked again by the server on Save
  const lenderPartyId = kind === "loanTaken" && !bankLoan && from?.kind === "ledger" ? from.ledger.referenceId : null;
  const { loans: personLoans, refresh: refreshPersonLoans } = useOpenLoansOf(
    { kind: "loanTaken", partyId: null },
    lenderPartyId !== null,
  );
  const loanDueBefore = lenderPartyId
    ? Math.round(
        (personLoans ?? [])
          .filter((d) => d.partyId === lenderPartyId && d.transactionId !== ed?.transactionId)
          .reduce((sum, d) => sum + d.left, 0) * 100,
      ) / 100
    : 0;
  // a picked bank's or NBFC's open loans: the new loan's account number can't be one of theirs (an edit: its own loan
  // left out). The save checks every loan it ever had
  const pickedLenderId = bankLoan ? (bankLender.picked?.id ?? null) : null;
  const { loans: lenderLoans } = useOpenLoansOf({ kind: "loanTaken", partyId: null }, pickedLenderId !== null);
  const accountTaken =
    pickedLenderId !== null &&
    bankLender.account.trim() !== "" &&
    (lenderLoans ?? []).some(
      (l) =>
        l.lenderId === pickedLenderId &&
        l.transactionId !== ed?.transactionId &&
        (l.loanAccountNumber ?? "").toUpperCase() === bankLender.account.trim().toUpperCase(),
    );
  const phoneMatches = usePhoneMatches(newParty.phone, "customer");
  // a new party's phone someone already has (one phone, one party): they're used instead, or the phone is changed
  const matched = from?.kind === "party" && phoneMatches.length > 0 ? phoneMatches[0]! : null;

  // TDS: a customer (a party) paying us, or a borrower paying interest, may have deducted it; they say so with the
  // switch and the law's rate is used
  const tdsCan =
    (kind === "customer" &&
      ((from?.kind === "ledger" && isParty(from.ledger)) || from?.kind === "party")) ||
    (kind === "interestReceived" && loan !== null && !loan.lenderId);
  const tdsValue = Number(tdsRate) || 0;
  const tdsBad = tdsCan && tdsOnIt && !(tdsValue > 0 && tdsValue < 100);
  // a customer's and a loan received's Amount stage is laid out as a sale's Payment: Payment's rows, and a Source table
  // beside them
  const sourceMode = kind === "customer" || kind === "loanTaken" || kind === "loanReturned";
  // the amount and where it came in can change: a new receipt's, and an edited loan received's (any other edit keeps
  // them as saved)
  const amountOpen = !editing || kind === "loanTaken";
  // an edited loan received: what's been repaid on it already, which its amount can't go below
  const loanRepaid = editing && kind === "loanTaken" ? (ed?.loanRepaid ?? 0) : 0;
  // and what's still to be paid on it today (part of what we owe them now)
  const loanLeft = editing && kind === "loanTaken" ? (ed?.loanLeft ?? 0) : 0;
  const tdsTaken = tdsCan && tdsOnIt && !tdsBad;
  // what comes into cash or the bank. A customer's amount and interest received are before TDS: To receive is what's
  // left once the TDS they deducted comes off it. Anyone else's typed figure is what came in
  const receiveTyped = kind === "customer" || kind === "interestReceived";
  const value =
    receiveTyped && tdsTaken ? Math.round(typed * (1 - tdsValue / 100) * 100) / 100 : typed;
  // an edited loan received: what came in originally stays where it went; only the difference moves now, more coming in
  // (To receive) or paid back to them (To pay), placed in the Source table. None: no Source table
  const loanEdit = editing && kind === "loanTaken";
  const loanSaved = loanEdit ? (ed?.amount ?? 0) : 0;
  const loanMove = loanEdit && value > 0 ? Math.round((value - loanSaved) * 100) / 100 : 0;
  const payingBack = loanMove < 0;
  // what the Source table places: a new receipt's whole amount, an edited loan's difference
  const sourceAmount = loanEdit ? Math.abs(loanMove) : value;
  // the TDS, as the server works it out from what came in
  const tdsAmount = tdsTaken ? tdsOn(value, tdsValue) : 0;
  useOnChange(() => {
    setTdsOnIt(false);
    setTdsRate(kind ? (TDS_RATE[kind] ?? "") : "");
  }, [kind, partyNow, loan?.id]);
  // what it settles: what came in and the TDS taken from it
  const total = Math.round((value + tdsAmount) * 100) / 100;
  // a scrap sale's GST, taken out of what came in at the law's rate (the split into CGST + SGST or IGST is the server's,
  // by the buyer's state): the price before GST and the GST
  const scrapGst =
    scrap && value > 0 ? gstOutOf(Math.round(value * 100), SCRAP_GST.rate, true) : null;

  // interest on a loan we gave: what's left at its rate for the months, or a figure typed in (then the months show --)
  const interestCalc = kind === "interestReceived" && !!loan?.interestRate;
  const interestWorked = interestCalc
    ? Math.round((loan!.left * loan!.interestRate! * Number(interestMonths)) / 12) / 100
    : 0;
  const interestDue = interestTyped !== null ? Number(interestTyped) || 0 : interestWorked;
  useOnChange(() => setInterestTyped(null), [loan?.id]);
  useEffect(() => {
    if (interestCalc) setAmount(interestDue > 0 ? String(interestDue) : "");
  }, [interestCalc, interestDue]);

  // what's still owed by the customer or on the loan given back, above the amount; picking a loan fills it in (once each,
  // so what's typed afterwards stays; picking someone else clears a figure that was filled in)
  const fromBalance = from?.kind === "ledger" ? (from.ledger.balance?.today ?? null) : null;
  const customerDue =
    kind === "customer" && fromBalance?.side === "debit" && fromBalance.amount > 0
      ? fromBalance.amount
      : null;
  const unpaid = kind === "loanReturned" ? (loan?.left ?? null) : customerDue;
  const dueShown = unpaid !== null && unpaid > 0 ? unpaid : null;
  const unpaidOf =
    kind === "loanReturned"
      ? (loan?.id ?? null)
      : dueShown !== null && from?.kind === "ledger"
        ? from.ledger.id
        : null;
  const filledFor = useRef<string | null>(ed ? (ed.loan?.id ?? ed.from?.id ?? null) : null);
  const autoFilled = useRef(false);
  const pickKey =
    kind === "loanReturned" ? (loan?.id ?? null) : from?.kind === "ledger" ? from.ledger.id : null;
  useEffect(() => {
    if (!autoFilled.current) return;
    autoFilled.current = false;
    setAmount("");
  }, [pickKey]);
  // (never a customer's or a loan repaid's: the amount is always typed)
  useEffect(() => {
    if (kind === "customer" || kind === "loanReturned") return;
    if (unpaidOf === null || unpaid === null || filledFor.current === unpaidOf || unpaid <= 0)
      return;
    filledFor.current = unpaidOf;
    setAmount(String(unpaid));
    autoFilled.current = true;
  }, [unpaidOf, unpaid]);
  // another party picked (not the same one picked again): the Amount stage starts again, empty. Clearing the amount
  // clears where it came into (see amountSeen below); the references typed go with it
  useOnChange(() => {
    autoFilled.current = false;
    setAmount("");
    setRefs({});
    setRefLeft([]);
    setCashRef("");
  }, [partyNow]);
  // what's typed or spoken replaces a figure that was filled in
  const typeAmount = (raw: string) => {
    autoFilled.current = false;
    setAmount(raw);
  };
  // a loan given back can't be more than is left on it
  const loanOver = kind === "loanReturned" && loan !== null && value > loan.left;
  // a customer paying more than they owe (or owing nothing): the rest is an advance with us. Only worked out when their
  // balance is known (staff see none); someone new owes nothing yet, so all of it is an advance
  const fromCustomer =
    kind === "customer" &&
    ((from?.kind === "ledger" && !!from.ledger.party && !!from.ledger.balance) ||
      from?.kind === "party");
  const owes = fromCustomer && fromBalance?.side === "debit" ? fromBalance.amount : 0;
  const heldAdvance = fromCustomer && fromBalance?.side === "credit" ? fromBalance.amount : 0;
  const advance = fromCustomer && total > owes ? Math.round((total - owes) * 100) / 100 : 0;

  // where it came into. Money coming in fits anywhere, so nothing is capped; a bank's loan comes into a bank only
  const canBank = (banks?.length ?? 0) > 0;
  // the two parts with cash and the bank: what's typed for cash, and the rest into the bank
  const cashValue = Number(cashPart) || 0;
  const bankValue = Math.round((value - cashValue) * 100) / 100;
  // the bank's share, what more accounts take of it, and what's left for the first account
  const bankShare = into === "bank" ? value : into === "both" ? bankValue : 0;
  const moreValue = moreParts.reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
  // more than one account: one was added. Otherwise the one account takes all of it
  const multi = moreParts.length > 0;
  const firstPart = multi ? Number(firstAmount) || 0 : bankShare;
  // what the cards still have to take of the bank's share (another account takes it)
  const firstShort = Math.max(0, Math.round((bankShare - firstPart - moreValue) * 100) / 100);
  // the accounts not used yet, for another account
  const freeBanks = (banks ?? []).filter(
    (b) => b.id !== bankId && !moreParts.some((m) => m.bankId === b.id),
  );
  // another account card, below the cards, once the first has its account and while something is still to place
  const canAddAccount =
    (into === "bank" || into === "both") &&
    !!bankId &&
    freeBanks.length > 0 &&
    moreParts.every((m) => m.bankId) &&
    (!multi || firstShort > 0) &&
    moreParts.length < 4;
  // every card has an account, an amount and how it came in, and together they take all of the bank's share
  const morePartsOk =
    firstPart > 0 &&
    firstShort === 0 &&
    moreParts.every((m) => m.bankId && Number(m.amount) > 0 && m.mode);
  // a new account card opens: the first card's amount is typed first when it was taking all of it; the cards before it
  // fold to their summary once they have one
  const addAccount = () => {
    if (!multi) {
      setFirstAmount("");
      setFoldedCards([]);
      setTimeout(() => document.getElementById("card-amount-first")?.focus(), 50);
    } else setFoldedCards(["first", ...moreParts.map((m) => m.key)]);
    setMoreParts((all) => [
      ...all,
      { key: `more-${++morePartKeys}`, bankId: null, amount: "", mode: null },
    ]);
  };
  // both parts take something
  const partsOk = into !== "both" || (cashValue > 0 && bankValue > 0);
  // Cash + Bank: the bank's part is in, so its account can follow
  const bothBankSet = into === "both" && cashPart !== "" && bankValue > 0;
  // the amount changed: where it came into starts again, nothing left over (cash or bank, the accounts, their amounts
  // and how each came in, the cash part)
  const amountSeen = useRef(value);
  useEffect(() => {
    if (amountSeen.current === value) return;
    amountSeen.current = value;
    setInto(null);
    setBankId(null);
    setBankMode(null);
    setGridModes({});
    setCashPart("");
    setBankTyped("");
    setMoreParts([]);
    setFirstAmount("");
    setFoldedCards([]);
    setGridTexts({});
  }, [value]);
  // nothing picks where it came into: once there's an amount (and typing pauses) the cards come up by themselves, as a
  // payment's, offering cash and every bank account (a bank's loan: the accounts only; with no account: cash). What's
  // typed in them says which it is: all cash, all bank, or both, settled on Next
  useEffect(() => {
    if (sourceMode || into !== null || value <= 0) return;
    const timer = setTimeout(() => setInto(canBank ? "both" : "cash"), 400);
    return () => clearTimeout(timer);
  }, [sourceMode, into, value, canBank]);
  // the first account changed: what came after it starts again (how it came in, its amount, the other cards)
  const accountSeen = useRef(bankId);
  useEffect(() => {
    if (accountSeen.current === bankId) return;
    accountSeen.current = bankId;
    setBankMode(null);
    setMoreParts([]);
    setFirstAmount("");
    setFoldedCards([]);
  }, [bankId]);

  // the bank accounts it came into, each with how: a reference box each, in its own card on the Amount card (keyed by
  // the account, so it stays with it whichever order the cards are in)
  const refAccounts =
    into === "cash" || into === null
      ? []
      : [
          { key: bankId ?? "", bankId, mode: bankMode },
          ...moreParts.map((m) => ({ key: m.bankId ?? "", bankId: m.bankId, mode: m.mode })),
        ].filter(
          (a): a is { key: string; bankId: string; mode: BankMode } =>
            a.bankId !== null && a.mode !== null,
        );
  // an account's reference as typed (empty once it came in another way), and whether it fits how it came in
  const refOf = (a: { key: string; mode: BankMode }) =>
    refs[a.key]?.mode === a.mode ? refs[a.key]!.text : "";
  const refOk = (a: { key: string; mode: BankMode }) => refOkFor(a.mode, refOf(a));

  // when each card is filled in
  const filled = value > 0 && !loanOver;
  const fromDone = loanOf
    ? oldLoanOn
      ? oldLoan.whoDone
      : loan !== null
    : kind === "loanTaken" && lender === null
      ? false
      : bankLoan
        ? // (the loan's account number is asked on Loan terms)
          lenderChosen(bankLender)
        : kind === "loanTaken" && from?.kind === "party"
          ? // (a new individual: added in the party popup)
            pendingParty !== null
          : from !== null && (from.kind !== "party" || (!matched && partyOk(newParty, true)));
  // a scrap sale's buyer, on its own card: a customer found, or a new one filled in
  const buyerDone =
    buyer?.kind === "ledger" ||
    (buyer?.kind === "party" && !buyerMatched && partyOk(buyerDraft, true));
  // by UPI into an account with no UPI ID: its UPI ID is a must (typed on its card, for the QR)
  // (the Source table's: its popup already checked it, staff refused there and the admin's UPI ID optional)
  const upisOk =
    into === "cash" ||
    sourceMode ||
    [
      { id: bankId, mode: bankMode },
      ...moreParts.map((m) => ({ id: m.bankId, mode: m.mode })),
    ].every(({ id, mode }) => mode !== "upi" || !id || upiIdsOf(id).length > 0);
  // Bank, or Cash + Bank: a box each for cash (only when it's Cash + Bank) and every bank account, what came into it
  // typed. The first account with an amount is the bank's main part (bankId, firstAmount, bankMode), the others its
  // more parts, the cash box the cash part
  const usesGrid = into === "bank" || into === "both";
  const [gridTexts, setGridTexts] = useState<Record<string, string>>(seed?.gridTexts ?? {});
  const [gridModes, setGridModes] = useState<Record<string, BankMode | null>>(seed?.gridModes ?? {});
  // (an edit that came in all cash: its cash card alone, locked as the others are)
  // (a customer's or a loan received's, a bank's or NBFC's too: cash and every account, its Source table picks among
  // them whatever it came into, or a lowered loan is paid back from)
  const gridIds =
    sourceMode && amountOpen
      ? ["cash", ...(banks ?? []).map((b) => b.id)]
      : editing && into === "cash"
      ? ["cash"]
      : [...(into === "both" ? ["cash"] : []), ...(banks ?? []).map((b) => b.id)];
  const gridPlaces: GridPlace[] = gridIds.map((id) => {
    const b = banks?.find((x) => x.id === id);
    return {
      id,
      name: id === "cash" ? tc("cash") : b ? bankNameIn(b.bankName, locale) : "",
      sub: id === "cash" ? null : `••${b?.last4 ?? ""}`,
      // (paid back, from any cash or bank account: what it really holds now, this receipt's money in it)
      held: payingBack
        ? id === "cash"
          ? (sourcesNow?.cash ?? null)
          : (sourcesNow?.banks.find((x) => x.id === id)?.available ?? null)
        : id === "cash"
          ? cashHeld
          : bankHeld(id),
      text: gridTexts[id] ?? "",
      amount: Number(gridTexts[id]) || 0,
      mode: id === "cash" ? null : (gridModes[id] ?? null),
    };
  });
  const gridTotal = Math.round(gridPlaces.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const gridAccs = gridPlaces.filter((p) => p.id !== "cash" && p.amount > 0);
  // what the grid still needs: it adds up to the amount, every account taking something says how, and Cash + Bank
  // has something in each
  const gridOk =
    !usesGrid ||
    (gridTotal === value &&
      gridAccs.length > 0 &&
      gridAccs.every((p) => p.mode !== null) &&
      (into !== "both" || (gridPlaces[0]?.amount ?? 0) > 0));
  // a customer's Source table: what it came into says which it is, all cash, all bank or both (nothing placed yet:
  // cash, until the table says otherwise)
  useEffect(() => {
    if (!sourceMode || !amountOpen || sourceAmount <= 0) return;
    const cashIn = gridPlaces.find((p) => p.id === "cash")?.amount ?? 0;
    const bankIn = Math.round((gridTotal - cashIn) * 100) / 100;
    const settled = bankIn > 0 ? (cashIn > 0 ? "both" : "bank") : "cash";
    if (into !== settled) setInto(settled);
  }, [sourceMode, amountOpen, sourceAmount, gridPlaces, gridTotal, into]);
  // and it's done once the whole amount is placed and every account taking some says how it came in
  const sourceOk =
    !sourceMode ||
    !amountOpen ||
    (gridTotal === sourceAmount && gridAccs.every((p) => p.mode !== null));
  // paid back by UPI (an edited loan lowered): the lender's UPI ID, saved on them, or else added in the + Source popup
  // as a loan received adds one of ours (UPI app, then the ID; optional), kept on them with the edit. Their QR then
  const savedLenderUpi =
    (payingBack && from?.kind === "ledger" ? (from.ledger.party?.upiIds ?? []) : [])
      .map((u) => u.toLowerCase())
      .find((u) => upiFormatOk(u)) ?? null;
  const [lenderNewUpi, setLenderNewUpi] = useState<NewUpi>({ upiId: "", app: null });
  useOnChange(() => setLenderNewUpi({ upiId: "", app: null }), [payingBack]);
  const lenderUpiShown = savedLenderUpi ?? (lenderNewUpi.upiId.trim() ? lenderNewUpi.upiId.trim().toLowerCase() : null);
  function setGridText(id: string, text: string) {
    setGridTexts((all) => ({ ...all, [id]: text }));
  }
  function setGridMode(id: string, mode: BankMode | null) {
    setGridModes((all) => ({ ...all, [id]: mode }));
  }
  // Received into changed by hand: the breakdown starts again, every card empty, nothing picked on it
  function resetGrid() {
    setGridTexts({});
    setGridModes({});
  }
  // the grid feeds what's saved: the cash part, the first account, and the more parts (kept in step: set again when
  // anything else resets them)
  const gridKey = JSON.stringify([gridAccs, gridTexts.cash ?? ""]);
  useEffect(() => {
    if (!usesGrid) return;
    const first = gridAccs[0];
    const cash = into === "both" ? (gridTexts.cash ?? "") : "";
    const more: MorePart[] = gridAccs
      .slice(1)
      .map((p) => ({ key: `acc-${p.id}`, bankId: p.id, amount: p.text, mode: p.mode }));
    if (into === "both" && cashPart !== cash) setCashPart(cash);
    if (bankId !== (first?.id ?? null)) setBankId(first?.id ?? null);
    if (firstAmount !== (first?.text ?? "")) setFirstAmount(first?.text ?? "");
    if (bankMode !== (first?.mode ?? null)) setBankMode(first?.mode ?? null);
    if (JSON.stringify(moreParts) !== JSON.stringify(more)) setMoreParts(more);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- gridKey stands for the grid's accounts and cash
  }, [usesGrid, into, gridKey, cashPart, bankId, firstAmount, bankMode, moreParts]);

  const intoDone =
    upisOk &&
    (into === "cash"
      ? true
      : (into === "bank" || into === "both") &&
        !!bank &&
        bankMode !== null &&
        partsOk &&
        (!multi || morePartsOk));
  const complete: Record<Step, boolean> = {
    kind: kind !== null,
    from: fromDone,
    buyer: buyerDone,
    // an old loan being added: its amount, date and terms; a loan taken: its terms
    terms: oldLoanOn
      ? oldLoan.termsDone
      : bankLoan !== null && (repayment === null || !ACCOUNT_RE.test(bankLender.account) || accountTaken)
        ? false
        : emiLoan
        ? Number(bankLender.emi) > 0 && Number(emiCount) > 0
        : !Object.values(loanProblems(terms)).some(Boolean) && !(dueOn !== "" && dueOn < day),
    // (an edited loan received: its money as saved, so only the difference's places count)
    amount: loanEdit
      ? value > 0 && value >= loanRepaid && sourceOk
      : value > 0 && value >= loanRepaid && !loanOver && !tdsBad && intoDone && gridOk && sourceOk && refAccounts.every(refOk),
    into: intoDone && gridOk && sourceOk,
    details: day !== "",
  };
  // the cards that apply now; one shows at a time, and Next moves on once it's filled in
  // capital has one ledger, Capital, so it asks for none
  const steps: Step[] = [
    // (an edit: what it was received for stays, so its card is left out)
    ...(editing ? [] : (["kind"] as Step[])),
    ...(kind === "capital" ? [] : (["from"] as Step[])),
    // a scrap sale: who bought it, on a card of its own after the ledger
    ...(scrap ? (["buyer"] as Step[]) : []),
    ...(kind === "loanTaken" || oldLoanOn ? (["terms"] as Step[]) : []),
    "amount",
    "details",
  ];
  // an edit opens on Received from (capital, with none: on the Amount)
  const firstStep: Step = !ed ? "kind" : ed.receivedFor === "capital" ? "amount" : "from";
  const [at, setAt] = useState<Step>(firstStep);
  // a card that no longer applies (loan terms, once it isn't a loan) gives way to the amount
  const current: Step = steps.includes(at) ? at : "amount";

  // the Amount card opens with its field ready to type in
  useEffect(() => {
    if (current === "amount")
      document.getElementById("amount-field")?.focus({ preventScroll: true });
  }, [current]);
  const index = steps.indexOf(current);
  const firstOpen = steps.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  // a summary line can go back to any card up to the first one not yet filled in
  const reachable = (s: Step) => {
    const pos = steps.indexOf(s === "into" ? "amount" : s);
    // (a card the form doesn't show, an edit's Received for, is only read)
    return pos !== -1 && pos <= (ready ? steps.length - 1 : firstOpen);
  };
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);
  // the phone's Back goes to the card before; each card moved to is remembered as a step back
  const remember = useCardHistory<Step>(firstStep, (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // a card's name: the loan's card says so, and a ledger's
  const stepName = (s: Step) =>
    s === "buyer"
      ? t("buyer")
      : s === "from" && loanOf
        ? t("steps.loan")
        : s === "from" && kind !== null && !fromParty
          ? t("steps.ledger")
          : t(`steps.${s}`);
  // what a card still needs once Next or Save was tapped; the amount card names only what's missing
  const missingOf = (s: Step) =>
    s === "amount" && value > 0 && value < loanRepaid
      ? t("missing.belowRepaid", { amount: rupees(loanRepaid) })
      : s === "terms" && accountTaken
      ? tol("accountTaken")
      : s === "amount" && sourceMode && sourceAmount > 0 && !tdsBad && gridTotal < sourceAmount
      ? t("missing.left", { amount: rupees(Math.round((sourceAmount - gridTotal) * 100) / 100) })
      : s === "amount" && sourceMode && sourceAmount > 0 && !tdsBad && !sourceOk
        ? t("missing.sourceHow")
        : s === "amount"
      ? t(
          value === 0
            ? "missing.amountEmpty"
            : into === null
              ? "missing.into"
              : "missing.amountDetails",
        )
      : t(`missing.${s}`);

  // someone new being filled in: Change, beside the card's name, goes back to searching
  const changeOf = (s: Step) =>
    // (a new individual lender, added in its popup: Change is on its card)
    s === "from" && from?.kind === "party" && kind !== "loanTaken"
      ? () => setFrom(null)
      : s === "buyer" && buyer?.kind === "party"
        ? () => setBuyer(null)
        : null;

  // what's answered so far, a line each, for the summary
  const fromName = loanOf
    ? loan && titleCase(loan.partyName)
    : bankLoan
      ? bankLender.picked
        ? titleCase(bankLender.picked.name)
        : bankLender.adding && bankLender.name.trim()
          ? titleCase(bankLender.name)
          : null
      : from?.kind === "ledger"
        ? from.ledger.party
          ? titleCase(from.ledger.party.name)
          : nameOf(from.ledger)
        : from?.kind === "new"
          ? from.name
          : from?.kind === "party"
            ? kind === "loanTaken"
              ? pendingParty && titleCase(pendingParty.name)
              : titleCase(newParty.name) || tc("newParty")
            : null;
  const accountName = (id: string | null) => {
    const b = banks?.find((x) => x.id === id);
    return b ? `${bankNameIn(b.bankName, locale)} ••${b.last4}` : null;
  };
  const summary: SummaryItem<Step>[] = [
    { key: "kind", step: "kind", heading: stepName("kind"), value: kind && tk(kind) },
    // capital: the Capital ledger it comes into, without a card of its own
    {
      key: "capital",
      step: "kind",
      heading: t("steps.ledger"),
      value: kind === "capital" ? nameOf({ key: "capital", name: "capital" }) : null,
    },
    { key: "from", step: "from", heading: stepName("from"), value: fromName },
    // a scrap sale's buyer, under its own heading
    {
      key: "buyer",
      step: "buyer",
      heading: t("buyer"),
      value: !scrap
        ? null
        : buyer?.kind === "ledger" && buyer.ledger.party
          ? titleCase(buyer.ledger.party.name)
          : buyer?.kind === "party"
            ? titleCase(buyerDraft.name) || tc("newParty")
            : null,
    },
    // what's still owed (a customer or the loan given back), under its own heading after Received from
    {
      key: "due",
      step: "from",
      heading: t("due"),
      value: fromName && dueShown !== null ? rupees(dueShown) : null,
    },
    {
      key: "terms",
      step: "terms",
      heading: stepName("terms"),
      value:
        oldLoanOn && oldLoan.value > 0
          ? [
              rupees(oldLoan.value),
              oldLoan.terms.rate !== "" ? `${oldLoan.terms.rate}% ${tc("aYear")}` : "",
              oldLoan.terms.frequency ? tl(`frequencies.${oldLoan.terms.frequency}`) : "",
            ].filter((v) => v !== "")
          : kind === "loanTaken" && terms.rate !== ""
          ? [
              `${terms.rate}% ${tc("aYear")}`,
              terms.frequency ? tl(`frequencies.${terms.frequency}`) : "",
              dueOn ? tc("dueBy", { day: dayInWords(dueOn, locale) }) : "",
            ].filter((v) => v !== "")
          : null,
    },
    {
      key: "into",
      step: "into",
      heading: stepName("into"),
      // into both or several accounts: a line each with what came in (once the parts are typed); one account with how
      // it came in
      value:
        into === "cash"
          ? { name: tc("cash"), amount: rupees(value) }
          : !bank || (into === "both" && !bothBankSet)
            ? null
            : into === "both" || multi
              ? [
                  ...(into === "both" ? [{ name: tc("cash"), amount: rupees(cashValue) }] : []),
                  { name: accountName(bankId)!, amount: rupees(firstPart) },
                  ...moreParts.flatMap((m) => {
                    const name = accountName(m.bankId);
                    return name ? [{ name, amount: rupees(Number(m.amount) || 0) }] : [];
                  }),
                ]
              : [{ name: accountName(bankId)!, amount: rupees(value) }],
    },
    {
      key: "details",
      step: "details",
      heading: stepName("details"),
      value: ((lines) => (lines.length > 0 ? lines : null))(
        [
          ...(into === "cash" || into === "both" ? [cashRef] : []),
          ...refAccounts.map(refOf),
          remarks.trim(),
        ].filter((v) => v !== ""),
      ),
    },
  ].filter(
    (l) => l.step === "into" || steps.includes(l.step as Step) || (editing && l.step === "kind"),
  ) as SummaryItem<Step>[];

  // a QR for each account by UPI with a UPI ID of ours, shown inside that account's card
  const qrItems: QrItem[] = !usesGrid
    ? []
    : gridAccs
        .filter((p) => p.mode === "upi" && upiIdsOf(p.id).length > 0)
        .map((p) => ({
          key: p.id,
          title: `${p.name} ${p.sub ?? ""}`.trim(),
          upiIds: upiIdsOf(p.id),
          payee: banks?.find((b) => b.id === p.id)?.accountHolderName ?? "",
          amount: p.amount,
          note: fromName ?? undefined,
        }));

  // leaving with something entered asks first (not after a save, which goes on to the receipt's page)
  // (an edit: once anything differs from how it opened)
  const editKey = JSON.stringify([day, gridModes, gridTexts, amount, refs, cashRef, remarks, terms, dueOn, emiCount, repayment, bankLender.account, bankLender.emi, partyEdit, lenderEdit]);
  const openedKey = useRef(editKey);
  const { dialog: leaveDialog } = useLeaveGuard(
    !saved && (editing ? editKey !== openedKey.current : value > 0 || kind !== null || remarks !== ""),
    onDiscard,
  );

  // a new card starts at the top of the page, with nothing in red yet
  function show(step: Step) {
    const to = step === "into" ? "amount" : step;
    // back to an earlier card slides in from the left
    moveCard(
      () => {
        setTried(false);
        setAt(to);
      },
      steps.indexOf(to) < index,
    );
    remember(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // an advance in it: asked once before going on ("Did you receive ₹X as advance?"); asked again if the advance changes
  const [advanceOk, setAdvanceOk] = useState<number | null>(null);
  const [askingAdvance, setAskingAdvance] = useState<((go: boolean) => void) | null>(null);
  // (never in an edit: the amount stays as saved, so its advance was answered when it was made)
  function confirmAdvance() {
    if (editing || advance <= 0 || advanceOk === advance) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingAdvance(() => (go: boolean) => {
        setAskingAdvance(null);
        if (go) setAdvanceOk(advance);
        answer(go);
      }),
    );
  }

  // a person already lending to us: asked once at Next whether this loan comes on top of what we owe them ("We already
  // owe them ₹X on loans"); asked again if that figure changes (never in an edit: answered when it was made)
  const [onTopOk, setOnTopOk] = useState<number | null>(null);
  const [askingOnTop, setAskingOnTop] = useState<((go: boolean) => void) | null>(null);
  function confirmOnTop() {
    // (an edit: only when it raises the loan, more coming in now)
    if ((editing && !(loanEdit && loanMove > 0)) || loanDueBefore <= 0 || onTopOk === loanDueBefore) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingOnTop(() => (go: boolean) => {
        setAskingOnTop(null);
        if (go) setOnTopOk(loanDueBefore);
        answer(go);
      }),
    );
  }

  // Next: on to the card after this one, once it's filled in; otherwise what's missing shows in red, at its first field
  async function next() {
    // Cash + Bank whose cards add up to the amount but all of it on one side (every rupee into the banks, or all in
    // cash): it came into that one alone, then Next goes on as usual. Adding up to the amount is all it asks
    const gridCash = gridPlaces.find((p) => p.id === "cash")?.amount ?? 0;
    if (current === "amount" && into === "both" && value > 0 && gridTotal === value) {
      const alone = gridCash === value ? "cash" : gridCash === 0 ? "bank" : null;
      if (alone) {
        nextAfterAlone.current = true;
        setCashPart("");
        setInto(alone);
        return;
      }
    }
    if (!complete[current]) return guide();
    // (an old loan's terms: Next goes on to the amount; the loan is made only with the receipt)
    // the amount leaves an advance: they say it's one before going on
    if (current === "amount" && !(await confirmAdvance())) return;
    // a loan on top of one the person already gave us: they say so before going on
    if (current === "amount" && !(await confirmOnTop())) return;
    show(steps[index + 1]!);
  }
  // once Cash + Bank has become cash or the bank alone, the Next that did it carries on
  const nextAfterAlone = useRef(false);
  useEffect(() => {
    if (!nextAfterAlone.current) return;
    nextAfterAlone.current = false;
    void next();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once the place has changed
  }, [into]);

  // someone or something picked from a list (who it came from, a loan): on to the next card once the pick has settled,
  // if that card is done (Back comes here to change it)
  const nextAfterPick = useRef(false);
  const movesOn = () => {
    nextAfterPick.current = true;
  };
  useEffect(() => {
    if (!nextAfterPick.current) return;
    nextAfterPick.current = false;
    if (complete[current]) show(steps[index + 1]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only once a pick has settled
  }, [from, loan, buyer]);

  // what's wrong with an account's typed UPI ID: not name@bank, not a UPI app's handle, or another account's; null when
  // it's fine (or nothing's typed)
  // (a known handle but not the picked app's: "wrongApp"; no app picked: "app")
  function ourUpiProblem(
    accountId: string,
  ): "bad" | "handle" | "app" | "wrongApp" | "taken" | null {
    const u = (ourUpis[accountId] ?? "").trim();
    if (u === "") return null;
    if (!upiFormatOk(u)) return "bad";
    if (appOfUpi(u) === null) return "handle";
    const app = ourUpiApps[accountId] ?? null;
    if (app === null) return "app";
    if (upiProblem(u, app) !== null) return "wrongApp";
    if (banks?.some((b) => b.id !== accountId && b.upiIds.includes(u))) return "taken";
    return null;
  }
  // an account's UPI ID for its QR: the one saved on it, or one typed here that's fine
  function upiIdsOf(accountId: string | null): string[] {
    const acc = banks?.find((b) => b.id === accountId);
    if (!acc) return [];
    if (acc.upiIds.length > 0) return acc.upiIds;
    // only the admin adds one (staff are told to ask)
    if (!isAdmin) return [];
    const u = (ourUpis[acc.id] ?? "").trim();
    return u !== "" && ourUpiProblem(acc.id) === null ? [u] : [];
  }

  // something missing: show it in red and put the cursor on its first field
  function guide() {
    setTried(true);
    setTimeout(
      () => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(),
      50,
    );
  }

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    // something still missing: back to the first card that needs it
    if (!ready) {
      setAt(steps[firstOpen]!);
      return guide();
    }
    // an advance not yet said to be one (the amount changed after Next): asked here too
    if (!(await confirmAdvance())) return;
    // (and a loan on top of one the person already gave us, if not answered yet)
    if (!(await confirmOnTop())) return;
    // saving from the first tap until the saved receipt opens (the checks, the save, then the page)
    setSaving(true);
    // a new party with the same name in the same town: asked first
    // (a phone or short name added there goes into the save and the form; Use them picks the saved one instead)
    const partyNow =
      !loanOf && !bankLoan && kind !== "loanTaken" && fromPicked?.kind === "party"
        ? await sameName.confirm(newParty, null, { onUse: (ledger) => setFrom({ kind: "ledger", ledger }) })
        : newParty;
    if (!partyNow) return setSaving(false);
    setNewParty(partyNow);
    // and a new scrap buyer
    const buyerNow =
      scrap && buyer?.kind === "party" ? await sameName.confirm(buyerDraft, null, { onUse: (ledger) => setBuyer({ kind: "ledger", ledger }) }) : buyerDraft;
    if (!buyerNow) return setSaving(false);
    setBuyerDraft(buyerNow);
    setSaveError(null);
    const viaLedger = !loanOf && !bankLoan;
    try {
      const input: Parameters<typeof saveReceipt>[0] = {
        saveKey,
        dateTime: momentOf(day),
        receivedFor: kind!,
        receivedFromLedgerId: viaLedger && from?.kind === "ledger" ? from.ledger.id : null,
        // a customer's balance as shown (the admin's: staff see none), checked by the server against what it is now
        customerBalanceSeen:
          kind === "customer" && from?.kind === "ledger" && from.ledger.balance ? balanceSeen(from.ledger.balance) : null,
        // a person's loan: what we owed them on their loans as shown, checked by the server against what it is now
        // (an edit: only when it raises the loan; their loans besides this one)
        loanDueSeen: lenderPartyId !== null && (!editing || (loanEdit && loanMove > 0)) ? loanDueBefore : null,
        // (an old loan: added in the same save)
        // (interest received: its loan; a loan repaid: the borrower, settled oldest first on the server)
        dueId: kind === "interestReceived" && !oldLoanOn ? pickedLoan!.id : null,
        borrowerId: repaid && !oldLoanOn ? borrowerId : null,
        oldLoan: loanOf && oldLoanOn ? oldLoan.receiptInput() : null,
        // the loan's person's details and loans' new terms, changed in the form (an edit sends the details apart)
        partyEdit: loanOf && !editing && partyEdit ? partyEdit.input : null,
        loanTerms: loanOf ? Object.entries(termsEdits).map(([dueId, held]) => ({ dueId, ...held })) : [],
        newLedger: viaLedger && from?.kind === "new" ? { name: from.name } : null,
        // (a new individual lender: as the party popup made it)
        newParty:
          viaLedger && from?.kind === "party"
            ? kind === "loanTaken" && pendingParty?.input.kind === "party"
              ? pendingParty.input.party
              : partyInput(partyNow)
            : null,
        loan:
          kind === "loanTaken"
            ? emiLoan
              ? { interestRate: null, frequency: null, emiCount: Number(emiCount), lenderType: lender, dueOn: null }
              : { ...loanInput(terms), emiCount: null, lenderType: lender, dueOn: dueOn || null }
            : null,
        // (its EMI only on an EMI loan)
        lender: bankLoan ? { ...lenderInput(bankLender, bankLoan), emiAmount: emiLoan ? Number(bankLender.emi) : null } : null,
        amount: value,
        settledIn: into === "both" ? "cashAndBank" : into!,
        cashAmount: into === "both" ? cashValue : null,
        bankDetailsId: into === "cash" ? null : bankId,
        bankMode: into === "cash" ? null : bankMode,
        referenceNumber:
          into !== "cash" && bankMode ? refOf({ key: bankId!, mode: bankMode }) || null : null,
        cashReferenceNumber: into === "cash" || into === "both" ? cashRef || null : null,
        moreBankParts:
          into === "cash" || !isAdmin
            ? []
            : moreParts.map((m) => ({
                bankDetailsId: m.bankId!,
                amount: Number(m.amount),
                mode: m.mode!,
                referenceNumber: refOf({ key: m.bankId!, mode: m.mode! }) || null,
              })),
        // a UPI ID typed for an account that had none, on an account this came into by UPI: added to it
        bankUpiIds:
          into === "cash"
            ? []
            : [
                { id: bankId, mode: bankMode },
                ...moreParts.map((m) => ({ id: m.bankId, mode: m.mode })),
              ].flatMap(({ id, mode }) => {
                const acc = banks?.find((b) => b.id === id);
                const u = (ourUpis[id ?? ""] ?? "").trim();
                return acc &&
                  mode === "upi" &&
                  acc.upiIds.length === 0 &&
                  u !== "" &&
                  ourUpiProblem(acc.id) === null
                  ? [{ bankDetailsId: acc.id, upiId: u, provider: ourUpiApps[acc.id]! }]
                  : [];
              }),
        tdsRate: tdsAmount > 0 ? tdsValue : null,
        buyerLedgerId: scrap && buyer?.kind === "ledger" ? buyer.ledger.id : null,
        newBuyer: scrap && buyer?.kind === "party" ? partyInput(buyerNow) : null,
        remarks,
      };
      // an edited loan received: the receipt goes with its amount as saved (the server keeps its cash and bank lines as
      // they stand), and the difference on its own
      if (loanEdit && ed) {
        Object.assign(input, {
          amount: ed.amount,
          settledIn: "cash",
          cashAmount: null,
          bankDetailsId: null,
          bankMode: null,
          referenceNumber: null,
          cashReferenceNumber: ed.cashReferenceNumber,
          moreBankParts: [],
          // (only a UPI ID typed in the Source table's popup, for the difference)
          bankUpiIds: gridAccs.flatMap((p) => {
            const acc = banks?.find((b) => b.id === p.id);
            const u = (ourUpis[p.id] ?? "").trim();
            return !payingBack && acc && p.mode === "upi" && acc.upiIds.length === 0 && u !== "" && ourUpiProblem(acc.id) === null
              ? [{ bankDetailsId: acc.id, upiId: u, provider: ourUpiApps[acc.id]! }]
              : [];
          }),
        });
      }
      // what moves now: each place's part of the difference, how and its reference
      const moved: HeldLenderEdits["moved"] =
        loanEdit && loanMove !== 0
          ? {
              total: value,
              back: payingBack,
              cashAmount: gridPlaces.find((p) => p.id === "cash")?.amount ?? 0,
              bankParts: gridAccs.map((p) => ({
                bankDetailsId: p.id,
                amount: p.amount,
                mode: p.mode!,
                referenceNumber: refs[p.id]?.mode === p.mode ? refs[p.id]!.text || null : null,
              })),
              lenderUpiId:
                payingBack && !savedLenderUpi && lenderUpiShown && gridAccs.some((p) => p.mode === "upi") ? lenderUpiShown : null,
            }
          : null;
      // an edit: saved over the receipt, then on to Edit successful (or back to its page, nothing changed)
      if (edit) return void (await edit.save(input, { partyEdit: partyEdit?.input ?? null, lenderEdit, moved }));
      const r = await saveReceipt(input);
      // on to the receipt's own page (the save put it in hand); replace, so going back doesn't land on the filled form
      router.replace(`/transaction/receipt/${r.transactionId}`);
    } catch (err) {
      setSaving(false);
      // the customer's balance changed meanwhile: the new one taken (an edit's shown without this receipt, so the
      // picked ledger holds it with this receipt's effect back in), and told
      // what we owe the person on their loans grew meanwhile: read again, and told (Yes on the next Next is asked again)
      const dueNow = loanDueNowOf(err);
      if (dueNow !== null) {
        setLoanDueMoved({ was: loanDueBefore, now: dueNow });
        refreshPersonLoans();
        return;
      }
      // below what's repaid on the loan: said as the Amount stage says it
      const repaidNow = repaidNowOf(err);
      if (repaidNow !== null) return setSaveError(t("missing.belowRepaid", { amount: rupees(repaidNow) }));
      const now = balanceNowOf(err);
      if (now !== null && fromPicked?.kind === "ledger" && from?.kind === "ledger") {
        setBalanceMoved({ was: from.ledger.balance ? balanceSeen(from.ledger.balance) : 0, now });
        const held = ed?.from && fromPicked.ledger.id === ed.from.id ? Math.round((now + ed.fromEffect) * 100) / 100 : now;
        setFrom({ kind: "ledger", ledger: { ...fromPicked.ledger, balance: asBalanceParts(held) } });
        return;
      }
      const code = (err as { data?: { code?: string } })?.data?.code;
      if (code === "CONFLICT" && (err as { message?: string }).message?.startsWith("Phone"))
        return setSaveError(tc("saveErrors.phone"));
      setSaveError(
        code === undefined
          ? tc("saveErrors.network")
          : code === "CONFLICT"
            ? tc("saveErrors.taken")
            : code === "TOO_MANY_REQUESTS"
              ? tc("saveErrors.busy")
              : code === "BAD_REQUEST" || code === "PRECONDITION_FAILED"
                ? tc("saveErrors.check")
                : tr("errors.failed"),
      );
    }
  }

  // the alert's one answer: back to Amount, to check it with the new balance
  function checkAmount() {
    setBalanceMoved(null);
    setLoanDueMoved(null);
    show("amount");
  }

  return {
    balanceMoved,
    loanDueMoved,
    loanDueBefore,
    askingOnTop,
    amountOpen,
    loanEdit,
    loanSaved,
    loanMove,
    payingBack,
    lenderName: fromName,
    savedLenderUpi,
    lenderNewUpi,
    setLenderNewUpi,
    lenderUpiShown,
    sourceAmount,
    loanRepaid,
    loanLeft,
    partyEdit,
    setPartyEdit,
    termsEdits,
    setTermsEdits,
    borrowerId,
    borrowerLoans,
    borrowerDue,
    lenderEdit,
    setLenderEdit,
    checkAmount,
    editing,
    dayMin,
    dayMax,
    usesGrid,
    sourceMode,
    accountTaken,
    gridPlaces,
    setGridText,
    setGridMode,
    resetGrid,
    gridTotal,
    qrItems,
    isAdmin,
    t,
    tr,
    tk,
    tpf,
    tc,
    tl,
    locale,
    nameOf,
    sameName,
    tdsLabel,
    // the server's
    banks,
    loading,
    loadFailed,
    retryLoad,
    creating,
    loans,
    loansLoading,
    loansFailed,
    retryLoans,
    // the answers
    kind,
    setKind,
    from,
    setFrom,
    buyer,
    setBuyer,
    buyerDraft,
    setBuyerDraft,
    buyerMatched,
    newParty,
    setNewParty,
    lender,
    setLender,
    bankLender,
    setBankLender,
    pendingLender,
    setPendingLender,
    pendingParty,
    setPendingParty,
    loan,
    setLoan,
    terms,
    repayment,
    setRepayment,
    emiCount,
    setEmiCount,
    emiLoan,
    setTerms,
    dueOn,
    setDueOn,
    amount,
    setAmount,
    tdsOnIt,
    setTdsOnIt,
    into,
    setInto,
    bankId,
    setBankId,
    cashPart,
    setCashPart,
    partTyping,
    setPartTyping,
    bankTyped,
    setBankTyped,
    bankMode,
    setBankMode,
    moreParts,
    setMoreParts,
    firstAmount,
    setFirstAmount,
    askingAdvance,
    ourUpis,
    setOurUpis,
    ourUpiApps,
    setOurUpiApps,
    ourUpisLeft,
    setOurUpisLeft,
    ourUpiEditing,
    setOurUpiEditing,
    ourUpiProblem,
    upiIdsOf,
    accountsOpen,
    setAccountsOpen,
    foldedCards,
    setFoldedCards,
    setMorePart,
    day,
    setDay,
    refs,
    setRefs,
    refLeft,
    setRefLeft,
    cashRef,
    setCashRef,
    remarks,
    setRemarks,
    interestMonths,
    setInterestMonths,
    interestTyped,
    setInterestTyped,
    saveError,
    tried,
    setTried,
    editingFrom,
    setEditingFrom,
    loanSearch,
    setLoanSearch,
    addingOldLoan,
    oldLoan,
    setAddingOldLoan,
    // worked out
    value,
    // a customer's Receive as typed (before TDS)
    typed,
    bank,
    cashHeld,
    bankHeld,
    banksHeld,
    loanOf,
    fromParty,
    bankLoan,
    matched,
    tdsCan,
    tdsValue,
    tdsAmount,
    total,
    scrap,
    scrapGst,
    interestCalc,
    interestWorked,
    interestDue,
    dueShown,
    filledFor,
    autoFilled,
    typeAmount,
    loanOver,
    owes,
    heldAdvance,
    advance,
    fromCustomer,
    canBank,
    cashValue,
    bankValue,
    bankShare,
    multi,
    firstPart,
    firstShort,
    freeBanks,
    canAddAccount,
    addAccount,
    partsOk,
    bothBankSet,
    refAccounts,
    refOf,
    filled,
    fromName,
    // the cards
    complete,
    steps,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    changeOf,
    summary,
    leaveDialog,
    show,
    next,
    movesOn,
    saving,
    save,
  };
}

export type ReceiptEntryState = ReturnType<typeof useReceiptEntryState>;

const ReceiptEntryContext = createContext<ReceiptEntryState | null>(null);
export const ReceiptEntryProvider = ReceiptEntryContext.Provider;

export function useReceiptEntry() {
  const value = useContext(ReceiptEntryContext);
  if (!value) throw new Error("useReceiptEntry is used outside ReceiptEntryProvider");
  return value;
}
