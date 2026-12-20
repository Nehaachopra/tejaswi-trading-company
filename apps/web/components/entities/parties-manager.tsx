"use client";

import { CircleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { FilterPick, FilterToggle, ListBar } from "~/components/ui/list-bar";
import { PageHead } from "~/components/ui/page-head";
import { PAGE } from "~/components/ui/page-styles";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { useLocalLetters } from "~/lib/use-local-letters";
import { useBanks, useParties, usePartyActions } from "~/providers/accounts";
import { useLenders } from "~/providers/entities";

import { kindOf, partyLabel, type PartyRole, type PartyType } from "../account/party/party-kinds";
import { PartySheet } from "../account/party/party-sheet";
import { EditPartyPopup, editKindOf } from "./edit-party-popup";
import { BankAccountsGroup } from "./bank-accounts-group";
import { GROUP_CARD, GroupHead } from "./group-parts";
import { LandlordEditPopup } from "./landlord-edit-popup";
import { LenderGroup } from "./lender-group";
import { NewPartyPopup, type NewRole } from "./new-party-popup";
import { PartyInsights, PIE_TYPES, type PieType, pieTypeOf, usePieName } from "./party-insights";
import { PartyTile } from "./party-tile";

// the Type filter: customer and supplier each take in a customer | supplier too; lender takes in banks and NBFCs;
// borrower is anyone we gave a loan; bank is our bank accounts; others is no type (or a transporter)
const LIST_TYPES = ["customer", "supplier", "agent", "employee", "landlord", "lender", "borrower", "bank", "none"] as const;
type ListType = (typeof LIST_TYPES)[number];

type Row = { types: readonly PartyRole[]; borrower: boolean };

// whether a party is of the picked type
const isOfType = (p: Row, type: ListType) =>
  type === "bank" ? false : type === "borrower" ? p.borrower : type === "none" ? p.types.length === 0 : p.types.includes(type);

// Entities (/entities), admin only: everyone and every account the business deals with, added, edited and made
// inactive here (Accounts only shows their ledgers). The head (as Stock's): a pie of how many there are of each type;
// then the list bar under the header (how many; type, Show inactive and a search); then a group per type, as
// Products' categories: parties, the lenders (people, banks and NBFCs under sub-headings) and our bank accounts, + Add
// beside the headings that have one; tapping a tile edits it
export function PartiesManager() {
  const t = useTranslations("parties");
  const pieName = usePieName();
  const local = useLocalLetters();
  const { setActive, refreshAccounts } = usePartyActions();

  // the filters and the search
  const [type, setType] = useState<ListType | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [search, setSearch] = useState("");
  // the party being edited: in the edit popup (`kind`), or else in the sheet
  const [open, setOpen] = useState<{ id: string; type: PartyType; kind: ReturnType<typeof editKindOf> } | null>(null);
  // + Add employee's or + Add agent's popup, while open
  const [adding, setAdding] = useState<NewRole | null>(null);

  const list = useParties({ includeInactive: showInactive });
  const banks = useBanks(showInactive);
  const lenders = useLenders(showInactive);
  const all = list.parties ?? [];
  const loading = list.loading || banks.loading || lenders.loading;
  const loadFailed = list.loadFailed || banks.loadFailed || lenders.loadFailed;

  // the search narrows the pie and the count too; the type only narrows the rows and the count
  const query = search.trim().toLowerCase();
  const narrowed = all.filter(
    (p) =>
      query === "" ||
      [p.name, local(p.name), p.shortName, p.phone, p.city].some((v) => v?.toLowerCase().includes(query)),
  );
  // the banks and NBFCs (by name or branch) and our bank accounts (by bank, branch, IFSC, number or UPI ID) the search
  // leaves
  const lendersFound = (lenders.lenders ?? []).filter((l) =>
    [l.name, l.branch ?? ""].some((v) => v.toLowerCase().includes(query)),
  );
  const banksFound = banks.banks.filter((b) =>
    [b.bankName, b.branchName, b.ifscCode ?? "", b.accountNumber, ...b.upiIds.map((u) => u.upiId)].some((v) =>
      v.toLowerCase().includes(query),
    ),
  );
  const counts = Object.fromEntries(
    PIE_TYPES.map((k) => [
      k,
      k === "bank"
        ? banksFound.length
        : narrowed.filter((p) => pieTypeOf(p) === k).length + (k === "lender" ? lendersFound.length : 0),
    ]),
  ) as Record<PieType, number>;
  const shown = narrowed.filter((p) => type === null || isOfType(p, type));
  const lendersShown = type === null || type === "lender" ? lendersFound : [];
  const banksShown = type === null || type === "bank" ? banksFound : [];
  // a group per type in the pie's order (each party in one: the slice it falls in), empty ones left out; a group with a
  // + Add (Agent, Employee, Bank accounts) stays with nobody in it unless the type filter or the
  // search leaves it out
  const addable = (k: PieType) => ["agent", "employee", "bank"].includes(k);
  const byType = PIE_TYPES.map((k) => ({
    type: k,
    name: pieName(k),
    parties: shown.filter((p) => pieTypeOf(p) === k),
    others: k === "lender" ? lendersShown.length : k === "bank" ? banksShown.length : 0,
  })).filter(
    (g) => g.parties.length + g.others > 0 || (addable(g.type) && query === "" && (type === null || type === g.type)),
  );
  // + Add beside a heading: an employee's or an agent's popup
  const addOf = (k: PieType) =>
    k === "employee" || k === "agent"
      ? { label: t(k === "employee" ? "addEmployee" : "addAgent"), onClick: () => setAdding(k as NewRole) }
      : undefined;

  // a landlord being edited, in its own popup
  const [landlordOpen, setLandlordOpen] = useState<string | null>(null);
  // a party tapped: its form (a customer's, supplier's, employee's or agent's is the edit popup; a landlord's its own)
  const edit = (p: { id: string; types: PartyRole[]; borrower: boolean; inCreditors: boolean }) =>
    p.types.includes("landlord")
      ? setLandlordOpen(p.id)
      : setOpen({ id: p.id, type: kindOf(p.types, p.inCreditors), kind: editKindOf(p.types, p.borrower) });
  const popupKind = open?.kind ?? null;

  // a bank account, or a bank or NBFC we have a loan from, to open in its group's popup
  const [bankOpen, setBankOpen] = useState<string | null>(null);
  const [lenderOpen, setLenderOpen] = useState<string | null>(null);
  // /entities?edit=<party, bank account, or bank or NBFC lender id> (Edit details on a ledger page): its edit popup opens once the list is in
  // (an inactive one's too), then the address goes back to /entities
  const params = useSearchParams();
  const router = useRouter();
  const editId = params.get("edit");
  useEffect(() => {
    if (!editId || list.loading || banks.loading || lenders.loading) return;
    const found = all.find((p) => p.id === editId);
    const bank = banks.banks.find((b) => b.id === editId);
    const lender = (lenders.lenders ?? []).find((l) => l.id === editId);
    if (!found && !bank && !lender && !showInactive) {
      setShowInactive(true);
      return;
    }
    if (found) edit(found);
    else if (bank) setBankOpen(bank.id);
    else if (lender) setLenderOpen(lender.id);
    router.replace("/entities", { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, list.loading, banks.loading, lenders.loading, all.length, banks.banks.length, lenders.lenders?.length, showInactive]);

  // mark a party inactive (only with nothing owed either way and no pending orders) or active again
  async function toggleActive(id: string, shortName: string, makeActive: boolean) {
    try {
      await setActive.mutateAsync({ id, isActive: makeActive });
      toast.success(t(makeActive ? "toast.reactivated" : "toast.deactivated", { name: shortName }));
      refreshAccounts();
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      toast.error(
        t(
          code === "PRECONDITION_FAILED"
            ? "errors.hasBalance"
            : code === "CONFLICT"
              ? "errors.hasOrders"
              : code === undefined
                ? "errors.network"
                : "errors.failed",
        ),
      );
    }
  }

  return (
    <main className={`${PAGE} pb-16 flex flex-col gap-3`}>
      <h1 className="sr-only">{t("title")}</h1>

      {/* the head on an ivory card, as Stock's: the pie on the left, + Add employee and + Add agent on the right (under it on a phone) */}
      <PageHead
        insights={!loadFailed && <PartyInsights counts={counts} loading={loading} />}
      />

      {/* how many parties are listed, then the filters (type, Show inactive) and the search */}
      <ListBar
        count={loading ? null : shown.length + lendersShown.length + banksShown.length}
        countLabel={t("countLabel")}
        filters={
          <>
            <FilterPick
              label={t("type")}
              allLabel={t("allTypes")}
              value={type}
              options={LIST_TYPES.map((r) => ({ key: r, label: pieName(r) }))}
              onPick={setType}
            />
            <FilterToggle label={t("showInactive")} on={showInactive} onFlip={setShowInactive} />
          </>
        }
        search={{ label: t("search"), value: search, onChange: setSearch, maxLength: 150 }}
      />

      {/* the parties */}
      {loading ? (
        <p className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
          <Spinner /> {t("loading")}
        </p>
      ) : loadFailed ? (
        <p role="alert" className="mt-16 flex items-center justify-center gap-2">
          <CircleAlert className="size-4" aria-hidden /> {t("loadError")}
        </p>
      ) : byType.length === 0 ? (
        <p className="mt-16 text-center text-ivory/70">
          {all.length > 0 ? t("noMatch") : t("empty")}
        </p>
      ) : (
        // a section per type, as Products' categories: its name stuck under the filters while its tiles scroll, then
        // its tiles on their own ivory card
        <div className="flex flex-col gap-3">
          {byType.map((g) =>
            g.type === "lender" ? (
              <LenderGroup key={g.type} people={g.parties} lenders={lendersShown} onEditPerson={edit} editId={lenderOpen} />
            ) : g.type === "bank" ? (
              <BankAccountsGroup key={g.type} banks={banksShown} editId={bankOpen} />
            ) : (
              <section key={g.type} aria-label={g.name}>
                <GroupHead name={g.name} add={addOf(g.type)} />
                {g.parties.length > 0 && (
                  <ul className={GROUP_CARD}>
                    {g.parties.map((p) => (
                      <PartyTile key={p.id} p={p} onEdit={() => edit(p)} />
                    ))}
                  </ul>
                )}
              </section>
            ),
          )}
        </div>
      )}

      <NewPartyPopup role={adding} open={adding !== null} onClose={() => setAdding(null)} />
      {/* a customer's, supplier's, employee's or agent's edit popup; every other type still edits in the sheet */}
      <LandlordEditPopup landlordId={landlordOpen} onClose={() => setLandlordOpen(null)} />
      <EditPartyPopup partyId={popupKind ? open!.id : null} kind={popupKind ?? "customer"} onClose={() => setOpen(null)} />
      <PartySheet
        partyId={open && !popupKind ? open.id : null}
        type={open?.type ?? "customer"}
        onClose={() => setOpen(null)}
        active={
          open
            ? (() => {
                // gone from the list (inactive ones hidden): it was made inactive
                const p = (list.parties ?? []).find((x) => x.id === open.id);
                return {
                  on: p?.isActive ?? false,
                  onFlip: (on: boolean) => void toggleActive(open.id, p ? partyLabel(p) : "", on),
                };
              })()
            : undefined
        }
      />
    </main>
  );
}
