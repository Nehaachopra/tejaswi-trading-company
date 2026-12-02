import type { RouterInputs } from "@repo/trpc/client";

type NewEntityIn = NonNullable<RouterInputs["transactions"]["other"]["create"]["newDebitEntity"]>;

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
