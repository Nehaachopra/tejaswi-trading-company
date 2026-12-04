import type { RouterInputs } from "@repo/trpc/client";
import type { PlaceDraft } from "./rent-details-fields";

type NewEntityIn = NonNullable<RouterInputs["transactions"]["other"]["create"]["newDebitEntity"]>;
type EntityEditIn = NonNullable<RouterInputs["transactions"]["other"]["create"]["debitEntityEdit"]>;

// a party, transporter, landlord or lender added in its popup but not saved yet: it's made only when the entry is
// saved. `draft` is the popup's own form, so Edit opens it again as it was typed; `input` is what the save sends
export type PendingEntity = {
  entity: "party" | "transporter" | "landlord" | "lender";
  name: string;
  // a lender's branch, shown under its name
  sub: string | null;
  input: NewEntityIn;
  draft: unknown;
};

// a picked party, transporter, landlord or lender whose details were changed in its popup: changed only when the entry
// is saved. As a new one: its popup's form as typed, and what the save sends
export type PendingEdit = {
  entity: "party" | "transporter" | "landlord" | "lender";
  name: string;
  sub: string | null;
  input: EntityEditIn;
  draft: unknown;
};

type PlacesEditIn = NonNullable<RouterInputs["transactions"]["other"]["create"]["debitPlacesEdit"]>;

// one row of a picked landlord's Edit rent details: a saved place (`id`, `saved` as it was) or one added (no id), and
// its fields as typed
export type PlaceRow = { key: string; id: string | null; saved: PlaceDraft | null; draft: PlaceDraft };

// a picked landlord's places changed or added in Edit rent details: changed only when the entry is saved. The table as
// it was left (to open again), and what the save sends
export type PlacesEdit = { input: PlacesEditIn; rows: PlaceRow[] };

// the phone a new party or landlord was given (none for a lender, or when left out)
const phoneOf = (p: PendingEntity) =>
  p.input.kind === "party" ? (p.input.party.details.phone ?? "") : p.input.kind === "landlord" ? (p.input.landlord.phone ?? "") : "";

// a new party's or landlord's town (a party's billing address, a landlord's one address)
const cityOf = (p: PendingEntity) =>
  (p.input.kind === "party" ? (p.input.party.addresses?.[0]?.city ?? "") : p.input.kind === "landlord" ? (p.input.landlord.address?.city ?? "") : "")
    .trim()
    .toLowerCase();

// two new ones that are the same one. A party, transporter, individual lender or landlord (all parties): both with a
// phone, the same phone; one with a phone and one without, never; neither with one, the same full name in the same
// town. A bank or NBFC: the same name and branch
export function samePending(a: PendingEntity | null, b: PendingEntity | null) {
  if (!a || !b) return false;
  const isParty = (p: PendingEntity) => p.input.kind === "party" || p.input.kind === "landlord";
  if (isParty(a) && isParty(b)) {
    const [pa, pb] = [phoneOf(a), phoneOf(b)];
    if (pa !== "" || pb !== "") return pa === pb;
    return a.name.trim().toLowerCase() === b.name.trim().toLowerCase() && cityOf(a) === cityOf(b);
  }
  if (a.entity !== b.entity) return false;
  const name = (p: PendingEntity) => `${p.name}|${p.sub ?? ""}`.trim().toLowerCase();
  return name(a) === name(b);
}

// the same new bank or NBFC on both sides (name, branch and type): allowed, made once, for two of its loans (a new
// one credited, another settled), never with the same account number
export function sameNewLender(a: PendingEntity | null, b: PendingEntity | null) {
  return (
    samePending(a, b) &&
    a!.input.kind === "lender" &&
    b!.input.kind === "lender" &&
    a!.input.lender.type === b!.input.lender.type
  );
}

// the credit's popup: never the debit's own (a new one just like the debit's new one, or Use them on the debit's
// ledger). `entity` and `ledger` say when it would be
export type SameAsOther = { entity: (p: PendingEntity) => boolean; ledger: (id: string) => boolean };

