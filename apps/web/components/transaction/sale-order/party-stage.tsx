"use client";

import { titleCase } from "~/lib/format";

import { MatchBox, PersonalRows } from "../shared/customer-stage";
import { useSaleOrder } from "./state";

// the Party stage: the phone first, then the name. A phone one of ours already has hides the name and shows them, with
// Use them (their name shows, fixed; the order is theirs) or Change phone (cleared)
export function PartyStage() {
  const { t, phone, setPhone, name, setName, picked, setPicked, match, tried } = useSaleOrder();
  return (
    <div className="flex flex-col gap-3">
      <PersonalRows
        noHeading
        phoneFirst
        phone={phone}
        setPhone={setPhone}
        name={picked ? titleCase(picked.party?.name ?? picked.name) : name}
        setName={setName}
        nameFixed={picked !== null}
        nameHidden={match !== null}
        nameRequired
        phoneRequired
        phoneBad={/^[0-5]/.test(phone) || (tried && !/^[6-9]\d{9}$/.test(phone))}
        phoneBadText={t("done.mobileBad")}
        nameBad={tried && !picked && !match && name.trim() === ""}
        nameLabel={t("customer.name")}
        phoneLabel={t("customer.phone")}
      />
      {match && <MatchBox ledger={match} onUse={() => setPicked(match)} onChangePhone={() => setPhone("")} />}
    </div>
  );
}
