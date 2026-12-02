"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useEffect, useState } from "react";

import { bankNameIn } from "~/lib/bank-names";
import { rupees } from "~/lib/format";
import { useLeaveGuard } from "~/lib/use-leave-guard";
import { type ContraKind, useContra } from "~/providers/contra";
import { type ContraForEdit } from "~/providers/contra-edit";

import { indiaDay } from "../../account/balance";
import { moveCard, useCardHistory } from "../shared/card-steps";
import { type SummaryItem } from "../shared/entry-frame";
import { earliestDay, momentOf } from "../shared/form-basics";

// the cards, in order: the amount with the account it goes into or comes out of, then the reference, the remarks and
// Save
export type ContraStep = "amount" | "details";
const STEPS: ContraStep[] = ["amount", "details"];

// a saved deposit or withdrawal being edited (from History): it as saved, and its own save over it
export type ContraEdit = {
  saved: ContraForEdit;
  // (`toBankDetailsId`: a transfer's account it went into)
  save: (input: {
    dateTime: Date;
    amount: number;
    bankDetailsId: string;
    toBankDetailsId: string | null;
    referenceNumber: string | null;
    remarks: string;
    saveKey: string;
  }) => Promise<unknown>;
  saving: boolean;
  done: boolean;
};

// everything the deposit, withdrawal or transfer form holds and works out: what's typed, what the server says, and the
// moves between cards. Made once in ContraEntry; every card reads it with useContraEntry()
export function useContraEntryState({
  kind,
  isAdmin,
  onDiscard,
  edit,
}: {
  kind: ContraKind;
  isAdmin: boolean;
  onDiscard: () => void;
  edit?: ContraEdit;
}) {
  // editing: the saved one, the form starting from its answers
  const editing = !!edit;
  const ed = edit?.saved;
  // its own words: a deposit's, a withdrawal's or a transfer's
  const t = useTranslations(`transactions.${kind}` as "transactions.deposit");
  const tr = useTranslations("transactions.receipt");
  const tpf = useTranslations("transactions.payment.form");
  const tc = useTranslations("transactions.chat");
  const locale = useLocale();
  const router = useRouter();
  const { banks, sources, loading, loadFailed, retryLoad, saveContra, saving: newSaving, saved: newSaved } = useContra();
  const creating = edit ? edit.saving : newSaving;
  const saved = edit ? edit.done : newSaved;

  // the answers
  const [amount, setAmount] = useState(ed ? String(ed.amount) : "");
  // the account it goes into (a deposit) or comes out of (a withdrawal, a transfer)
  const [bankId, setBankId] = useState<string | null>(ed?.bankDetailsId ?? null);
  // a transfer: the account it goes into (never the one it leaves)
  const [toBankId, setToBankId] = useState<string | null>(ed?.toBankDetailsId ?? null);
  useEffect(() => {
    if (toBankId !== null && toBankId === bankId) setToBankId(null);
  }, [bankId, toBankId]);
  const [reference, setReference] = useState(ed?.referenceNumber ?? "");
  const [remarks, setRemarks] = useState(ed?.remarks ?? "");
  // made when the form opens: a second save with it (a retry after the connection dropped) gets the first one's result
  const [saveKey] = useState(() => crypto.randomUUID());
  // the accounts' list opens by itself once the amount is in (back to 0 once one is picked)
  const [accountsOpen, setAccountsOpen] = useState(0);
  // the amount was cut at what it comes out of holds: the warning under it
  const [capped, setCapped] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Next or Save was tapped with something missing: what's missing shows in red
  const [tried, setTried] = useState(false);
  useEffect(() => setTried(false), [amount, bankId, toBankId]);

  // what's typed, worked out: the cash held today and what each account holds (null for staff), and the account picked
  const value = Number(amount) || 0;
  // (an edited deposit: the cash as it was before it, its own amount back in cash)
  const cashHeld =
    sources?.cash == null ? null : ed && kind === "deposit" ? Math.round((sources.cash + ed.amount) * 100) / 100 : sources.cash;
  const bank = banks?.find((b) => b.id === bankId);
  const toBank = banks?.find((b) => b.id === toBankId);
  const transfer = kind === "transfer";
  // (an edited withdrawal or transfer: the account it left as it was before it, its own amount back in it)
  const bankHeld = (id: string) => {
    const now = sources?.banks.find((b) => b.id === id)?.available ?? null;
    return now !== null && ed && kind !== "deposit" && id === ed.bankDetailsId ? Math.round((now + ed.amount) * 100) / 100 : now;
  };
  // the most it can be: the cash for a deposit; for a withdrawal or transfer what the account it leaves holds (none
  // until it's picked)
  const most = kind === "deposit" ? cashHeld : bankId ? bankHeld(bankId) : null;
  // the account it leaves picked after the amount, holding less: the amount is cut to what it holds, with the warning
  useEffect(() => {
    if (kind === "deposit" || most === null || value <= most) return;
    setAmount(String(most));
    setCapped(most);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the account (and so the most) changes
  }, [bankId, most]);
  const accountName = (id: string | null) => {
    const b = banks?.find((x) => x.id === id);
    return b ? `${bankNameIn(b.bankName, locale)} ••${b.last4}` : null;
  };
  // the day it was made: today to start with; an earlier one for one forgotten (staff a few days back at most)
  const [day, setDay] = useState(() => (ed ? indiaDay(ed.dateTime) : indiaDay(new Date())));
  // the days it can be dated: an edit within its own month; a new one today or before (staff a few days back)
  const dayMin = ed?.dayMin ?? earliestDay(isAdmin) ?? "";
  const dayMax = ed?.dayMax ?? indiaDay(new Date());

  // when each card is filled in
  const complete: Record<ContraStep, boolean> = {
    amount: value > 0 && !!bank && (!transfer || !!toBank) && (most === null || value <= most),
    details: day !== "",
  };
  const [at, setAt] = useState<ContraStep>("amount");
  const current = at;
  const index = STEPS.indexOf(current);
  const firstOpen = STEPS.findIndex((s) => !complete[s]);
  const ready = firstOpen === -1;
  const reachable = (s: ContraStep) => STEPS.indexOf(s) <= (ready ? STEPS.length - 1 : firstOpen);
  // phones: the summary folded into a bar above the card
  const [summaryOpen, setSummaryOpen] = useState(false);

  // the Amount card opens with its field ready to type in
  useEffect(() => {
    if (current === "amount") document.getElementById("amount-field")?.focus({ preventScroll: true });
  }, [current]);

  // the phone's Back goes to the card before
  const remember = useCardHistory<ContraStep>("amount", (card) => {
    moveCard(() => {
      setTried(false);
      setAt(card);
    }, true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  function show(step: ContraStep) {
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
    // an edit changing the money: asked before going on to Details
    if (editing && current === "amount" && !(await confirmMoney())) return;
    show(STEPS[index + 1]!);
  }

  const stepName = (s: ContraStep) => t(`steps.${s}`);
  const missingOf = () =>
    t(value === 0 ? "missing.amount" : !bank ? "missing.account" : transfer && !toBank ? ("missing.to" as "missing.account") : "missing.amount");

  // what's answered so far, a line each, for the summary
  const summary: SummaryItem<ContraStep>[] = [
    { key: "amount", step: "amount", heading: t("into"), value: ((n) => (n ? { name: n, amount: rupees(value) } : null))(accountName(bankId)) },
    // a transfer: the account it went into
    ...(transfer ? [{ key: "to", step: "amount" as const, heading: t("toAccount" as "into"), value: ((n: string | null) => (n ? { name: n, amount: rupees(value) } : null))(accountName(toBankId)) }] : []),
    {
      key: "details",
      step: "details",
      heading: stepName("details"),
      value: ((lines) => (lines.length > 0 ? lines : null))([reference.trim(), remarks.trim()].filter((v) => v !== "")),
    },
  ];

  // leaving with something entered asks first (not after a save, which goes on to its own page)
  // (an edit: once anything differs from how it opened)
  const editKey = JSON.stringify([day, value, bankId, toBankId, reference.trim(), remarks.trim()]);
  const [openedKey] = useState(editKey);
  const { dialog: leaveDialog } = useLeaveGuard(
    !saved && (editing ? editKey !== openedKey : value > 0 || bankId !== null || remarks !== ""),
    onDiscard,
  );
  // an edit that changes the money (the amount, or the account): asked before it's saved, with what changes
  const moneyChanges = ed
    ? [
        ...(value !== ed.amount ? [{ key: "amount", label: tc("q.amount"), old: rupees(ed.amount), now: rupees(value) }] : []),
        ...(bankId !== ed.bankDetailsId
          ? [{ key: "account", label: t("into"), old: accountName(ed.bankDetailsId) ?? "", now: accountName(bankId) ?? "" }]
          : []),
        // a transfer: the account it went into
        ...(transfer && toBankId !== ed.toBankDetailsId
          ? [{ key: "to", label: t("toAccount" as "into"), old: accountName(ed.toBankDetailsId) ?? "", now: accountName(toBankId) ?? "" }]
          : []),
      ]
    : [];
  // asked on the Amount card's Next, once for these changes (Save asks again only if they've changed since)
  const changesKey = JSON.stringify(moneyChanges);
  const [okKey, setOkKey] = useState<string | null>(null);
  const [askingMoney, setAskingMoney] = useState<((go: boolean) => void) | null>(null);
  function confirmMoney() {
    if (moneyChanges.length === 0 || okKey === changesKey) return Promise.resolve(true);
    return new Promise<boolean>((answer) =>
      setAskingMoney(() => (go: boolean) => {
        setAskingMoney(null);
        if (go) setOkKey(changesKey);
        answer(go);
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
    // an edit changing the money: asked first
    if (editing && !(await confirmMoney())) return;
    setSaving(true);
    setSaveError(null);
    try {
      const common = { saveKey, dateTime: momentOf(day), amount: value, referenceNumber: reference.trim() || null, remarks };
      // an edit: saved over it, then on to Edit successful (or back to its page, nothing changed)
      if (edit) return void (await edit.save({ ...common, bankDetailsId: bankId!, toBankDetailsId: transfer ? toBankId! : null }));
      const d = await saveContra(
        transfer ? { ...common, fromBankDetailsId: bankId!, toBankDetailsId: toBankId! } : { ...common, bankDetailsId: bankId! },
      );
      // on to its own page; replace, so going back doesn't land on the filled form
      router.replace(`/transaction/${kind}/${d.transactionId}`);
    } catch (err) {
      setSaving(false);
      const code = (err as { data?: { code?: string } })?.data?.code;
      setSaveError(
        code === undefined
          ? tc("saveErrors.network")
          : code === "TOO_MANY_REQUESTS"
            ? tc("saveErrors.busy")
            : code === "PRECONDITION_FAILED"
              ? t("errors.cash")
              : code === "BAD_REQUEST"
                ? tc("saveErrors.check")
                : t("errors.failed"),
      );
    }
  }

  return {
    editing,
    // an edit: the amount it was saved with
    originalAmount: ed ? ed.amount : null,
    dayMin,
    dayMax,
    moneyChanges,
    askingMoney,
    kind,
    isAdmin,
    t,
    tr,
    tpf,
    tc,
    locale,
    loading,
    loadFailed,
    retryLoad,
    banks,
    creating,
    amount,
    setAmount,
    bankId,
    setBankId,
    toBankId,
    setToBankId,
    toBank,
    transfer,
    reference,
    setReference,
    remarks,
    setRemarks,
    accountsOpen,
    setAccountsOpen,
    capped,
    setCapped,
    capText: capped === null ? null : t("capOnly", { amount: rupees(capped) }),
    saveError,
    tried,
    value,
    cashHeld,
    most,
    bank,
    bankHeld,
    day,
    setDay,
    complete,
    steps: STEPS,
    current,
    index,
    reachable,
    summaryOpen,
    setSummaryOpen,
    stepName,
    missingOf,
    summary,
    leaveDialog,
    show,
    next,
    saving,
    save,
  };
}

export type ContraEntryState = ReturnType<typeof useContraEntryState>;

const ContraEntryContext = createContext<ContraEntryState | null>(null);
export const ContraEntryProvider = ContraEntryContext.Provider;

export function useContraEntry() {
  const value = useContext(ContraEntryContext);
  if (!value) throw new Error("useContraEntry is used outside ContraEntryProvider");
  return value;
}
