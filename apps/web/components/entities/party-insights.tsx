"use client";

import { useTranslations } from "next-intl";

import { PieLegend } from "~/components/ui/pie-legend";

import type { PartyRole } from "../account/party/party-kinds";

// the pie's slices: each party counted once, under the first that fits it (a customer and supplier is its own slice;
// an employee we gave a loan stays an employee; no type or a transporter is Others)
export const PIE_TYPES = [
  "customer_supplier",
  "customer",
  "supplier",
  "agent",
  "employee",
  "landlord",
  "lender",
  "borrower",
  "bank",
  "none",
] as const;
export type PieType = (typeof PIE_TYPES)[number];

// a slice's (and its group's) name
export function usePieName() {
  const t = useTranslations("parties");
  const tf = useTranslations("accounts.party.form");
  const tb = useTranslations("accounts.bank");
  return (k: PieType) => (k === "borrower" ? t("borrower") : k === "bank" ? tb("title") : tf(`types.${k}`));
}

// the slice a party falls in (never Bank accounts: those are ours, counted apart)
export function pieTypeOf(p: { types: readonly PartyRole[]; borrower: boolean }): Exclude<PieType, "bank"> {
  const has = (r: PartyRole) => p.types.includes(r);
  if (has("customer") && has("supplier")) return "customer_supplier";
  for (const r of ["customer", "supplier", "agent", "employee", "landlord", "lender"] as const) if (has(r)) return r;
  return p.borrower ? "borrower" : "none";
}

// the top of Entities: a pie of how many there are of each type (those the search leaves): parties, banks and NBFCs
// with the lenders, and our bank accounts
export function PartyInsights({ counts, loading }: { counts: Record<PieType, number>; loading: boolean }) {
  const t = useTranslations("parties");
  const pieName = usePieName();
  return (
    <section aria-label={t("pieLabel")} className="on-ivory rounded-control bg-ivory p-4 text-chestnut">
      <PieLegend
        parts={PIE_TYPES.map((k) => ({
          key: k,
          name: pieName(k),
          quantity: counts[k],
        }))}
        loading={loading}
        emptyText={t("pieEmpty")}
        otherLabel={t("more")}
        totalLabel={t("pieTotal")}
      />
    </section>
  );
}
