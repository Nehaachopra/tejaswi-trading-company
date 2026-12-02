import type { RouterInputs } from "@repo/trpc/client";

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
