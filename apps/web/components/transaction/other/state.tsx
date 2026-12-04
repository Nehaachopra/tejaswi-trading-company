"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useRef, useState } from "react";

import { rupees, sentenceCase } from "~/lib/format";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import type { RouterInputs } from "@repo/trpc/client";
import { useOther } from "~/providers/other";
import { type OtherForEdit } from "~/providers/other-edit";

import { indiaDay } from "../../account/balance";
import { useLedgerSentenceName } from "../../account/ledger-name";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type SummaryItem } from "../shared/entry-frame";
import { momentOf } from "../shared/form-basics";
import { type PendingEdit, type PendingEntity, samePending, sameNewLender } from "./pending-entity";
import { emptyLenderLoan, emptySettle, oldLoanOk, type LenderLoanDraft, lenderLoanInput, lenderLoanOk, type SettleDraft, settleCap, settleOk } from "./lender-loan";

// a ledger made with the entry: the name typed, and the head picked for it (none yet until a chip is tapped)
// a new ledger as typed: its name, Type, and (Asset or Liability) its balance on 1 April
export type NewLedger = { name: string; head: "asset" | "liability" | "income" | "expense" | "profit" | "loss" | null; openingBalance: number | null };

// a side's choices above its list (Type, Account type, Entity type, Lender type): kept here, so a side opened again or
// Changed shows them as they were picked, not worked out again from the ledger picked
export type SideChoice = {
  head: NewLedger["head"];
  kind: "entity" | "none" | null;
  entity: "party" | "transporter" | "lender" | "borrower" | null;
  lenderType: "bank" | "nbfc" | "individual" | null;
};

// how a party is picked: as itself, as an individual lender, or as a borrower
export type PickedAs = "individual" | "borrower" | null;

type OtherIn = RouterInputs["transactions"]["other"]["create"];

// a saved Others entry being edited (from History): it as saved, and its own save over it
export type OtherEdit = {
  saved: OtherForEdit;
  saving: boolean;
  done: boolean;
  save: (input: OtherIn, rename: { debit: string | null; credit: string | null }) => Promise<void>;
};

// a loan's terms as saved, as the form's loan part takes them (folded, as terms saved in the form are)
const loanDraftOf = (m: NonNullable<OtherForEdit["debit"]["made"]>, individual: boolean): LenderLoanDraft => ({
  ...emptyLenderLoan(individual),
  account: m.loanAccountNumber ?? "",
  repayment: m.repayment ?? "interest",
  terms: { rate: m.interestRate === null ? "" : String(m.interestRate), frequency: m.frequency },
  dueOn: m.dueOn ?? "",
  emi: m.emiAmount === null ? "" : String(m.emiAmount),
  emiCount: m.emiCount === null ? "" : String(m.emiCount),
  saved: true,
});

// a loan the entry settled, as the form's loan part takes it: picked, with what was left on it before the entry
const settleDraftOf = (s: OtherForEdit["debit"]["settles"], individual: boolean): SettleDraft =>
  s ? { ...emptySettle(individual), dueId: s.dueId, left: s.left, taken: s.dated } : emptySettle(individual);

// runs `fn` when the deps change from what they were when the form opened (never on opening, so an edit's loans opened
// from the saved entry stay; a new form's are empty then anyway)
function useOnChange(fn: () => void, deps: unknown[]) {
  const prev = useRef(deps);
  useEffect(() => {
    if (deps.length === prev.current.length && deps.every((d, i) => Object.is(d, prev.current[i]))) return;
    prev.current = deps;
    fn();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the deps change
  }, deps);
}

// the cards, in order: the ledger debited, the one credited, the amount, then why, the day and Save
export type OtherStep = "debit" | "credit" | "amount" | "details";
const STEPS: OtherStep[] = ["debit", "credit", "amount", "details"];

