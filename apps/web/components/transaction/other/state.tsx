"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { rupees, titleCase } from "~/lib/format";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { useOther } from "~/providers/other";

import { indiaDay } from "../../account/balance";
import { useLedgerName } from "../../account/ledger-name";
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

// the cards, in order: the ledger debited, the one credited, the amount, then why, the day and Save
export type OtherStep = "debit" | "credit" | "amount" | "details";
const STEPS: OtherStep[] = ["debit", "credit", "amount", "details"];

// everything the Others form holds and works out: what's typed, what the server says, and the moves between cards.
// Made once in OtherEntry; every card reads it with useOtherEntry()
export function useOtherEntryState({ onDiscard }: { onDiscard: () => void }) {
  const t = useTranslations("transactions.other");
  const tc = useTranslations("transactions.chat");
  const tpf = useTranslations("transactions.payment.form");
  const nameOf = useLedgerName();
  const router = useRouter();
  const { ledgers, loading, loadFailed, retryLoad, refreshLedgers, nameUsed, saveOther, saving: creating, saved } = useOther();

  // the answers
  const [amount, setAmount] = useState("");
  // each side: a ledger picked, or a new one typed in the search (with its head)
  const [debitId, setDebitId] = useState<string | null>(null);
  const [creditId, setCreditId] = useState<string | null>(null);
  const [newDebit, setNewDebit] = useState<NewLedger | null>(null);
  const [newCredit, setNewCredit] = useState<NewLedger | null>(null);
  // each side: a party, transporter or lender added in its popup, made only when the entry is saved
  const [newDebitEntity, setNewDebitEntity] = useState<PendingEntity | null>(null);
  const [newCreditEntity, setNewCreditEntity] = useState<PendingEntity | null>(null);
  // each side: a picked entity's details changed in its popup, saved only with the entry
  const [debitEntityEdit, setDebitEntityEdit] = useState<PendingEdit | null>(null);
  const [creditEntityEdit, setCreditEntityEdit] = useState<PendingEdit | null>(null);
  // another ledger picked on a side: changes made to the one before go with it
  useEffect(() => {
    setDebitEntityEdit(null);
  }, [debitId]);
  useEffect(() => {
    setCreditEntityEdit(null);
  }, [creditId]);
  const [debitChoice, setDebitChoice] = useState<SideChoice | null>(null);
  const [creditChoice, setCreditChoice] = useState<SideChoice | null>(null);
  const [remarks, setRemarks] = useState("");
  // a lender credited: its new loan; a lender debited: the loan it settles
  const [creditLoan, setCreditLoan] = useState<LenderLoanDraft>(() => emptyLenderLoan());
  const [debitSettle, setDebitSettle] = useState<SettleDraft>(() => emptySettle());
  // each side: the party picked or added is an individual lender (Lender type Individual): its loans as a lender's
  const [debitIndividual, setDebitIndividual] = useState(false);
  const [creditIndividual, setCreditIndividual] = useState(false);
  // each side: the party picked or added is a borrower (any party or employee we lend to): debited, a new loan we give;
  // credited, money back on one of their loans
  const [debitBorrower, setDebitBorrower] = useState(false);
  const [creditBorrower, setCreditBorrower] = useState(false);
  const [debitGiven, setDebitGiven] = useState<LenderLoanDraft>(() => emptyLenderLoan(true));
  const [creditSettle, setCreditSettle] = useState<SettleDraft>(() => emptySettle(true));
  // the day it's for: today to start with (the admin may go back as far as needed)
  const [day, setDay] = useState(() => indiaDay(new Date()));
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
  useEffect(() => {
    setDebitSettle(emptySettle(debitIndividual));
  }, [debitId, debitNewLender, debitIndividual]);
  useEffect(() => {
    setCreditLoan(emptyLenderLoan(creditIndividual));
  }, [creditId, creditNewLender, creditIndividual]);
  // (a borrower's loan part starts again the same way: another party, or one added)
  const debitNewBorrower = debitBorrower && !!newDebitEntity;
  const creditNewBorrower = creditBorrower && !!newCreditEntity;
  useEffect(() => {
    setDebitGiven(emptyLenderLoan(true));
  }, [debitId, debitBorrower, debitNewBorrower]);
  useEffect(() => {
    setCreditSettle(emptySettle(true));
  }, [creditId, creditBorrower, creditNewBorrower]);

  // what's typed, worked out
  const value = Number(amount) || 0;
  const debit = ledgers?.find((l) => l.id === debitId);
  const credit = ledgers?.find((l) => l.id === creditId);
  // a new ledger's name a ledger already has (the server checks cash and banks too)
  const nameTaken = (name: string) => {
    const n = name.trim().toLowerCase();
    return n !== "" && (ledgers ?? []).some((l) => l.name.toLowerCase() === n || nameOf(l).toLowerCase() === n);
  };
  // a side is done with a ledger picked, or a new one with its head and a name no ledger has
  const newDone = (made: NewLedger | null) => !!made?.head && made.name.trim() !== "" && !nameTaken(made.name);
  // a lender's ledger: the lender it is (its loans are on it)
  const lenderOf = (l: typeof debit) => (l && l.masterKey === "lenders" && l.referenceId ? l.referenceId : null);
  const debitLender = lenderOf(debit);
  const creditLender = lenderOf(credit);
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
  // one lender on both sides: its new loan's account never the one the debit settles
  // (the same new bank or NBFC added on both sides too)
  const sameLoan =
    ((!!debitLender && debitLender === creditLender) || sameNewLender(newDebitEntity, newCreditEntity)) &&
    creditLoan.account.trim() !== "" &&
    creditLoan.account.trim().toUpperCase() === debitSettle.loan.account.trim().toUpperCase();
  const debitDone =
    ((!!debit || !!newDebitEntity) && (!debitIsLender || settleOk(debitSettle, day)) && (!debitIsBorrower || (debitGiven.saved && lenderLoanOk(debitGiven, day)))) ||
    newDone(newDebit);
  const creditDone =
    (((!!credit || !!newCreditEntity) && (!creditIsLender || (creditLoan.saved && lenderLoanOk(creditLoan, day))) && (!creditIsBorrower || settleOk(creditSettle, day))) ||
      newDone(newCredit)) &&
    !sameNew &&
    !sameLoan;
  // a lender debited, or a borrower credited: never more than is left on the loan it settles
  const caps = [debitIsLender ? settleCap(debitSettle) : null, creditIsBorrower ? settleCap(creditSettle) : null].filter((c): c is number => c !== null);
  const cap = caps.length > 0 ? Math.min(...caps) : null;
  const overCap = cap !== null && value > cap;
  // what a side reads as in the summary
  const sideName = (picked: typeof debit, made: NewLedger | null, entity: PendingEntity | null) =>
    picked ? nameOf(picked) : entity ? entity.name : made?.name.trim() ? titleCase(made.name.trim()) : null;

  // when each card is filled in
  const complete: Record<OtherStep, boolean> = {
    debit: debitDone,
    credit: creditDone,
    amount: value > 0 && !overCap,
    details: remarks.trim() !== "" && day !== "",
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
  function next() {
    if (!complete[current]) return guide();
    show(STEPS[index + 1]!);
  }

  // one picked from the list moves on by itself; a new one waits for its head and Next
  // (`as`: a party picked as an individual lender, or as a borrower)
  function pickDebit(id: string | null, as: PickedAs = null) {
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
    if (s === "details") return t("missing.remarks");
    if (s === "credit" && sameNew) return t("errors.sameBoth");
    if (s === "credit" && sameLoan) return t("errors.sameLoan");
    if (s === "amount") return overCap ? t("loan.onlyCan", { amount: rupees(cap!) }) : t("missing.amount");
    // (a loan filled in but its terms not saved: Save them first)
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
    { key: "debit", step: "debit", heading: t("debit"), value: sideName(debit, newDebit, newDebitEntity) },
    { key: "credit", step: "credit", heading: t("credit"), value: sideName(credit, newCredit, newCreditEntity) },
    { key: "details", step: "details", heading: stepName("details"), value: remarks.trim() || null },
  ];

  // started once a type is picked for the debit side; from then on, leaving or reloading asks first (not after a
  // save, which goes on to its own page)
  const [started, setStarted] = useState(false);
  const markStarted = () => setStarted(true);
  const { dialog: leaveDialog } = useLeaveGuard(!saved && started, onDiscard);

  // Save tapped and still working: the button says so and can't be tapped again
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!ready) {
      setAt(STEPS[firstOpen]!);
      return guide();
    }
    setSaving(true);
    setSaveError(null);
    try {
      const o = await saveOther({
        saveKey,
        dateTime: momentOf(day),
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
        newLoan: creditIsLender ? lenderLoanInput(creditLoan) : null,
        // a borrower debited: the loan we give; credited: the loan paid back
        newGiven: debitIsBorrower ? lenderLoanInput(debitGiven) : null,
        settleGiven: creditIsBorrower
          ? creditSettle.dueId !== null
            ? { dueId: creditSettle.dueId, terms: creditSettle.termsEdited ? lenderLoanInput(creditSettle.loan) : null, oldLoan: null }
            : { dueId: null, oldLoan: { amount: Number(creditSettle.amount), dated: creditSettle.dated, terms: lenderLoanInput(creditSettle.loan) } }
          : null,
        settleLoan: debitIsLender
          ? debitSettle.dueId !== null
            ? { dueId: debitSettle.dueId, terms: debitSettle.termsEdited ? lenderLoanInput(debitSettle.loan) : null, oldLoan: null }
            : { dueId: null, oldLoan: { amount: Number(debitSettle.amount), dated: debitSettle.dated, terms: lenderLoanInput(debitSettle.loan) } }
          : null,
      });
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

  // the loan the debit settles: its lender and account, which the credit's new loan from that lender can't have
  const debitLoanAccount = debitIsLender ? debitSettle.loan.account.trim().toUpperCase() : "";

  return {
    t,
    tc,
    tpf,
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