// everything the Others form holds and works out: what's typed, what the server says, and the moves between cards.
// Made once in OtherEntry; every card reads it with useOtherEntry()
export function useOtherEntryState({ onDiscard, edit, start }: { onDiscard: () => void; edit?: OtherEdit; start?: { badDebtOf: string } }) {
  // editing: the saved one, the form starting from its answers
  const ed = edit?.saved;
  const editing = !!ed;
  // a side kept as saved (its loan or due partly paid back, an old due's party, both sides of a bad debt)
  const lockedDebit = !!ed?.debit.locked;
  const lockedCredit = !!ed?.credit.locked;
  // a side whose ledger is inactive now (Others' list leaves it out): shown as saved, its loan sent as saved
  const inactiveDebit = !!ed?.debit.inactive;
  const inactiveCredit = !!ed?.credit.inactive;
  // (an old due's or bad debt's: only its ledger, never a loan asked)
  const plainDebit = lockedDebit && ed?.kind !== "journal";
  const plainCredit = lockedCredit && ed?.kind !== "journal";
  const t = useTranslations("transactions.other");
  const locale = useLocale();
  // a day in words ("4 Dec 2026")
  const dayWords = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString(`${locale}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
  const tc = useTranslations("transactions.chat");
  const tpf = useTranslations("transactions.payment.form");
  // (names with only their first letter a capital, as the voucher's particulars)
  const nameOf = useLedgerSentenceName();
  const router = useRouter();
  const { ledgers, loading, loadFailed, retryLoad, refreshLedgers, nameUsed, saveOther, saving: newSaving, saved: newSaved } = useOther();
  const creating = edit ? edit.saving : newSaving;
  const saved = edit ? edit.done : newSaved;

  // the answers
  const [amount, setAmount] = useState(ed ? String(ed.amount) : "");
  // each side: a ledger picked, or a new one typed in the search (with its head)
  const [debitId, setDebitId] = useState<string | null>(ed?.debit.ledgerId ?? null);
  const [creditId, setCreditId] = useState<string | null>(ed?.credit.ledgerId ?? null);
  const [newDebit, setNewDebit] = useState<NewLedger | null>(null);
  const [newCredit, setNewCredit] = useState<NewLedger | null>(null);
  // each side: a party, transporter or lender added in its popup, made only when the entry is saved
  const [newDebitEntity, setNewDebitEntity] = useState<PendingEntity | null>(null);
  const [newCreditEntity, setNewCreditEntity] = useState<PendingEntity | null>(null);
  // each side: a picked entity's details changed in its popup, saved only with the entry
  const [debitEntityEdit, setDebitEntityEdit] = useState<PendingEdit | null>(null);
  const [creditEntityEdit, setCreditEntityEdit] = useState<PendingEdit | null>(null);
  // another ledger picked on a side: changes made to the one before go with it
  useOnChange(() => setDebitEntityEdit(null), [debitId]);
  useOnChange(() => setCreditEntityEdit(null), [creditId]);
  // opened from a party's dues (Write off): Bad debts debited and the party credited, once the ledgers are in; on to
  // the amount
  const [started0, setStarted0] = useState(false);
  useEffect(() => {
    if (!start || started0 || !ledgers) return;
    setStarted0(true);
    const bad = ledgers.find((l) => l.key === "badDebts");
    const party = ledgers.find((l) => l.referenceId === start.badDebtOf && l.party);
    if (!bad || !party) return;
    setDebitId(bad.id);
    setCreditId(party.id);
    setAt("amount");
  }, [start, started0, ledgers]);
  const [debitChoice, setDebitChoice] = useState<SideChoice | null>(null);
  const [creditChoice, setCreditChoice] = useState<SideChoice | null>(null);
  const [remarks, setRemarks] = useState(ed?.remarks ?? "");
  // an edit: a side the admin named, renamed by its Edit (saved only with the edit)
  const [rename, setRename] = useState<{ debit: string | null; credit: string | null }>({ debit: null, credit: null });
  // (an edit: each side's loan as saved: the one it made, or the one it settled)
  const debitAs = ed?.debit.as ?? null;
  const creditAs = ed?.credit.as ?? null;
  // a lender credited: its new loan; a lender debited: the loan it settles
  const [creditLoan, setCreditLoan] = useState<LenderLoanDraft>(() =>
    ed?.credit.made && creditAs !== "borrower" ? loanDraftOf(ed.credit.made, creditAs === "individual") : emptyLenderLoan(),
  );
  const [debitSettle, setDebitSettle] = useState<SettleDraft>(() =>
    debitAs === "lender" || debitAs === "individual" ? settleDraftOf(ed!.debit.settles, debitAs === "individual") : emptySettle(),
  );
  // each side: the party picked or added is an individual lender (Lender type Individual): its loans as a lender's
  const [debitIndividual, setDebitIndividual] = useState(debitAs === "individual");
  const [creditIndividual, setCreditIndividual] = useState(creditAs === "individual");
  // each side: the party picked or added is a borrower (any party or employee we lend to): debited, a new loan we give;
  // credited, money back on one of their loans
  const [debitBorrower, setDebitBorrower] = useState(debitAs === "borrower");
  const [creditBorrower, setCreditBorrower] = useState(creditAs === "borrower");
  const [debitGiven, setDebitGiven] = useState<LenderLoanDraft>(() =>
    debitAs === "borrower" && ed?.debit.made ? loanDraftOf(ed.debit.made, true) : emptyLenderLoan(true),
  );
  const [creditSettle, setCreditSettle] = useState<SettleDraft>(() =>
    creditAs === "borrower" ? settleDraftOf(ed!.credit.settles, true) : emptySettle(true),
  );
  // the day it's for: today to start with (the admin may go back as far as needed); an edit its own, within its month
  const [day, setDay] = useState(() => (ed ? indiaDay(ed.dateTime) : indiaDay(new Date())));
  // (never before a loan it pays back: the day it was taken, given or, one added here, dated)
  const loanDays = [debitSettle, creditSettle].map((d) => (d.dueId !== null ? d.taken : d.adding ? d.dated : "")).filter((d) => d !== "");
  const dayMax = ed?.dayMax ?? indiaDay(new Date());
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  useEffect(() => setTried(false), [amount, debitId, creditId, newDebit, newCredit, newDebitEntity, newCreditEntity]);
  // another ledger on a side: its loan part starts again
  // (an individual added in the party popup brings its loan the same way)
  const debitNewLender = newDebitEntity?.entity === "lender" || (debitIndividual && !!newDebitEntity);
  const creditNewLender = newCreditEntity?.entity === "lender" || (creditIndividual && !!newCreditEntity);
  // (a new lender's loan is asked after it's added, in its own popup; an individual's: no account, interest only)
  useOnChange(() => setDebitSettle(emptySettle(debitIndividual)), [debitId, debitNewLender, debitIndividual]);
  useOnChange(() => setCreditLoan(emptyLenderLoan(creditIndividual)), [creditId, creditNewLender, creditIndividual]);
  // (a borrower's loan part starts again the same way: another party, or one added)
  const debitNewBorrower = debitBorrower && !!newDebitEntity;
  const creditNewBorrower = creditBorrower && !!newCreditEntity;
  useOnChange(() => setDebitGiven(emptyLenderLoan(true)), [debitId, debitBorrower, debitNewBorrower]);
  useOnChange(() => setCreditSettle(emptySettle(true)), [creditId, creditBorrower, creditNewBorrower]);

  // what's typed, worked out
  const value = Number(amount) || 0;
  const debit = ledgers?.find((l) => l.id === debitId);
  const credit = ledgers?.find((l) => l.id === creditId);
  // a new bad debt: never more than the party owes us (their ledger, or a new one's 1 April balance), and dated on or
  // after the last of their dues it writes off, oldest first
  const newBadDebt = !ed && debit?.key === "badDebts";
  const newOwed =
    newCreditEntity?.input.kind === "party" && newCreditEntity.input.openingBalance?.side === "debit" ? newCreditEntity.input.openingBalance.amount : 0;
  const owedCap = !newBadDebt ? null : credit ? (credit.balance.today.side === "debit" ? credit.balance.today.amount : 0) : newCreditEntity ? newOwed : null;
  const badDebtDay = (() => {
    if (!newBadDebt || !credit) return "";
    let rest = Math.round(value * 100);
    let last = "";
    for (const d of credit.owedDues) {
      if (rest <= 0) break;
      last = d.day;
      rest -= Math.round(d.left * 100);
    }
    return last;
  })();
  const dayMin = [ed?.dayMin ?? "", badDebtDay, ...loanDays].sort().at(-1) ?? "";
  // a new ledger's name a ledger already has (the server checks cash and banks too)
  const nameTaken = (name: string) => {
    const n = name.trim().toLowerCase();
    return n !== "" && (ledgers ?? []).some((l) => l.name.toLowerCase() === n || nameOf(l).toLowerCase() === n);
  };
  // a side is done with a ledger picked, or a new one with its head and a name no ledger has
  const newDone = (made: NewLedger | null) => !!made?.head && made.name.trim() !== "" && !nameTaken(made.name);
  // a lender's ledger: the lender it is (its loans are on it)
  const lenderOf = (l: typeof debit) => (l && l.masterKey === "lenders" && l.referenceId ? l.referenceId : null);
  // (an old due's or bad debt's kept side is only its ledger: no loan asked)
  const debitLender = plainDebit ? null : lenderOf(debit);
  const creditLender = plainCredit ? null : lenderOf(credit);
  // a lender's side is done once its loan is: the one settled, or the new one's account and terms
  // (a lender added in its popup too)
  // (an individual's too)
  const debitIsLender = !!debitLender || debitNewLender || (debitIndividual && !!debit);
  const creditIsLender = !!creditLender || creditNewLender || (creditIndividual && !!credit);
  // the same ledger on both sides (one picked, or a new ledger, party, transporter or lender made the same on
  // both): either side takes it, and the credit's Next says so. A lender's (or individual's) may be on both, for two
  // of its loans: a new one credited, another settled
  // (a borrower too: a new loan given debited, another of theirs paid back credited)
  const twoLoans = (!!debitLender && debitLender === creditLender) || (debitIndividual && creditIndividual) || (debitBorrower && creditBorrower);
  // a borrower's side is done once its loan is: the new one's terms saved, or the one paid back picked or added
  const debitIsBorrower = debitBorrower && (!!debit || !!newDebitEntity);
  const creditIsBorrower = creditBorrower && (!!credit || !!newCreditEntity);
  const sameNew =
    (!!newDebit && !!newCredit && newDebit.name.trim().toLowerCase() === newCredit.name.trim().toLowerCase()) ||
    (samePending(newDebitEntity, newCreditEntity) && !sameNewLender(newDebitEntity, newCreditEntity)) ||
    (debitId !== null && debitId === creditId && !twoLoans);
  // a bad debt's new party (one from before the app): needs what they owed us on 1 April
  const newPartyOwesNothing =
    debit?.key === "badDebts" &&
    newCreditEntity?.input.kind === "party" &&
    !(newCreditEntity.input.openingBalance?.side === "debit" && newCreditEntity.input.openingBalance.amount > 0);
  // one lender on both sides: its new loan's account never the one the debit settles
  // (the same new bank or NBFC added on both sides too)
  const sameLoan =
    ((!!debitLender && debitLender === creditLender) || sameNewLender(newDebitEntity, newCreditEntity)) &&
    creditLoan.account.trim() !== "" &&
    creditLoan.account.trim().toUpperCase() === debitSettle.loan.account.trim().toUpperCase();
  // a journal's kept side that made a loan (some paid back or interest paid on it): its terms still editable, under
  // the fixed ledger
  const keptGiven = lockedDebit && ed?.kind === "journal" && !!ed.debit.made && debitAs === "borrower";
  const keptLoan = lockedCredit && ed?.kind === "journal" && !!ed.credit.made && creditAs !== "borrower";
  // (a kept side is done as saved, its loan's terms saved)
  const debitDone =
    (lockedDebit && (!keptGiven || (debitGiven.saved && lenderLoanOk(debitGiven, day)))) ||
    inactiveDebit ||
    ((!!debit || !!newDebitEntity) && (!debitIsLender || settleOk(debitSettle, day)) && (!debitIsBorrower || (debitGiven.saved && lenderLoanOk(debitGiven, day)))) ||
    newDone(newDebit);
  const creditDone =
    (lockedCredit && (!keptLoan || (creditLoan.saved && lenderLoanOk(creditLoan, day)))) ||
    inactiveCredit ||
    (((!!credit || !!newCreditEntity) && (!creditIsLender || (creditLoan.saved && lenderLoanOk(creditLoan, day))) && (!creditIsBorrower || settleOk(creditSettle, day))) ||
      newDone(newCredit)) &&
    !sameNew &&
    !sameLoan &&
    !newPartyOwesNothing;
  // a lender debited, or a borrower credited: never more than is left on the loan it settles
  // (an inactive side: what was left on the loan it settles)
  const caps = [
    debitIsLender ? settleCap(debitSettle) : inactiveDebit ? (ed?.debit.settles?.left ?? null) : null,
    creditIsBorrower ? settleCap(creditSettle) : inactiveCredit ? (ed?.credit.settles?.left ?? null) : null,
  ].filter((c): c is number => c !== null);
  const cap = caps.length > 0 ? Math.min(...caps) : null;
  const overOwed = owedCap !== null && value > owedCap;
  // (a bad debt: never more than was left on the dues it wrote off)
  const most = ed?.most ?? null;
  const overCap = (cap !== null && value > cap) || (most !== null && value > most) || overOwed;
  // (an edit: never less than what's been paid back on a kept side's loan or due)
  const least = Math.max(lockedDebit ? (ed?.debit.paidBack ?? 0) : 0, lockedCredit ? (ed?.credit.paidBack ?? 0) : 0);
  const underLeast = value > 0 && value < least;
  // what a side reads as in the summary
  // (a kept side not in the list, as Bad debts: its name as saved)
  const savedName = (s: OtherForEdit["debit"]) => nameOf({ key: s.key, name: s.name });
  const sideName = (picked: typeof debit, made: NewLedger | null, entity: PendingEntity | null, locked: OtherForEdit["debit"] | null = null) =>
    locked ? savedName(locked) : picked ? nameOf(picked) : entity ? sentenceCase(entity.name.toLowerCase()) : made?.name.trim() ? sentenceCase(made.name.trim().toLowerCase()) : null;

  // when each card is filled in
  const complete: Record<OtherStep, boolean> = {
    debit: debitDone,
    credit: creditDone,
    amount: value > 0 && !overCap && !underLeast,
    details: remarks.trim() !== "" && day !== "" && (dayMin === "" || day >= dayMin),
  };
  const [at, setAt] = useState<OtherStep>("debit");
  const current = at;
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  const reachable = (s: OtherStep) => STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the Amount card opens with its amount ready to type in
  useEffect(() => {
    if (current === "amount") document.getElementById("amount-field")?.focus({ preventScroll: true });
  }, [current]);

  // the phone's Back goes to the card before
  const remember = useCardHistory<OtherStep>("debit", (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: OtherStep) {
    moveCard(
      () => {
        setTried(false);
        setAt(step);
      },
      STEPS.indexOf(step) < index,
    );
    remember(step);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // something missing: show it in red and put the cursor on its first field
  function guide() {
    setTried(true);
    setTimeout(() => document.querySelector<HTMLElement>('main section [aria-invalid="true"]')?.focus(), 50);
  }
  async function next() {
    if (!complete[current]) return guide();
    // an edit changing this card's account or amount: asked before going on
    if (editing && !(await confirmStage(current))) return;
    show(STEPS[index + 1]!);
  }

  // one picked from the list moves on by itself; a new one waits for its head and Next
  // (`as`: a party picked as an individual lender, or as a borrower)
  // Bad debts debited: the credit opens on Asset, Entity, Party (whoever owes us: customers, agents, employees…), its
  // list and search ready; another debit takes that start away again while nothing is picked on the credit
  const PARTY_START: SideChoice = { head: "asset", kind: "entity", entity: "party", lenderType: null };
  function pickDebit(id: string | null, as: PickedAs = null) {
    const bad = ledgers?.find((l) => l.id === id)?.key === "badDebts";
    // (a credit picked before that isn't a party is cleared: a bad debt is only ever a party's)
    const creditParty = (!!credit?.party || newCreditEntity?.entity === "party") && !creditIndividual && !creditBorrower;
    if (bad && !creditParty) {
      setCreditId(null);
      setNewCredit(null);
      setNewCreditEntity(null);
      setCreditIndividual(false);
      setCreditBorrower(false);
    }
    const creditEmpty = (creditId === null && !newCredit && !newCreditEntity) || (bad && !creditParty);
    if (bad) setCreditChoice(PARTY_START);
    else if (creditEmpty && JSON.stringify(creditChoice) === JSON.stringify(PARTY_START)) setCreditChoice(null);
    setDebitId(id);
    setDebitIndividual(id !== null && as === "individual");
    setDebitBorrower(id !== null && as === "borrower");
    if (id !== null) setNewDebitEntity(null);
    // (a lender's waits for the loan it settles, a borrower's for the loan given)
    if (id !== null && as === null && !lenderOf(ledgers?.find((l) => l.id === id))) show("credit");
  }
  function pickCredit(id: string | null, as: PickedAs = null) {
    setCreditId(id);
    setCreditIndividual(id !== null && as === "individual");
    setCreditBorrower(id !== null && as === "borrower");
    if (id !== null) setNewCreditEntity(null);
    // (a lender's waits for its loan's account and terms, a borrower's for the loan paid back)
    if (id !== null && as === null && !lenderOf(ledgers?.find((l) => l.id === id))) show("amount");
  }

  const stepName = (s: OtherStep) => (s === "debit" || s === "credit" ? t(s) : s === "amount" ? tc("q.amount") : t(`steps.${s}`));
  const missingOf = (s: OtherStep) => {
    if (s === "details")
      return remarks.trim() === ""
        ? t("missing.remarks")
        : t(badDebtDay !== "" && badDebtDay === dayMin ? "errors.beforeDue" : "errors.beforeLoan", { day: dayWords(dayMin) });
    if (s === "credit" && sameNew) return t("errors.sameBoth");
    if (s === "credit" && newPartyOwesNothing) return t("errors.badDebtBalance");
    if (s === "credit" && sameLoan) return t("errors.sameLoan");
    if (s === "amount")
      return most !== null && value > most
        ? t("edit.onlyLeft", { amount: rupees(most) })
        : overOwed
          ? t("errors.onlyOwed", { amount: rupees(owedCap!) })
        : overCap
          ? t("loan.onlyCan", { amount: rupees(cap!) })
          : underLeast
            ? t("edit.atLeast", { amount: rupees(least) })
            : t("missing.amount");
    // (a loan filled in but its terms not saved: Save them first)
    // (a kept side's loan: its terms opened and not saved)
    if (s === "credit" && keptLoan) return !creditLoan.saved && lenderLoanOk(creditLoan, day) ? t("loan.saveFirst") : t("missing.loan");
    if (s === "debit" && keptGiven) return !debitGiven.saved && lenderLoanOk(debitGiven, day) ? t("loan.saveFirst") : t("missing.loan");
    if (s === "debit" && (debit || newDebitEntity) && debitIsLender)
      return (debitSettle.adding && !debitSettle.saved && oldLoanOk(debitSettle, day)) || (debitSettle.dueId !== null && debitSettle.termsOpen)
        ? t("loan.saveFirst")
        : t("missing.settle");
    if (s === "credit" && (credit || newCreditEntity) && creditIsLender)
      return !creditLoan.saved && lenderLoanOk(creditLoan, day) ? t("loan.saveFirst") : t("missing.loan");
    // (a borrower's the same way: the loan given, or the loan paid back)
    if (s === "debit" && debitIsBorrower) return !debitGiven.saved && lenderLoanOk(debitGiven, day) ? t("loan.saveFirst") : t("missing.loan");
    if (s === "credit" && creditIsBorrower)
      return (creditSettle.adding && !creditSettle.saved && oldLoanOk(creditSettle, day)) || (creditSettle.dueId !== null && creditSettle.termsOpen)
        ? t("loan.saveFirst")
        : t("missing.settle");
    const made = s === "debit" ? newDebit : newCredit;
    if (!made) return t(`missing.${s}`);
    return made.name.trim() === "" ? t("missing.name") : nameTaken(made.name) ? t("errors.taken") : t("missing.head");
  };

  // what's answered so far, a line each, for the summary
  const summary: SummaryItem<OtherStep>[] = [
    { key: "debit", step: "debit", heading: t("debit"), value: rename.debit ? sentenceCase(rename.debit) : sideName(debit, newDebit, newDebitEntity, lockedDebit || inactiveDebit ? ed!.debit : null) },
    { key: "credit", step: "credit", heading: t("credit"), value: rename.credit ? sentenceCase(rename.credit) : sideName(credit, newCredit, newCreditEntity, lockedCredit || inactiveCredit ? ed!.credit : null) },
    { key: "details", step: "details", heading: stepName("details"), value: remarks.trim() || null },
  ];

  // started once a type is picked for the debit side; from then on, leaving or reloading asks first (not after a
  // save, which goes on to its own page)
  const [started, setStarted] = useState(false);
  const markStarted = () => setStarted(true);
  // (an edit: once anything differs from how it opened)
  const inputKey = JSON.stringify({ ...inputOf(), saveKey: null, dateTime: day, rename });
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  useEffect(() => {
    if (openedKey === null) setOpenedKey(inputKey);
  }, [openedKey, inputKey]);
  const { dialog: leaveDialog } = useLeaveGuard(!saved && (editing ? openedKey !== null && inputKey !== openedKey : started), onDiscard);

  // an edit changing the amount (the accounts stay as saved): asked on that card's Next (and again on Save if it's changed since),
  // the old one struck off and the new one beside it
  const changeOf = (s: OtherStep) => {
    if (!ed) return null;
    if (s === "amount" && Math.round(value * 100) !== Math.round(ed.amount * 100))
      return { label: tc("q.amount"), old: rupees(ed.amount), now: rupees(value), money: true };
    return null;
  };
  const [okKeys, setOkKeys] = useState<Partial<Record<OtherStep, string>>>({});
  const [asking, setAsking] = useState<{ step: OtherStep; change: NonNullable<ReturnType<typeof changeOf>>; answer: (go: boolean) => void } | null>(null);
  function confirmStage(s: OtherStep) {
    const change = changeOf(s);
    const key = JSON.stringify(change);
    if (!change || okKeys[s] === key) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAsking({
        step: s,
        change,
        answer: (go) => {
          setAsking(null);
          if (go) setOkKeys((k) => ({ ...k, [s]: key }));
          answer(go);
        },
      }),
    );
  }

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!ready) {
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    // an edit: each card's change asked first, if it wasn't (or has changed since)
    if (editing)
      for (const s of ["debit", "credit", "amount"] as const)
        if (!(await confirmStage(s))) {
          setAt(s);
          return;
        }
    setSaving(true);
    setSaveError(null);
    try {
      // an edit: saved over it, then on to Edit successful (or back to its page, nothing changed)
      if (edit) return void (await edit.save(inputOf(), rename));
      const o = await saveOther(inputOf());
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/other/${o.transactionId}`);
    } catch (err) {
      setSaving(false);
      const code = (err as { data?: { code?: string } })?.data?.code;
      setSaveError(
        code === undefined
          ? tc("saveErrors.network")
          : code === "TOO_MANY_REQUESTS"
            ? tc("saveErrors.busy")
            : code === "CONFLICT"
              ? t(newDebitEntity || newCreditEntity ? "errors.clash" : "errors.taken")
              : code === "BAD_REQUEST" || code === "PRECONDITION_FAILED"
                ? tc("saveErrors.check")
              : t("errors.failed"),
      );
    }
  }

  // an inactive side's loan, as saved: the one it made (its terms) or the one it settled
  // (functions, not consts: inputOf runs before this point, when the form opens)
  function savedTerms(m: NonNullable<OtherForEdit["debit"]["made"]>, individual: boolean) {
    return lenderLoanInput(loanDraftOf(m, individual));
  }
  function savedLoans(): Partial<OtherIn> {
    if (!ed) return {};
    const d = ed.debit;
    const c = ed.credit;
    return {
      ...(inactiveDebit && !lockedDebit
        ? {
            settleLoan: (d.as === "lender" || d.as === "individual") && d.settles ? { dueId: d.settles.dueId, terms: null, oldLoan: null } : null,
            newGiven: d.as === "borrower" && d.made ? savedTerms(d.made, true) : null,
          }
        : {}),
      ...(inactiveCredit && !lockedCredit
        ? {
            newLoan: (c.as === "lender" || c.as === "individual") && c.made ? savedTerms(c.made, c.as === "individual") : null,
            settleGiven: c.as === "borrower" && c.settles ? { dueId: c.settles.dueId, terms: null, oldLoan: null } : null,
          }
        : {}),
    };
  }

  // the entry as the API takes it, from what's answered
  function inputOf(): OtherIn {
    {
      return {
        saveKey,
        // (an edit kept on its own day keeps its own time)
        dateTime: ed && day === indiaDay(ed.dateTime) ? ed.dateTime : momentOf(day),
        debitLedgerId: newDebit || newDebitEntity ? null : debitId,
        newDebitLedger: newDebit ? { name: newDebit.name.trim(), head: newDebit.head!, openingBalance: newDebit.openingBalance } : null,
        newDebitEntity: newDebitEntity?.input ?? null,
        debitEntityEdit: debitEntityEdit?.input ?? null,
        creditLedgerId: newCredit || newCreditEntity ? null : creditId,
        newCreditLedger: newCredit ? { name: newCredit.name.trim(), head: newCredit.head!, openingBalance: newCredit.openingBalance } : null,
        newCreditEntity: newCreditEntity?.input ?? null,
        creditEntityEdit: creditEntityEdit?.input ?? null,
        amount: value,
        remarks,
        newLoan: creditIsLender && !plainCredit ? lenderLoanInput(creditLoan) : null,
        // a borrower debited: the loan we give; credited: the loan paid back
        newGiven: debitIsBorrower && !plainDebit ? lenderLoanInput(debitGiven) : null,
        settleGiven: creditIsBorrower && !plainCredit
          ? creditSettle.dueId !== null
            ? { dueId: creditSettle.dueId, terms: creditSettle.termsEdited ? lenderLoanInput(creditSettle.loan) : null, oldLoan: null }
            : { dueId: null, oldLoan: { amount: Number(creditSettle.amount), dated: creditSettle.dated, terms: lenderLoanInput(creditSettle.loan) } }
          : null,
        settleLoan: debitIsLender && !plainDebit
          ? debitSettle.dueId !== null
            ? { dueId: debitSettle.dueId, terms: debitSettle.termsEdited ? lenderLoanInput(debitSettle.loan) : null, oldLoan: null }
            : { dueId: null, oldLoan: { amount: Number(debitSettle.amount), dated: debitSettle.dated, terms: lenderLoanInput(debitSettle.loan) } }
          : null,
        // (an inactive side: its loan as saved)
        ...savedLoans(),
      };
    }
  }

  // the loan the debit settles: its lender and account, which the credit's new loan from that lender can't have
  const debitLoanAccount = debitIsLender ? debitSettle.loan.account.trim().toUpperCase() : "";

  return {
    t,
    tc,
    tpf,
    editing,
    edited: ed ?? null,
    lockedDebit,
    lockedCredit,
    keptGiven,
    keptLoan,
    inactiveDebit,
    inactiveCredit,
    savedName,
    asking,
    dayMin,
    dayMax,
    most,
    debitLender,
    debitLoanAccount,
    nameOf,
    loading,
    loadFailed,
    retryLoad,
    ledgers,
    refreshLedgers,
    nameUsed,
    creating,
    amount,
    setAmount,
    debitId,
    setDebitId,
    creditId,
    setCreditId,
    pickDebit,
    pickCredit,
    newDebit,
    setNewDebit,
    newCredit,
    setNewCredit,
    debitChoice,
    setDebitChoice,
    creditChoice,
    setCreditChoice,
    remarks,
    setRemarks,
    rename,
    setRename,
    day,
    setDay,
    saveError,
    tried,
    value,
    debit,
    credit,
    debitDone,
    newDebitEntity,
    setNewDebitEntity,
    newCreditEntity,
    setNewCreditEntity,
    debitEntityEdit,
    setDebitEntityEdit,
    creditEntityEdit,
    setCreditEntityEdit,
    creditLoan,
    setCreditLoan,
    debitSettle,
    setDebitSettle,
    debitIndividual,
    setDebitIndividual,
    creditIndividual,
    setCreditIndividual,
    debitBorrower,
    setDebitBorrower,
    creditBorrower,
    setCreditBorrower,
    debitGiven,
    setDebitGiven,
    creditSettle,
    setCreditSettle,
    cap,
    complete,
    steps: STEPS,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    nameTaken,
    summary,
    leaveDialog,
    markStarted,
    show,
    next,
    saving,
    save,
    inputOf,
  };
}

export type OtherEntryState = ReturnType<typeof useOtherEntryState>;

const OtherEntryContext = createContext<OtherEntryState | null>(null);
export const OtherEntryProvider = OtherEntryContext.Provider;

export function useOtherEntry() {
  const value = useContext(OtherEntryContext);
  if (!value) throw new Error("useOtherEntry is used outside OtherEntryProvider");
  return value;
}
